// =========================================================
// Clean Browser (Clean Suite) Cloudflare Worker
// Serves static PWA assets + safe, zero-media /api/fetch
// server-side HTML/RSS/JSON proxy for Reading Mode extraction
// =========================================================

const MAX_RESPONSE_BYTES = 1600000; // 1.6 MB bounded read cap
const FETCH_TIMEOUT_MS = 10000;

const ALLOWED_ORIGINS = new Set([
  "https://cleanbrowse.tvstandselect.workers.dev",
]);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin);
}

function getCorsHeaders(request) {
  const origin = request?.headers?.get("Origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(payload, status = 200, cacheControl = "no-store", request = null) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      ...getCorsHeaders(request),
    },
  });
}

// Block SSRF targets (localhost, loopback, private LAN ranges, link-local metadata IPs)
function isBlockedHost(hostname) {
  const h = String(hostname || "").toLowerCase().trim().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function isAllowedTextContentType(contentType) {
  const ct = String(contentType || "").toLowerCase();
  if (!ct) return true;
  return (
    ct.includes("text/") ||
    ct.includes("html") ||
    ct.includes("xml") ||
    ct.includes("rss") ||
    ct.includes("atom") ||
    ct.includes("json")
  );
}

async function readBoundedText(response, maxBytes) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

async function handleApiFetch(url) {
  const rawTarget = (url.searchParams.get("url") || "").trim();
  if (!rawTarget) {
    return jsonResponse({ ok: false, error: "Missing url parameter" }, 400);
  }

  let targetUrl;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid URL" }, 400);
  }

  if (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") {
    return jsonResponse({ ok: false, error: "Only http/https URLs are allowed" }, 400);
  }
  if (isBlockedHost(targetUrl.hostname)) {
    return jsonResponse({ ok: false, error: "Blocked host" }, 403);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstream = await fetch(targetUrl.href, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    const finalUrl = upstream.url || targetUrl.href;
    try {
      const finalParsed = new URL(finalUrl);
      if (isBlockedHost(finalParsed.hostname)) {
        return jsonResponse({ ok: false, error: "Redirected to blocked host" }, 403);
      }
    } catch {}

    if (!upstream.ok) {
      console.log(JSON.stringify({ event: "upstream_non_ok", host: targetUrl.hostname, status: upstream.status }));
      return jsonResponse({ ok: false, status: upstream.status, error: `Upstream HTTP ${upstream.status}` }, 502);
    }

    const contentType = upstream.headers.get("content-type") || "";
    if (!isAllowedTextContentType(contentType)) {
      return jsonResponse({ ok: false, error: `Blocked non-text media type: ${contentType.split(";")[0]}` }, 415);
    }

    let bodyText = await readBoundedText(upstream, MAX_RESPONSE_BYTES);

    // Strip heavy <script> and <style> blocks at the edge for HTML documents to reduce payload size immediately
    if (contentType.toLowerCase().includes("html") || /<html|<body|<head/i.test(bodyText.slice(0, 500))) {
      bodyText = bodyText
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "");
    }

    console.log(
      JSON.stringify({
        event: "page_fetched",
        host: targetUrl.hostname,
        status: upstream.status,
        bytes: bodyText.length,
      })
    );

    return jsonResponse(
      {
        ok: true,
        finalUrl,
        contentType,
        body: bodyText,
      },
      200,
      "private, max-age=60"
    );
  } catch (err) {
    const isTimeout = err && err.name === "AbortError";
    console.error(
      JSON.stringify({
        event: "fetch_error",
        host: targetUrl.hostname,
        error: isTimeout ? "timeout" : (err instanceof Error ? err.message : String(err)),
      })
    );
    return jsonResponse(
      { ok: false, error: isTimeout ? "Upstream request timed out" : "Upstream fetch failed" },
      isTimeout ? 504 : 502
    );
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const origin = request.headers.get("Origin") || "";
      if (origin && !isAllowedOrigin(origin)) {
        return jsonResponse({ ok: false, error: "Forbidden origin" }, 403, "no-store", request);
      }

      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: getCorsHeaders(request),
        });
      }

      if (url.pathname === "/api/fetch" && request.method === "GET") {
        return await handleApiFetch(url);
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404, "no-store", request);
    }

    return env.ASSETS.fetch(request);
  },
};

// =========================================================
// Clean Browser (Clean Studio) Cloudflare Worker
// Serves static PWA assets + safe, zero-media /api/fetch
// with real-time multi-layer adult/explicit content blocking:
//   1. Instant Adult TLD & URL token check (<0.2ms)
//   2. Cloudflare 1.1.1.3 Family DNS-over-HTTPS (~15ms, cached)
//   3. RTA / SafeSurf / Adult meta-tag & 18+ age-gate check (<1ms)
//   4. Dynamic real-time explicit content scorer (<2ms)
// =========================================================

const MAX_RESPONSE_BYTES = 1600000; // 1.6 MB bounded read cap
const FETCH_TIMEOUT_MS = 10000;
const FAMILY_DNS_TIMEOUT_MS = 1800;
const FAMILY_DNS_CACHE_TTL_MS = 15 * 60 * 1000;
const FAMILY_DNS_CACHE_MAX = 2000;

const familyDnsCache = new Map(); // hostname -> { blocked: boolean, expiresAt: number }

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

// --- Layer 1: Instant Adult TLD & URL Structural Classifier (<0.2ms) ---
const ADULT_TLDS = new Set(["xxx", "porn", "sex", "adult", "sexy", "cam", "cams", "webcam"]);

// High-precision domain/path tokens (avoids false positives like essex/sussex/scunthorpe/assassin/therapist)
const EXPLICIT_HOST_RX = /(?:^|[.-])(porn\w*|\w*porn|xxx\w*|hentai|nsfw|onlyfans|fansly|chaturbate|stripchat|bongacams|livejasmin|myfreecams|cam4|camsoda|camgirl\w*|xvideos|xnxx|xhamster|redtube|youporn|tube8|spankbang|eporner|brazzers|bangbros|naughtyamerica|realitykings|rule34|e621|nhentai|hanime|literotica|erotica|erome|fapello|coomer|kemono|motherless|beeg|tnaflix|drtuber|txxx|vporn|pornhub|porntrex|hqporner|fuq|xtube|hentaihaven|adultfriendfinder|ashleymadison|fetlife|bdsm|escort\w*|milf\w*|sextoys?|sexcam\w*|nudecam\w*|playboy|penthouse|hustler)(?:$|[.-])/i;

const EXPLICIT_PATH_RX = /(?:^|[\/_\-.?&=#])(porn|porno|pornography|xxx|hentai|nsfw|onlyfans|chaturbate|camgirls?|livecams?|sex-?cams?|nude-?cams?|hardcore-?sex|erotica|rule34|nhentai|bdsm|fetish-?videos?|milf|blowjob|handjob|gangbang|creampie|cumshot|deepthroat|anal-?sex|threesome-?porn|orgy|escorts?)(?:$|[\/_\-.?&=#])/i;

function checkUrlForAdultSignals(urlObj) {
  const host = String(urlObj.hostname || "").toLowerCase().replace(/^www\./, "");
  const parts = host.split(".");
  const tld = parts[parts.length - 1] || "";

  if (ADULT_TLDS.has(tld)) {
    return { blocked: true, category: "adult-tld", reason: `Blocked adult top-level domain (.${tld}).` };
  }
  if (EXPLICIT_HOST_RX.test(host)) {
    return { blocked: true, category: "explicit-domain", reason: "Blocked explicit/adult domain." };
  }
  const pathAndQuery = `${urlObj.pathname || ""}${urlObj.search || ""}`;
  if (EXPLICIT_PATH_RX.test(pathAndQuery)) {
    return { blocked: true, category: "explicit-url", reason: "Blocked explicit/adult URL path." };
  }
  return { blocked: false };
}

// --- Layer 2: Real-Time Cloudflare 1.1.1.3 Family DNS Check (~10-20ms, cached) ---
async function checkFamilyDns(hostname) {
  const host = String(hostname || "").toLowerCase().trim().replace(/\.$/, "");
  if (!host || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return { blocked: false };
  }

  const now = Date.now();
  const cached = familyDnsCache.get(host);
  if (cached && cached.expiresAt > now) {
    return cached.blocked
      ? { blocked: true, category: "family-dns", reason: "Blocked by Family-Safe DNS (adult or unsafe website)." }
      : { blocked: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FAMILY_DNS_TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://family.cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
      {
        method: "GET",
        headers: { Accept: "application/dns-json" },
        signal: controller.signal,
      }
    );
    if (!res.ok) return { blocked: false };
    const data = await res.json();
    const answers = Array.isArray(data?.Answer) ? data.Answer : [];
    const comments = Array.isArray(data?.Comment) ? data.Comment.join(" ") : "";

    const isZeroIp = answers.some((a) => a && (a.data === "0.0.0.0" || a.data === "::"));
    const isFilteredComment = /\b(filtered|blocked|censored|adult|malware)\b/i.test(comments);
    const blocked = isZeroIp || isFilteredComment;

    if (familyDnsCache.size >= FAMILY_DNS_CACHE_MAX) {
      const oldestKey = familyDnsCache.keys().next().value;
      if (oldestKey) familyDnsCache.delete(oldestKey);
    }
    familyDnsCache.set(host, { blocked, expiresAt: now + FAMILY_DNS_CACHE_TTL_MS });

    if (blocked) {
      return { blocked: true, category: "family-dns", reason: "Blocked by Family-Safe DNS (adult or unsafe website)." };
    }
    return { blocked: false };
  } catch {
    // Fail open on DNS timeout so normal browsing stays fast; Layers 1, 3, and 4 still protect the page
    return { blocked: false };
  } finally {
    clearTimeout(timer);
  }
}

// --- Layer 3 & 4: Real-Time HTML Metadata (RTA / Age-Gate) & Explicit Content Scorer (<2ms) ---
const RTA_AND_ADULT_META_RX = /RTA-5042-1996-1400-1577-RTA|<meta\b[^>]*name\s*=\s*["']rating["'][^>]*content\s*=\s*["'][^"']*(?:adult|mature|restricted|18\+|rta-)[^"']*["']|<meta\b[^>]*content\s*=\s*["'][^"']*(?:adult|mature|restricted|18\+|rta-)[^"']*["'][^>]*name\s*=\s*["']rating["']|<meta\b[^>]*property\s*=\s*["']og:restrictions:age["'][^>]*content\s*=\s*["']\s*(?:18\+|21\+|adult)[^"']*["']/i;

const HARD_EXPLICIT_TITLE_RX = /\b(porn|porno|pornography|xxx|hentai|nsfw|hardcore sex|free porn|hd porn|live sex|sex cams?|nude cams?|cam girls?|adult videos?|pornstars?|onlyfans leaks?|erotic stories|milf porn|amateur porn|sex videos?|nude girls?|naked girls?|escort service)\b/i;

const ADULT_AGE_GATE_RX = /(?:must be (?:at least )?18|18 years (?:of age )?or older|adults only|enter only if you are 18|are you (?:18|over 18))[\s\S]{0,220}(?:sexually explicit|adult content|adult material|adult website|pornograph|nudity|nsfw|erotic|explicit content)/i;
const ADULT_AGE_GATE_REV_RX = /(?:sexually explicit|adult content|adult material|adult website|pornograph|erotic content|nsfw content)[\s\S]{0,220}(?:must be (?:at least )?18|18 years (?:of age )?or older|adults only|age verification|confirm (?:you are|your age))/i;

const STRONG_EXPLICIT_PHRASES = [
  /\bfree\s+porn\b/gi,
  /\bhd\s+porn\b/gi,
  /\bporn\s*(?:videos?|movies?|clips?|tubes?|stars?|sites?|pics?|galleries)\b/gi,
  /\bxxx\s*(?:videos?|movies?|clips?|sex|porn|cams?|pics?)\b/gi,
  /\blive\s*(?:sex|nude|adult)\s*cams?\b/gi,
  /\b(?:sex|nude|adult)\s*cams?\b/gi,
  /\bcam\s*(?:girls?|models?|shows?)\b/gi,
  /\bsexually\s+explicit\s+(?:material|content|videos?|images?)\b/gi,
  /\bonlyfans\s*(?:leaks?|nudes?|models?)\b/gi,
  /\bwatch\s+(?:free\s+)?(?:porn|xxx|hentai)\b/gi,
  /\b(?:amateur|hardcore|teen|milf|lesbian|anal|interracial)\s+(?:porn|xxx|sex\s+videos?)\b/gi,
];

const STRONG_EXPLICIT_TERMS = [
  /\bporno?(?:graphy|graphic|hub|star|stars|tube|videos?)?\b/gi,
  /\bxxx\b/gi,
  /\bhentai\b/gi,
  /\bnsfw\b/gi,
  /\bblowjobs?\b/gi,
  /\bhandjobs?\b/gi,
  /\bgangbangs?\b/gi,
  /\bcreampies?\b/gi,
  /\bcumshots?\b/gi,
  /\bdeepthroat\b/gi,
  /\bbukkake\b/gi,
  /\bfap(?:ping)?\b/gi,
  /\bmilfs?\b/gi,
  /\bbdsm\b/gi,
  /\bfetish(?:es)?\b/gi,
  /\berotica\b/gi,
  /\bcamgirls?\b/gi,
  /\bstripchat\b/gi,
  /\bchaturbate\b/gi,
  /\bdildos?\b/gi,
  /\bvibrators?\b/gi,
  /\borgasms?\b/gi,
  /\bmasturbat(?:e|ing|ion)\b/gi,
  /\bthreesomes?\b/gi,
  /\bdominatrix\b/gi,
  /\bsoftcore\b/gi,
  /\bhardcore\s+sex\b/gi,
  /\bnude\s+(?:pics?|photos?|videos?|models?|girls?|women)\b/gi,
  /\bnaked\s+(?:pics?|photos?|videos?|girls?|women)\b/gi,
];

function extractMetaField(htmlHead, pattern) {
  const m = htmlHead.match(pattern);
  return m ? String(m[1] || "").trim() : "";
}

function inspectHtmlAdultSignals(rawHtml, contentType) {
  const isHtml =
    String(contentType || "").toLowerCase().includes("html") ||
    /<html|<head|<body|<title|<meta/i.test(rawHtml.slice(0, 1200));

  if (!isHtml) {
    // Also check JSON/XML (e.g., Reddit over_18 or explicit RSS feeds)
    const sample = rawHtml.slice(0, 30000);
    if (HARD_EXPLICIT_TITLE_RX.test(sample.slice(0, 2000))) {
      const strongHits = (sample.match(/\b(porn|porno|xxx|hentai|nsfw|blowjob|cumshot|creampie|camgirl|onlyfans)\b/gi) || []).length;
      if (strongHits >= 4) {
        return { blocked: true, category: "explicit-feed", reason: "Explicit adult content detected in feed." };
      }
    }
    return { blocked: false };
  }

  const headSlice = rawHtml.slice(0, 24000);

  // 1. Machine-readable adult rating / RTA label (instant)
  if (RTA_AND_ADULT_META_RX.test(headSlice)) {
    return { blocked: true, category: "adult-metadata", reason: "Site carries an 18+ / Restricted To Adults (RTA) content rating." };
  }

  // 2. Title & Meta Description check
  const titleText = extractMetaField(headSlice, /<title\b[^>]*>([\s\S]*?)<\/title>/i)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const descText =
    extractMetaField(headSlice, /<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']+)["']/i) ||
    extractMetaField(headSlice, /<meta\b[^>]*content\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["']description["']/i) ||
    extractMetaField(headSlice, /<meta\b[^>]*property\s*=\s*["']og:description["'][^>]*content\s*=\s*["']([^"']+)["']/i);
  const kwText =
    extractMetaField(headSlice, /<meta\b[^>]*name\s*=\s*["']keywords["'][^>]*content\s*=\s*["']([^"']+)["']/i);

  const metaCombined = `${titleText} ${descText} ${kwText}`;
  if (HARD_EXPLICIT_TITLE_RX.test(titleText)) {
    return { blocked: true, category: "explicit-title", reason: "Explicit adult content detected in page title." };
  }

  // 3. Visible text extraction (bounded to first 28KB of stripped visible text for <2ms speed)
  const visibleText = rawHtml
    .slice(0, 120000)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|amp|quot|#39|lt|gt);/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 28000);

  // 4. Adult 18+ age-verification wall check
  const openingText = `${metaCombined} ${visibleText.slice(0, 4500)}`;
  if (ADULT_AGE_GATE_RX.test(openingText) || ADULT_AGE_GATE_REV_RX.test(openingText)) {
    return { blocked: true, category: "adult-age-gate", reason: "18+ adult age-verification gate detected." };
  }

  // 5. Weighted dynamic explicit content scoring
  let score = 0;

  if (HARD_EXPLICIT_TITLE_RX.test(descText)) score += 50;
  if (HARD_EXPLICIT_TITLE_RX.test(kwText)) score += 45;

  const phraseSource = `${metaCombined} ${visibleText.slice(0, 14000)}`;
  let phraseHits = 0;
  for (const rx of STRONG_EXPLICIT_PHRASES) {
    rx.lastIndex = 0;
    const matches = phraseSource.match(rx);
    if (matches && matches.length) {
      phraseHits += matches.length;
      score += Math.min(80, matches.length * 40);
      if (score >= 80) break;
    }
  }

  if (score >= 80) {
    return { blocked: true, category: "explicit-content", reason: "Explicit adult content detected during real-time page scan." };
  }

  let distinctTerms = 0;
  let totalTermHits = 0;
  for (const rx of STRONG_EXPLICIT_TERMS) {
    rx.lastIndex = 0;
    const matches = visibleText.match(rx);
    if (matches && matches.length) {
      distinctTerms += 1;
      totalTermHits += matches.length;
    }
  }

  const textKb = Math.max(1, visibleText.length / 1000);
  const densityPerKb = totalTermHits / textKb;

  // High distinct explicit term count or concentrated explicit density (avoids single-mention news/medical false positives)
  if (distinctTerms >= 4 || (distinctTerms >= 3 && totalTermHits >= 6) || (totalTermHits >= 5 && densityPerKb >= 1.2)) {
    score += 80;
  } else if (distinctTerms >= 2 && totalTermHits >= 4 && phraseHits >= 1) {
    score += 75;
  } else {
    score += distinctTerms * 14 + Math.min(30, totalTermHits * 5);
  }

  if (score >= 75) {
    return { blocked: true, category: "explicit-content", reason: "Explicit adult content detected during real-time page scan." };
  }

  return { blocked: false };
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

async function handleApiCheck(url, request) {
  const rawTarget = (url.searchParams.get("url") || "").trim();
  if (!rawTarget) {
    return jsonResponse({ ok: false, error: "Missing url parameter" }, 400, "no-store", request);
  }
  let targetUrl;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid URL" }, 400, "no-store", request);
  }
  if (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") {
    return jsonResponse({ ok: false, error: "Only http/https URLs are allowed" }, 400, "no-store", request);
  }
  if (isBlockedHost(targetUrl.hostname)) {
    return jsonResponse({ ok: false, blocked: true, category: "ssrf", reason: "Blocked host" }, 403, "no-store", request);
  }
  const urlCheck = checkUrlForAdultSignals(targetUrl);
  if (urlCheck.blocked) {
    return jsonResponse({ ok: false, ...urlCheck }, 451, "private, max-age=300", request);
  }
  const dnsCheck = await checkFamilyDns(targetUrl.hostname);
  if (dnsCheck.blocked) {
    return jsonResponse({ ok: false, ...dnsCheck }, 451, "private, max-age=300", request);
  }
  return jsonResponse({ ok: true, blocked: false }, 200, "private, max-age=300", request);
}

async function handleApiFetch(url, request) {
  const rawTarget = (url.searchParams.get("url") || "").trim();
  if (!rawTarget) {
    return jsonResponse({ ok: false, error: "Missing url parameter" }, 400, "no-store", request);
  }

  let targetUrl;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid URL" }, 400, "no-store", request);
  }

  if (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") {
    return jsonResponse({ ok: false, error: "Only http/https URLs are allowed" }, 400, "no-store", request);
  }
  if (isBlockedHost(targetUrl.hostname)) {
    return jsonResponse({ ok: false, error: "Blocked host" }, 403, "no-store", request);
  }

  // Layer 1: Instant URL/TLD/Token check (<0.2ms)
  const urlCheck = checkUrlForAdultSignals(targetUrl);
  if (urlCheck.blocked) {
    console.log(JSON.stringify({ event: "adult_blocked", layer: urlCheck.category, host: targetUrl.hostname }));
    return jsonResponse({ ok: false, ...urlCheck }, 451, "private, max-age=300", request);
  }

  // Layer 2: Real-time Cloudflare 1.1.1.3 Family DNS check (~10-20ms, cached 15m)
  const dnsCheck = await checkFamilyDns(targetUrl.hostname);
  if (dnsCheck.blocked) {
    console.log(JSON.stringify({ event: "adult_blocked", layer: dnsCheck.category, host: targetUrl.hostname }));
    return jsonResponse({ ok: false, ...dnsCheck }, 451, "private, max-age=300", request);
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
        return jsonResponse({ ok: false, error: "Redirected to blocked host" }, 403, "no-store", request);
      }
      // Re-verify redirect target host (stops URL shorteners redirecting to adult domains)
      if (finalParsed.hostname.toLowerCase() !== targetUrl.hostname.toLowerCase()) {
        const redirUrlCheck = checkUrlForAdultSignals(finalParsed);
        if (redirUrlCheck.blocked) {
          console.log(JSON.stringify({ event: "adult_blocked", layer: "redirect-" + redirUrlCheck.category, host: finalParsed.hostname }));
          return jsonResponse({ ok: false, ...redirUrlCheck }, 451, "private, max-age=300", request);
        }
        const redirDnsCheck = await checkFamilyDns(finalParsed.hostname);
        if (redirDnsCheck.blocked) {
          console.log(JSON.stringify({ event: "adult_blocked", layer: "redirect-family-dns", host: finalParsed.hostname }));
          return jsonResponse({ ok: false, ...redirDnsCheck }, 451, "private, max-age=300", request);
        }
      }
    } catch {}

    if (!upstream.ok) {
      console.log(JSON.stringify({ event: "upstream_non_ok", host: targetUrl.hostname, status: upstream.status }));
      return jsonResponse({ ok: false, status: upstream.status, error: `Upstream HTTP ${upstream.status}` }, 502, "no-store", request);
    }

    const contentType = upstream.headers.get("content-type") || "";
    if (!isAllowedTextContentType(contentType)) {
      return jsonResponse({ ok: false, error: `Blocked non-text media type: ${contentType.split(";")[0]}` }, 415, "no-store", request);
    }

    let bodyText = await readBoundedText(upstream, MAX_RESPONSE_BYTES);

    // Strip heavy <script> and <style> blocks at the edge for HTML documents to reduce payload size immediately
    if (contentType.toLowerCase().includes("html") || /<html|<body|<head/i.test(bodyText.slice(0, 500))) {
      bodyText = bodyText
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "");
    }

    // Layers 3 & 4: Real-time RTA/meta/age-gate & explicit content scan BEFORE sending a single byte to the browser
    const contentCheck = inspectHtmlAdultSignals(bodyText, contentType);
    if (contentCheck.blocked) {
      console.log(JSON.stringify({ event: "adult_blocked", layer: contentCheck.category, host: targetUrl.hostname }));
      return jsonResponse({ ok: false, ...contentCheck }, 451, "private, max-age=300", request);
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
      "private, max-age=60",
      request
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
      isTimeout ? 504 : 502,
      "no-store",
      request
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

      if (url.pathname === "/api/check" && request.method === "GET") {
        return await handleApiCheck(url, request);
      }

      if (url.pathname === "/api/fetch" && request.method === "GET") {
        return await handleApiFetch(url, request);
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404, "no-store", request);
    }

    return env.ASSETS.fetch(request);
  },
};

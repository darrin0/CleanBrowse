// =========================================================
// Clean Browser (Clean Studio) Cloudflare Worker
// Serves static PWA assets + safe, zero-media /api/fetch
// with real-time multi-layer adult/explicit content blocking:
//   1. Instant Adult TLD & URL token check (<0.2ms)
//   2. Cloudflare 1.1.1.3 Family DNS-over-HTTPS (~15ms, cached)
//   3. RTA / SafeSurf / Adult meta-tag & 18+ age-gate check (<1ms)
//   4. Dynamic real-time explicit content scorer (<2ms)
// =========================================================

import {
  authenticateParentForApps,
  claimPairingCode,
  getDeviceSkin,
  recordStudioActivityAndNotify,
  resolvePairedDevice,
  resolveStudioAccess,
  saveDeviceSkin,
  submitStudioBugReport,
  unlinkDeviceWithPin,
} from "./studio-lib.js";

const MAX_RESPONSE_BYTES = 1600000; // 1.6 MB bounded read cap
const FETCH_TIMEOUT_MS = 10000;
const FAMILY_DNS_TIMEOUT_MS = 1800;
const FAMILY_DNS_CACHE_TTL_MS = 15 * 60 * 1000;
const FAMILY_DNS_CACHE_MAX = 2000;

const familyDnsCache = new Map(); // hostname -> { blocked: boolean, expiresAt: number }

const ALLOWED_ORIGINS = new Set([
  "https://clean-browser.tvstandselect.workers.dev",
]);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin);
}

function getCorsHeaders(request) {
  const origin = request?.headers?.get("Origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Studio-Device-Token",
    "Vary": "Origin",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

async function readBoundedJson(request, maxBytes = 8192) {
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    throw new Error("Payload too large");
  }
  const text = new TextDecoder().decode(buf);
  return text.trim() ? JSON.parse(text) : {};
}

function hostMatchesDomainList(hostname, list) {
  if (!Array.isArray(list) || list.length === 0) return false;
  const host = String(hostname || "").toLowerCase().trim().replace(/^www\./, "");
  if (!host) return false;
  for (const raw of list) {
    const d = String(raw || "")
      .toLowerCase()
      .trim()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
    if (!d) continue;
    if (host === d || host.endsWith("." + d)) return true;
  }
  return false;
}

async function touchStudioDeviceLastSeen(env, deviceId) {
  if (!env?.STUDIO_DB || !deviceId) return;
  try {
    await env.STUDIO_DB.prepare("UPDATE device_links SET last_seen_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), deviceId)
      .run();
  } catch {}
}

async function handleStudioPair(request, env) {
  if (!env?.STUDIO_DB) {
    return jsonResponse({ ok: false, error: "Clean Studio Family Accounts database is not connected." }, 503, "no-store", request);
  }
  try {
    const body = await readBoundedJson(request, 2048);
    const result = await claimPairingCode(env.STUDIO_DB, body.code, "browser", body.deviceLabel || "Clean Browser");
    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, result.status || 400, "no-store", request);
    }
    return jsonResponse({
      ok: true,
      paired: true,
      deviceToken: result.deviceToken,
      deviceId: result.deviceId,
      familyName: result.familyName,
      childId: result.childId,
      childName: result.childName,
      paused: result.paused,
      policy: result.policy,
    }, 200, "no-store", request);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid request payload" }, 400, "no-store", request);
  }
}

async function handleStudioUnlink(request, env) {
  if (!env?.STUDIO_DB) {
    return jsonResponse({ ok: true, unlinked: true }, 200, "no-store", request);
  }
  try {
    const body = await readBoundedJson(request, 2048);
    const token = body.deviceToken || request.headers.get("X-Studio-Device-Token") || "";
    const result = await unlinkDeviceWithPin(env.STUDIO_DB, token, String(body.pin || "").trim());
    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, result.status || 401, "no-store", request);
    }
    return jsonResponse({ ok: true, unlinked: true }, 200, "no-store", request);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid request payload" }, 400, "no-store", request);
  }
}

async function handleStudioParentLogin(request, env) {
  try {
    const body = await readBoundedJson(request, 2048);
    const result = await authenticateParentForApps(env, body.email, body.password);
    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, result.status || 401, "no-store", request);
    }
    return jsonResponse(result, 200, "no-store", request);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid request payload" }, 400, "no-store", request);
  }
}

async function handleStudioPolicy(request, env, ctx) {
  const token = request.headers.get("X-Studio-Device-Token") || "";
  if (!env?.STUDIO_DB || !token) {
    return jsonResponse({ ok: true, paired: false, linkRequired: Boolean(env?.STUDIO_DB) }, 200, "no-store", request);
  }
  const paired = await resolveStudioAccess(env, token);
  if (!paired) {
    return jsonResponse({ ok: true, paired: false, revoked: true, linkRequired: true }, 200, "no-store", request);
  }
  if (ctx && paired.deviceId) ctx.waitUntil(touchStudioDeviceLastSeen(env, paired.deviceId));
  const deviceSkin = await getDeviceSkin(env, token);
  return jsonResponse({
    ok: true,
    paired: true,
    isParent: Boolean(paired.isParent),
    childName: paired.childName,
    familyName: paired.familyName,
    paused: paired.paused,
    policy: paired.policy,
    deviceSkin,
  }, 200, "no-store", request);
}

async function handleStudioSkin(request, env) {
  const token = request.headers.get("X-Studio-Device-Token") || "";
  if (!env?.STUDIO_DB || !token) {
    return jsonResponse({ ok: false, error: "Link this device to Clean Studio first." }, 401, "no-store", request);
  }
  const paired = await resolveStudioAccess(env, token);
  if (!paired) {
    return jsonResponse({ ok: false, revoked: true, error: "Device link expired." }, 401, "no-store", request);
  }
  try {
    const body = await readBoundedJson(request, 2048);
    const result = await saveDeviceSkin(env, token, body);
    return jsonResponse(result, result.ok ? 200 : result.status || 400, "no-store", request);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid skin payload" }, 400, "no-store", request);
  }
}

async function handleStudioEvent(request, env, ctx) {
  const token = request.headers.get("X-Studio-Device-Token") || "";
  if (!env?.STUDIO_DB || !token) {
    return jsonResponse({ ok: true, recorded: false }, 200, "no-store", request);
  }
  const paired = await resolveStudioAccess(env, token);
  if (!paired) {
    return jsonResponse({ ok: false, revoked: true }, 401, "no-store", request);
  }
  if (paired.isParent) {
    return jsonResponse({ ok: true, recorded: false }, 200, "no-store", request);
  }
  try {
    const body = await readBoundedJson(request, 8192);
    const work = recordStudioActivityAndNotify(env, paired, {
      app: "browser",
      severity: body.severity || "questionable",
      category: body.category || "browsing",
      summary: body.summary || "Browser safety event",
      detail: body.detail || "",
      meta: body.meta && typeof body.meta === "object" ? body.meta : {},
    });
    if (ctx) ctx.waitUntil(work);
    else await work;
    return jsonResponse({ ok: true, recorded: true }, 200, "no-store", request);
  } catch {
    return jsonResponse({ ok: false, error: "Invalid event payload" }, 400, "no-store", request);
  }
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

async function handleApiFetch(url, request, env, ctx) {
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

  // Mandatory Clean Studio Family Policy Enforcement at the Edge
  const studioToken = request.headers.get("X-Studio-Device-Token") || "";
  let paired = null;
  if (studioToken && env?.STUDIO_DB) {
    paired = await resolveStudioAccess(env, studioToken);
  }
  if (env?.STUDIO_DB && !paired) {
    return jsonResponse(
      {
        ok: false,
        blocked: true,
        linkRequired: true,
        category: "link_required",
        reason: "Parent setup required. Link this device to Clean Studio (or sign in as a parent) to use Clean Browser.",
      },
      403,
      "no-store",
      request
    );
  }
  if (paired) {
      if (ctx && paired.deviceId) ctx.waitUntil(touchStudioDeviceLastSeen(env, paired.deviceId));
      const br = paired.policy?.browser || {};
      if (paired.paused || br.enabled === false) {
        return jsonResponse(
          {
            ok: false,
            blocked: true,
            familyBlocked: true,
            category: "family_paused",
            reason: paired.paused
              ? "Your parent paused Clean Studio apps for now."
              : "Clean Browser is turned off for your profile in Clean Studio Parent Portal.",
          },
          451,
          "no-store",
          request
        );
      }
      if (hostMatchesDomainList(targetUrl.hostname, br.blockedDomains)) {
        const cleanHost = targetUrl.hostname.toLowerCase().replace(/^www\./, "");
        if (ctx) {
          ctx.waitUntil(
            recordStudioActivityAndNotify(env, paired, {
              app: "browser",
              severity: "block",
              category: "blocked_domain",
              summary: `Blocked site attempt: ${cleanHost}`,
              detail: `URL: ${targetUrl.href}\nBlocked by parent domain blocklist.`,
              meta: { domain: cleanHost },
            })
          );
        }
        return jsonResponse(
          {
            ok: false,
            blocked: true,
            familyBlocked: true,
            category: "blocked-domain",
            reason: `Blocked by your parent in Clean Studio (${cleanHost}).`,
          },
          451,
          "no-store",
          request
        );
      }
      if (br.allowlistMode && !hostMatchesDomainList(targetUrl.hostname, br.allowedDomains)) {
        const cleanHost = targetUrl.hostname.toLowerCase().replace(/^www\./, "");
        if (ctx) {
          ctx.waitUntil(
            recordStudioActivityAndNotify(env, paired, {
              app: "browser",
              severity: "block",
              category: "allowlist_blocked",
              summary: `Site outside Approved Sites list: ${cleanHost}`,
              detail: `URL: ${targetUrl.href}\nApproved Sites Only mode is enabled.`,
              meta: { domain: cleanHost },
            })
          );
        }
        return jsonResponse(
          {
            ok: false,
            blocked: true,
            familyBlocked: true,
            category: "allowlist-only",
            reason: `${cleanHost} is not on your parent's Approved Sites list in Clean Studio.`,
          },
          451,
          "no-store",
          request
        );
      }
  }

  // Layer 1: Instant URL/TLD/Token check (<0.2ms)
  const urlCheck = checkUrlForAdultSignals(targetUrl);
  if (urlCheck.blocked) {
    console.log(JSON.stringify({ event: "adult_blocked", layer: urlCheck.category, host: targetUrl.hostname }));
    if (paired && ctx) {
      const cleanHost = targetUrl.hostname.toLowerCase().replace(/^www\./, "");
      ctx.waitUntil(
        recordStudioActivityAndNotify(env, paired, {
          app: "browser",
          severity: "block_high",
          category: urlCheck.category,
          summary: `Blocked adult/explicit site: ${cleanHost}`,
          detail: `URL: ${targetUrl.href}\nReason: ${urlCheck.reason}`,
          meta: { domain: cleanHost },
        })
      );
    }
    return jsonResponse({ ok: false, ...urlCheck }, 451, "private, max-age=300", request);
  }

  // Layer 2: Real-time Cloudflare 1.1.1.3 Family DNS check (~10-20ms, cached 15m)
  const dnsCheck = await checkFamilyDns(targetUrl.hostname);
  if (dnsCheck.blocked) {
    console.log(JSON.stringify({ event: "adult_blocked", layer: dnsCheck.category, host: targetUrl.hostname }));
    if (paired && ctx) {
      const cleanHost = targetUrl.hostname.toLowerCase().replace(/^www\./, "");
      ctx.waitUntil(
        recordStudioActivityAndNotify(env, paired, {
          app: "browser",
          severity: "block_high",
          category: dnsCheck.category,
          summary: `Blocked unsafe site (Family DNS): ${cleanHost}`,
          detail: `URL: ${targetUrl.href}\nReason: ${dnsCheck.reason}`,
          meta: { domain: cleanHost },
        })
      );
    }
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
      if (paired && ctx) {
        const cleanHost = targetUrl.hostname.toLowerCase().replace(/^www\./, "");
        ctx.waitUntil(
          recordStudioActivityAndNotify(env, paired, {
            app: "browser",
            severity: "block_high",
            category: contentCheck.category,
            summary: `Blocked explicit page content on ${cleanHost}`,
            detail: `URL: ${finalUrl}\nReason: ${contentCheck.reason}`,
            meta: { domain: cleanHost },
          })
        );
      }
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

// =========================================================
// Server-Side Safe Web Search (/api/search)
// Primary: DuckDuckGo Lite + official DuckDuckGo Instant Answer API
// Automatic Backup (ONLY when DuckDuckGo serves a bot challenge):
//   1. Official Brave Search API (if BRAVE_SEARCH_API_KEY secret is set)
//   2. Yahoo Strict SafeSearch (vm=r)
//   3. Wikipedia Search API (always-available clean fallback)
// Zero images, zero CAPTCHA links, full family policy & adult filtering.
// =========================================================
function decodeBasicHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ""; }
    })
    .replace(/&#(\d+);/g, (_, d) => {
      try { return String.fromCodePoint(parseInt(d, 10)); } catch { return ""; }
    })
    .replace(/\s+/g, " ")
    .trim();
}

function stripTagsClean(html) {
  return decodeBasicHtmlEntities(String(html || "").replace(/<[^>]+>/g, " "));
}

function isImageOrChallengeUrl(href) {
  const s = String(href || "").toLowerCase();
  if (!/^https?:\/\//.test(s)) return true;
  if (/duckduckgo\.com\/assets\/anomaly|anomaly\/images\/challenge/i.test(s)) return true;
  if (/\.(?:jpe?g|png|gif|webp|svg|ico|bmp|avif|mp4|webm|mov)(?:[?#]|$)/i.test(s)) return true;
  return false;
}

function isDdgChallengeResponse(html) {
  const s = String(html || "");
  if (!s) return true;
  return /assets\/anomaly|anomaly\/images\/challenge|anomaly-modal|please complete the following challenge|bots use duckduckgo too|cc=botnet/i.test(s);
}

function parseDdgLiteServerHtml(html) {
  if (isDdgChallengeResponse(html)) return { challenged: true, items: [] };
  const items = [];
  const seen = new Set();

  // Match result links and optional following result-snippet cells
  const linkRx = /<a\b[^>]*class=["'][^"']*result-link[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const altLinkRx = /<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*result-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippets = [];
  const snipRx = /<td\b[^>]*class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
  let sm;
  while ((sm = snipRx.exec(html)) !== null) {
    snippets.push(stripTagsClean(sm[1]).slice(0, 260));
  }

  const collectFrom = (rx) => {
    let m;
    while ((m = rx.exec(html)) !== null) {
      let href = decodeBasicHtmlEntities(m[1]);
      const uddg = href.match(/[?&]uddg=([^&]+)/i);
      if (uddg) {
        try { href = decodeURIComponent(uddg[1]); } catch {}
      }
      if (href.startsWith("//")) href = "https:" + href;
      if (isImageOrChallengeUrl(href) || /(?:^|\.)duckduckgo\.com/i.test(href)) continue;
      if (seen.has(href)) continue;
      const title = stripTagsClean(m[2]).slice(0, 180);
      if (!title) continue;
      seen.add(href);
      items.push({ title, href, snippet: snippets[items.length] || "" });
    }
  };

  collectFrom(linkRx);
  if (items.length === 0) collectFrom(altLinkRx);
  return { challenged: false, items };
}

async function fetchWithShortTimeout(targetUrl, init = {}, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(targetUrl, {
      ...init,
      signal: controller.signal,
      redirect: "follow",
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDdgInstantAnswer(query) {
  try {
    const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1&kp=1`;
    const res = await fetchWithShortTimeout(
      apiUrl,
      { headers: { "User-Agent": "CleanBrowser/1.0 (+https://clean-browser.tvstandselect.workers.dev)" } },
      4500
    );
    if (!res.ok) return { instantAnswer: null, related: [] };
    const data = await res.json();
    let instantAnswer = null;
    const abstractText = String(data?.AbstractText || data?.Answer || "").trim();
    if (abstractText) {
      instantAnswer = {
        heading: String(data?.Heading || query).trim().slice(0, 140),
        text: abstractText.slice(0, 520),
        url: String(data?.AbstractURL || "").trim(),
        source: String(data?.AbstractSource || "DuckDuckGo").trim(),
      };
    }
    const related = [];
    const seen = new Set();
    const walkTopics = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const t of arr) {
        if (t && Array.isArray(t.Topics)) {
          walkTopics(t.Topics);
          continue;
        }
        const rawUrl = String(t?.FirstURL || "").trim();
        const rawText = String(t?.Text || "").trim();
        if (!rawUrl || !rawText || seen.has(rawUrl)) continue;
        // Convert DuckDuckGo topic links to Wikipedia or skip internal DDG pages
        if (/^https?:\/\/(?:www\.)?duckduckgo\.com\//i.test(rawUrl)) continue;
        if (isImageOrChallengeUrl(rawUrl)) continue;
        seen.add(rawUrl);
        const parts = rawText.split(" - ");
        related.push({
          title: (parts[0] || rawText).slice(0, 140),
          href: rawUrl,
          snippet: parts.slice(1).join(" - ").slice(0, 220),
        });
      }
    };
    walkTopics(data?.RelatedTopics);
    return { instantAnswer, related };
  } catch {
    return { instantAnswer: null, related: [] };
  }
}

async function fetchDdgLiteWeb(query, page) {
  const offset = (page - 1) * 30;
  const ddgUrl = offset > 0
    ? `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}&kp=1&s=${offset}&dc=${offset + 1}`
    : `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}&kp=1`;
  try {
    const res = await fetchWithShortTimeout(
      ddgUrl,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      6000
    );
    const html = await res.text();
    if (res.status === 202 || isDdgChallengeResponse(html)) {
      return { challenged: true, items: [] };
    }
    if (!res.ok) return { challenged: false, items: [] };
    return parseDdgLiteServerHtml(html);
  } catch {
    return { challenged: false, items: [] };
  }
}

async function fetchBraveSearchApi(query, page, apiKey) {
  if (!apiKey) return [];
  try {
    const offset = Math.max(0, Math.min(9, page - 1));
    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&safesearch=strict&count=15&offset=${offset}`;
    const res = await fetchWithShortTimeout(
      url,
      {
        headers: {
          "Accept": "application/json",
          "X-Subscription-Token": apiKey,
        },
      },
      6500
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.web?.results) ? data.web.results : [];
    return list
      .filter((r) => r && r.url && r.title && !isImageOrChallengeUrl(r.url))
      .map((r) => ({
        title: stripTagsClean(r.title).slice(0, 180),
        href: String(r.url).trim(),
        snippet: stripTagsClean(r.description || "").slice(0, 260),
      }));
  } catch {
    return [];
  }
}

async function fetchYahooSafeSearch(query, page) {
  try {
    const start = (page - 1) * 10 + 1;
    const url = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}&vm=r&b=${start}`;
    const res = await fetchWithShortTimeout(
      url,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      6500
    );
    if (!res.ok) return [];
    const html = await res.text();
    const items = [];
    const seen = new Set();

    // Yahoo organic results live inside <div class="... algo ..."> blocks with <h3 class="title">...<a href="...">
    const blocks = html.split(/<div\b[^>]*class=["'][^"']*\balgo\b[^"']*["'][^>]*>/i).slice(1);
    for (const block of blocks) {
      const chunk = block.slice(0, 4500);
      const aMatch = chunk.match(/<h3\b[^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
        || chunk.match(/<a\b[^>]*class=["'][^"']*ac-algo[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!aMatch) continue;
      let href = decodeBasicHtmlEntities(aMatch[1]);
      // Unwrap Yahoo r.search.yahoo.com redirect /RU=<encoded>/RK=...
      const ruMatch = href.match(/\/RU=([^/]+)\//i);
      if (ruMatch) {
        try { href = decodeURIComponent(ruMatch[1]); } catch {}
      }
      if (isImageOrChallengeUrl(href)) continue;
      if (/(?:^|\.)(?:yahoo\.com|yimg\.com|bing\.com|doubleclick\.net)\//i.test(href)) continue;
      if (seen.has(href)) continue;

      const title = stripTagsClean(aMatch[2]).replace(/\s*[-|]\s*[^-|]+$/g, (m) => m).slice(0, 180);
      if (!title || title.length < 2) continue;

      const snipMatch = chunk.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)
        || chunk.match(/<div\b[^>]*class=["'][^"']*compText[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      const snippet = snipMatch ? stripTagsClean(snipMatch[1]).slice(0, 260) : "";

      seen.add(href);
      items.push({ title, href, snippet });
      if (items.length >= 15) break;
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchWikipediaSafeSearch(query, page) {
  try {
    const offset = (page - 1) * 10;
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=10&sroffset=${offset}&format=json`;
    const res = await fetchWithShortTimeout(
      url,
      { headers: { "User-Agent": "CleanBrowser/1.0 (+https://clean-browser.tvstandselect.workers.dev)" } },
      5500
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.query?.search) ? data.query.search : [];
    return list.map((r) => ({
      title: String(r.title || "").trim(),
      href: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(r.title || "").replace(/ /g, "_"))}`,
      snippet: stripTagsClean(r.snippet || "").slice(0, 260),
    }));
  } catch {
    return [];
  }
}

async function handleApiSearch(url, request, env, ctx) {
  const query = String(url.searchParams.get("q") || "").trim().slice(0, 200);
  const page = Math.max(1, Math.min(10, Number(url.searchParams.get("page") || "1") || 1));
  if (!query) {
    return jsonResponse({ ok: false, error: "Missing search query" }, 400, "no-store", request);
  }

  // Enforce Mandatory Link Gate + Family Policy
  const studioToken = request.headers.get("X-Studio-Device-Token") || "";
  let paired = null;
  if (studioToken && env?.STUDIO_DB) {
    paired = await resolveStudioAccess(env, studioToken);
  }
  if (env?.STUDIO_DB && !paired) {
    return jsonResponse(
      {
        ok: false,
        blocked: true,
        linkRequired: true,
        category: "link_required",
        reason: "Parent setup required. Link this device to Clean Studio (or sign in as a parent) to search.",
      },
      403,
      "no-store",
      request
    );
  }
  if (paired) {
    if (ctx && paired.deviceId) ctx.waitUntil(touchStudioDeviceLastSeen(env, paired.deviceId));
    const br = paired.policy?.browser || {};
    if (paired.paused || br.enabled === false) {
      return jsonResponse(
        {
          ok: false,
          blocked: true,
          familyBlocked: true,
          category: "family_paused",
          reason: paired.paused
            ? "Your parent paused Clean Studio apps for now."
            : "Clean Browser is turned off for your profile in Clean Studio Parent Portal.",
        },
        451,
        "no-store",
        request
      );
    }
  }

  // Run DuckDuckGo Lite + DuckDuckGo Instant Answer API in parallel
  const [ddgRes, iaRes] = await Promise.all([
    fetchDdgLiteWeb(query, page),
    page === 1 ? fetchDdgInstantAnswer(query) : Promise.resolve({ instantAnswer: null, related: [] }),
  ]);

  let engine = "duckduckgo";
  let ddgChallenged = Boolean(ddgRes.challenged);
  let rawItems = Array.isArray(ddgRes.items) ? ddgRes.items : [];

  // Fallback ONLY when DuckDuckGo Lite returned a challenge or 0 results
  if (rawItems.length === 0) {
    if (env?.BRAVE_SEARCH_API_KEY) {
      const braveItems = await fetchBraveSearchApi(query, page, env.BRAVE_SEARCH_API_KEY);
      if (braveItems.length > 0) {
        rawItems = braveItems;
        engine = "brave";
      }
    }
    if (rawItems.length === 0) {
      const yahooItems = await fetchYahooSafeSearch(query, page);
      if (yahooItems.length > 0) {
        rawItems = yahooItems;
        engine = "yahoo";
      }
    }
    if (rawItems.length === 0 && iaRes.related.length > 0) {
      rawItems = iaRes.related;
      engine = "duckduckgo-ia";
    }
    if (rawItems.length === 0) {
      const wikiItems = await fetchWikipediaSafeSearch(query, page);
      if (wikiItems.length > 0) {
        rawItems = wikiItems;
        engine = "wikipedia";
      }
    }
  }

  // Filter every result through adult URL check + parent blocked/allowed domains
  const brPolicy = paired?.policy?.browser || {};
  const filteredItems = [];
  const seen = new Set();
  for (const item of rawItems) {
    if (!item || !item.href || seen.has(item.href)) continue;
    let parsed;
    try { parsed = new URL(item.href); } catch { continue; }
    if (isBlockedHost(parsed.hostname)) continue;
    if (checkUrlForAdultSignals(parsed).blocked) continue;
    if (paired && !paired.isParent) {
      if (hostMatchesDomainList(parsed.hostname, brPolicy.blockedDomains)) continue;
      if (brPolicy.allowlistMode && !hostMatchesDomainList(parsed.hostname, brPolicy.allowedDomains)) continue;
    }
    seen.add(item.href);
    filteredItems.push({
      title: String(item.title || parsed.hostname).slice(0, 180),
      href: item.href,
      snippet: String(item.snippet || "").slice(0, 260),
    });
  }

  let safeInstant = iaRes.instantAnswer;
  if (safeInstant && safeInstant.url) {
    try {
      const iaUrl = new URL(safeInstant.url);
      if (checkUrlForAdultSignals(iaUrl).blocked || (paired && !paired.isParent && hostMatchesDomainList(iaUrl.hostname, brPolicy.blockedDomains))) {
        safeInstant = null;
      }
    } catch {
      safeInstant = null;
    }
  }

  return jsonResponse(
    {
      ok: true,
      engine,
      ddgChallenged,
      instantAnswer: safeInstant,
      items: filteredItems,
    },
    200,
    "private, max-age=60",
    request
  );
}

export default {
  async fetch(request, env, ctx) {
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

      if (url.pathname === "/api/bug-report" && request.method === "POST") {
        try {
          const body = await readBoundedJson(request, 16384);
          const result = await submitStudioBugReport(request, env, body, "browser");
          return jsonResponse(result, result.ok ? 201 : result.status || 400, "no-store", request);
        } catch {
          return jsonResponse({ ok: false, error: "Invalid bug report payload" }, 400, "no-store", request);
        }
      }
      if (url.pathname === "/api/studio/pair" && request.method === "POST") {
        return await handleStudioPair(request, env);
      }
      if (url.pathname === "/api/studio/parent-login" && request.method === "POST") {
        return await handleStudioParentLogin(request, env);
      }
      if (url.pathname === "/api/studio/unlink" && request.method === "POST") {
        return await handleStudioUnlink(request, env);
      }
      if (url.pathname === "/api/studio/policy" && request.method === "GET") {
        return await handleStudioPolicy(request, env, ctx);
      }
      if (url.pathname === "/api/studio/skin" && request.method === "POST") {
        return await handleStudioSkin(request, env);
      }
      if (url.pathname === "/api/studio/event" && request.method === "POST") {
        return await handleStudioEvent(request, env, ctx);
      }

      if (url.pathname === "/api/check" && request.method === "GET") {
        return await handleApiCheck(url, request);
      }

      if (url.pathname === "/api/search" && request.method === "GET") {
        return await handleApiSearch(url, request, env, ctx);
      }

      if (url.pathname === "/api/fetch" && request.method === "GET") {
        return await handleApiFetch(url, request, env, ctx);
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404, "no-store", request);
    }

    return env.ASSETS.fetch(request);
  },
};

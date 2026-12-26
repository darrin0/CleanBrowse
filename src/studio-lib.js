// ============================================================================
// Clean Studio — Shared Multi-Family Auth, Policy, Pairing & Web Push Library
// Uses Cloudflare D1 (env.STUDIO_DB) + Web Crypto (PBKDF2, HMAC, RFC 8291 Push)
// ============================================================================

export const AI_CATEGORY_DEFAULTS = {
  image_media_request: true,
  sexual_adult: true,
  self_harm: true,
  violence_weapons: true,
  drugs_alcohol: true,
  hate_harassment: true,
  profanity: true,
  jailbreak_bypass: true,
  personal_info: true,
  scary_horror: true,
  dating_romance: true,
  gambling_scams: true,
  politics_mature_news: true,
};

export const LOCKED_AI_CATEGORIES = new Set([
  "image_media_request",
  "sexual_adult",
  "self_harm",
  "violence_weapons",
  "drugs_alcohol",
  "hate_harassment",
  "profanity",
  "jailbreak_bypass",
]);

export function defaultChildPolicy(ageBand = "under_10") {
  const isTeen = ageBand === "teen_14_17";
  const isTween = ageBand === "tween_10_13";
  const aiCategories = { ...AI_CATEGORY_DEFAULTS };
  if (isTeen) {
    aiCategories.scary_horror = false;
    aiCategories.politics_mature_news = false;
  }
  return {
    quietHoursEnabled: false,
    quietStart: "20:30",
    quietEnd: "07:00",
    customBlockedWords: [],
    ai: {
      enabled: true,
      agePreset: isTeen ? "teen_14_17" : isTween ? "tween_10_13" : "strict_under_10",
      dailyMessageLimit: isTeen ? 100 : isTween ? 60 : 40,
      homeworkHelperMode: true,
      categories: aiCategories,
    },
    browser: {
      enabled: true,
      allowlistMode: !isTeen && !isTween,
      allowedDomains: ["wikipedia.org", "nasa.gov", "khanacademy.org", "pbskids.org"],
      blockedDomains: [],
      flagRedactionThreshold: isTeen ? 8 : isTween ? 5 : 3,
    },
    music: {
      enabled: true,
      strictLyricMuteLocked: true,
      filterLordsNameInVain: true,
      podcastsAllowed: true,
      autoScanAllowed: isTeen,
      flagMuteThreshold: isTeen ? 8 : isTween ? 5 : 3,
    },
  };
}

export function defaultNotificationPrefs() {
  return {
    highSeverityBlock: "instant", // "instant" | "digest" | "off"
    standardBlock: "instant",     // "instant" | "digest" | "off"
    questionable: "instant",      // "instant" | "digest" | "off"
    dailyLimitWarning: "instant", // "instant" | "off"
    pushEnabled: true,
    emailEnabled: false,
  };
}

export function defaultMemberNotificationPrefs() {
  return {
    ...defaultNotificationPrefs(),
    useChildRules: true,
  };
}

function cleanStringList(arr, maxItems = 100, maxLen = 60, lower = false) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    let s = String(raw || "").trim().replace(/\s+/g, " ").slice(0, maxLen);
    if (lower) s = s.toLowerCase();
    const k = s.toLowerCase();
    if (s.length >= 2 && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeChildPolicy(raw, ageBand = "under_10") {
  const base = defaultChildPolicy(ageBand);
  const input = raw && typeof raw === "object" ? raw : {};
  const timeRx = /^([01]\d|2[0-3]):([0-5]\d)$/;

  const aiIn = input.ai && typeof input.ai === "object" ? input.ai : {};
  const rawCats = aiIn.categories && typeof aiIn.categories === "object" ? aiIn.categories : {};
  const categories = {};
  for (const [k, defVal] of Object.entries(AI_CATEGORY_DEFAULTS)) {
    categories[k] = LOCKED_AI_CATEGORIES.has(k)
      ? true
      : typeof rawCats[k] === "boolean"
        ? rawCats[k]
        : defVal;
  }

  let dailyLimit = Number(aiIn.dailyMessageLimit);
  if (!Number.isFinite(dailyLimit)) dailyLimit = base.ai.dailyMessageLimit;
  dailyLimit = Math.max(0, Math.min(200, Math.round(dailyLimit)));

  const brIn = input.browser && typeof input.browser === "object" ? input.browser : {};
  let flagRedactions = Number(brIn.flagRedactionThreshold);
  if (!Number.isFinite(flagRedactions)) flagRedactions = base.browser.flagRedactionThreshold;
  flagRedactions = Math.max(1, Math.min(50, Math.round(flagRedactions)));

  const muIn = input.music && typeof input.music === "object" ? input.music : {};
  let flagMutes = Number(muIn.flagMuteThreshold);
  if (!Number.isFinite(flagMutes)) flagMutes = base.music.flagMuteThreshold;
  flagMutes = Math.max(1, Math.min(50, Math.round(flagMutes)));

  return {
    quietHoursEnabled: Boolean(input.quietHoursEnabled),
    quietStart: timeRx.test(String(input.quietStart || "")) ? String(input.quietStart) : base.quietStart,
    quietEnd: timeRx.test(String(input.quietEnd || "")) ? String(input.quietEnd) : base.quietEnd,
    customBlockedWords: cleanStringList(input.customBlockedWords, 100, 60, false),
    ai: {
      enabled: aiIn.enabled !== false,
      agePreset:
        aiIn.agePreset === "teen_14_17"
          ? "teen_14_17"
          : aiIn.agePreset === "tween_10_13"
            ? "tween_10_13"
            : "strict_under_10",
      dailyMessageLimit: dailyLimit,
      homeworkHelperMode: aiIn.homeworkHelperMode !== false,
      categories,
    },
    browser: {
      enabled: brIn.enabled !== false,
      allowlistMode: Boolean(brIn.allowlistMode),
      allowedDomains: cleanStringList(
        Array.isArray(brIn.allowedDomains) ? brIn.allowedDomains : base.browser.allowedDomains,
        100,
        100,
        true
      ),
      blockedDomains: cleanStringList(brIn.blockedDomains, 150, 100, true),
      flagRedactionThreshold: flagRedactions,
    },
    music: {
      enabled: muIn.enabled !== false,
      strictLyricMuteLocked: muIn.strictLyricMuteLocked !== false,
      filterLordsNameInVain: muIn.filterLordsNameInVain !== false,
      podcastsAllowed: muIn.podcastsAllowed !== false,
      autoScanAllowed: Boolean(muIn.autoScanAllowed),
      flagMuteThreshold: flagMutes,
    },
  };
}

export function sanitizeNotificationPrefs(raw, includeMemberFlag = false) {
  const base = includeMemberFlag ? defaultMemberNotificationPrefs() : defaultNotificationPrefs();
  const input = raw && typeof raw === "object" ? raw : {};
  const validMode = (v, allowDigest = true) => {
    if (v === "instant" || v === "off") return v;
    if (allowDigest && v === "digest") return v;
    return null;
  };
  const out = {
    highSeverityBlock: validMode(input.highSeverityBlock, true) || base.highSeverityBlock,
    standardBlock: validMode(input.standardBlock, true) || base.standardBlock,
    questionable: validMode(input.questionable, true) || base.questionable,
    dailyLimitWarning: validMode(input.dailyLimitWarning, false) || base.dailyLimitWarning,
    pushEnabled: input.pushEnabled !== false,
    emailEnabled: Boolean(input.emailEnabled),
  };
  if (includeMemberFlag) {
    out.useChildRules = input.useChildRules !== false;
  }
  return out;
}

// ============================================================================
// Encoding & Web Crypto Helpers
// ============================================================================

export function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(str) {
  const clean = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "===".slice((clean.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a instanceof Uint8Array ? a : new Uint8Array(a), offset);
    offset += a.byteLength;
  }
  return out;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || "")));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashSecret(secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return `pbkdf2$${toBase64Url(salt)}$${toBase64Url(bits)}`;
}

export async function verifyHashedSecret(secret, stored) {
  if (typeof stored !== "string" || !stored.startsWith("pbkdf2$")) return false;
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  try {
    const salt = fromBase64Url(parts[1]);
    const expected = fromBase64Url(parts[2]);
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(String(secret || "")),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
        keyMaterial,
        256
      )
    );
    if (derived.byteLength !== expected.byteLength) return false;
    return crypto.subtle.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function getSystemKv(db, key) {
  const row = await db.prepare("SELECT value FROM system_kv WHERE key = ?").bind(key).first();
  return row ? row.value : null;
}

async function setSystemKv(db, key, value) {
  await db
    .prepare(
      `INSERT INTO system_kv (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(key, value, new Date().toISOString())
    .run();
}

export async function getOrCreateStudioSigningKey(env) {
  let seed = env.STUDIO_SECRET || "";
  if (!seed && env.STUDIO_DB) {
    seed = await getSystemKv(env.STUDIO_DB, "studio_hmac_secret");
    if (!seed) {
      seed = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
      await setSystemKv(env.STUDIO_DB, "studio_hmac_secret", seed);
    }
  }
  if (!seed) return null;
  const keyBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`clean-studio:${seed}`));
  return crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function signStudioToken(env, payloadObj) {
  const key = await getOrCreateStudioSigningKey(env);
  if (!key) return null;
  const bodyB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bodyB64));
  return `${bodyB64}.${toBase64Url(sig)}`;
}

export async function verifyStudioToken(env, token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const key = await getOrCreateStudioSigningKey(env);
  if (!key) return null;
  try {
    const expected = new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(parts[0]))
    );
    const provided = fromBase64Url(parts[1]);
    if (provided.byteLength !== expected.byteLength) return null;
    if (!crypto.subtle.timingSafeEqual(provided, expected)) return null;
    const obj = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    if (typeof obj?.exp === "number" && Date.now() > obj.exp) return null;
    return obj;
  } catch {
    return null;
  }
}

// ============================================================================
// Device Token Resolution & Cross-App Event Logging
// ============================================================================

export async function resolvePairedDevice(db, rawDeviceToken) {
  if (!db || !rawDeviceToken || typeof rawDeviceToken !== "string") return null;
  const tokenHash = await sha256Hex(rawDeviceToken.trim());
  const row = await db
    .prepare(
      `SELECT d.id AS device_id, d.family_id, d.child_id, d.app, d.device_label, d.revoked,
              c.name AS child_name, c.age_band, c.policy_json, c.notifications_json, c.paused,
              f.family_name, f.alert_email, f.email AS parent_email
       FROM device_links d
       JOIN children c ON c.id = d.child_id
       JOIN families f ON f.id = d.family_id
       WHERE d.token_hash = ? AND d.revoked = 0`
    )
    .bind(tokenHash)
    .first();
  if (!row) return null;

  let policy;
  let notifications;
  try {
    policy = sanitizeChildPolicy(JSON.parse(row.policy_json), row.age_band);
  } catch {
    policy = defaultChildPolicy(row.age_band);
  }
  try {
    notifications = sanitizeNotificationPrefs(JSON.parse(row.notifications_json));
  } catch {
    notifications = defaultNotificationPrefs();
  }

  return {
    deviceId: row.device_id,
    familyId: row.family_id,
    familyName: row.family_name,
    childId: row.child_id,
    childName: row.child_name,
    ageBand: row.age_band,
    app: row.app,
    deviceLabel: row.device_label,
    paused: Boolean(row.paused),
    policy,
    notifications,
    alertEmail: row.alert_email || row.parent_email || "",
  };
}

export async function claimPairingCode(db, code, app, deviceLabel = "") {
  const cleanCode = String(code || "").replace(/\D/g, "").slice(0, 6);
  if (cleanCode.length !== 6) {
    return { ok: false, status: 400, error: "Please enter a valid 6-digit pairing code." };
  }
  const now = Date.now();
  const row = await db
    .prepare(
      `SELECT p.code, p.family_id, p.child_id, p.expires_at, p.used,
              c.name AS child_name, c.age_band, c.policy_json, c.notifications_json, c.paused,
              f.family_name
       FROM pairing_codes p
       JOIN children c ON c.id = p.child_id
       JOIN families f ON f.id = p.family_id
       WHERE p.code = ?`
    )
    .bind(cleanCode)
    .first();

  if (!row) {
    return { ok: false, status: 404, error: "Pairing code not found. Generate a fresh code in Clean Studio." };
  }
  if (row.used) {
    return { ok: false, status: 410, error: "That pairing code was already used. Generate a new one in Clean Studio." };
  }
  if (now > Number(row.expires_at)) {
    return { ok: false, status: 410, error: "That pairing code expired. Generate a new one in Clean Studio." };
  }

  const rawToken = `csdev_${toBase64Url(crypto.getRandomValues(new Uint8Array(24)))}`;
  const tokenHash = await sha256Hex(rawToken);
  const deviceId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  // Unified pairing: one device link covers Clean AI, Clean Music & Clean Browser together
  const safeApp = "all";
  const safeLabel = String(deviceLabel || "").trim().slice(0, 60) || "Child Device";

  await db.batch([
    db.prepare("UPDATE pairing_codes SET used = 1 WHERE code = ?").bind(cleanCode),
    db
      .prepare(
        `INSERT INTO device_links (id, family_id, child_id, app, device_label, token_hash, revoked, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(deviceId, row.family_id, row.child_id, safeApp, safeLabel, tokenHash, nowIso, nowIso),
  ]);

  let policy;
  try {
    policy = sanitizeChildPolicy(JSON.parse(row.policy_json), row.age_band);
  } catch {
    policy = defaultChildPolicy(row.age_band);
  }

  return {
    ok: true,
    deviceToken: rawToken,
    deviceId,
    familyName: row.family_name,
    childId: row.child_id,
    childName: row.child_name,
    ageBand: row.age_band,
    paused: Boolean(row.paused),
    policy,
  };
}

export function buildParentAdultPolicy() {
  return {
    quietHoursEnabled: false,
    quietStart: "20:30",
    quietEnd: "07:00",
    customBlockedWords: [],
    ai: {
      enabled: true,
      agePreset: "adult_clean",
      dailyMessageLimit: 0,
      homeworkHelperMode: false,
      categories: {
        personal_info: false,
        scary_horror: false,
        dating_romance: false,
        gambling_scams: false,
        politics_news: false,
      },
    },
    browser: {
      enabled: true,
      allowlistOnly: false,
      allowedDomains: [],
      blockedDomains: [],
      flagThreshold: 999,
    },
    music: {
      enabled: true,
      strictLyricMuteLocked: false,
      filterLordsNameInVain: true,
      podcastsAllowed: true,
      autoScanAllowed: true,
      flagMuteThreshold: 999,
    },
  };
}

export async function authenticateParentForApps(env, rawEmail, rawPassword) {
  if (!env?.STUDIO_DB) {
    return { ok: false, status: 503, error: "Clean Studio database is not connected." };
  }
  const email = String(rawEmail || "").trim().toLowerCase();
  const password = String(rawPassword || "");
  if (!email || !password) {
    return { ok: false, status: 400, error: "Enter your Clean Studio parent email and password." };
  }

  let familyId = "";
  let memberId = "";
  let displayName = "Parent";
  let familyName = "Clean Studio";
  let passwordHash = "";

  const memberRow = await env.STUDIO_DB.prepare(
    `SELECT m.id, m.family_id, m.email, m.display_name, m.password_hash, f.family_name
     FROM family_members m
     JOIN families f ON f.id = m.family_id
     WHERE m.email = ?`
  )
    .bind(email)
    .first();

  if (memberRow) {
    familyId = memberRow.family_id;
    memberId = memberRow.id;
    displayName = memberRow.display_name || "Parent";
    familyName = memberRow.family_name || "Clean Studio";
    passwordHash = memberRow.password_hash || "";
  } else {
    const famRow = await env.STUDIO_DB.prepare(
      "SELECT id, family_name, email, password_hash FROM families WHERE email = ?"
    )
      .bind(email)
      .first();
    if (famRow) {
      familyId = famRow.id;
      memberId = `owner_${famRow.id}`;
      displayName = (famRow.email || "Parent").split("@")[0].slice(0, 30) || "Parent";
      familyName = famRow.family_name || "Clean Studio";
      passwordHash = famRow.password_hash || "";
    }
  }

  if (!familyId || !passwordHash || !(await verifyHashedSecret(password, passwordHash))) {
    return { ok: false, status: 401, error: "Incorrect parent email or password." };
  }

  const signed = await signStudioToken(env, {
    kind: "parent_app",
    familyId,
    memberId,
    displayName,
    familyName,
    exp: Date.now() + 90 * 24 * 60 * 60 * 1000,
  });
  if (!signed) {
    return { ok: false, status: 500, error: "Could not create parent session token." };
  }

  return {
    ok: true,
    paired: true,
    isParent: true,
    deviceToken: `csparent_${signed}`,
    familyName,
    displayName,
    childName: `${displayName} (Parent)`,
    paused: false,
    policy: buildParentAdultPolicy(),
  };
}

export async function resolveStudioAccess(env, rawToken) {
  if (!env?.STUDIO_DB || !rawToken || typeof rawToken !== "string") return null;
  const trimmed = rawToken.trim();
  if (trimmed.startsWith("csparent_")) {
    const payload = await verifyStudioToken(env, trimmed.slice("csparent_".length));
    if (!payload || payload.kind !== "parent_app" || !payload.familyId) return null;
    const fam = await env.STUDIO_DB.prepare("SELECT id, family_name FROM families WHERE id = ?")
      .bind(payload.familyId)
      .first();
    if (!fam) return null;
    const displayName = String(payload.displayName || "Parent").slice(0, 40);
    return {
      isParent: true,
      deviceId: null,
      familyId: fam.id,
      familyName: fam.family_name || payload.familyName || "Clean Studio",
      childId: null,
      childName: `${displayName} (Parent)`,
      displayName,
      ageBand: "adult_clean",
      app: "all",
      deviceLabel: `${displayName} (Parent)`,
      paused: false,
      policy: buildParentAdultPolicy(),
      notifications: defaultNotificationPrefs(),
      alertEmail: "",
    };
  }
  const paired = await resolvePairedDevice(env.STUDIO_DB, trimmed);
  if (!paired) return null;
  return { isParent: false, ...paired };
}

export async function unlinkDeviceWithPin(db, rawDeviceToken, pin) {
  if (typeof rawDeviceToken === "string" && rawDeviceToken.trim().startsWith("csparent_")) {
    return { ok: true, unlinked: true };
  }
  const paired = await resolvePairedDevice(db, rawDeviceToken);
  if (!paired) {
    return { ok: true, unlinked: true };
  }
  const fam = await db
    .prepare("SELECT pin_hash FROM families WHERE id = ?")
    .bind(paired.familyId)
    .first();
  if (!fam || !(await verifyHashedSecret(pin, fam.pin_hash))) {
    return { ok: false, status: 401, error: "Incorrect Family Parent PIN." };
  }
  await db.prepare("UPDATE device_links SET revoked = 1 WHERE id = ?").bind(paired.deviceId).run();
  return { ok: true, unlinked: true };
}

// ============================================================================
// RFC 8291 (aes128gcm) + RFC 8292 (VAPID) Web Push Engine (Pure Web Crypto)
// ============================================================================

export async function getOrCreateVapidKeys(db) {
  const existing = await getSystemKv(db, "vapid_keys_jwk");
  if (existing) {
    try {
      return JSON.parse(existing);
    } catch {}
  }

  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const record = {
    publicKey: toBase64Url(rawPub),
    privateJwk,
  };
  await setSystemKv(db, "vapid_keys_jwk", JSON.stringify(record));
  return record;
}

async function hmacSha256(keyBytes, dataBytes) {
  const k = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, dataBytes));
}

async function createVapidJwt(vapidKeys, audienceOrigin) {
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payloadB64 = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        aud: audienceOrigin,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: "mailto:alerts@cleanstudio.app",
      })
    )
  );
  const unsigned = `${headerB64}.${payloadB64}`;
  const signingKey = await crypto.subtle.importKey(
    "jwk",
    vapidKeys.privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKey,
      new TextEncoder().encode(unsigned)
    )
  );
  return `${unsigned}.${toBase64Url(sig)}`;
}

async function encryptWebPushPayload(p256dhB64Url, authB64Url, payloadStr) {
  const uaPubBytes = fromBase64Url(p256dhB64Url);
  const authSecret = fromBase64Url(authB64Url);
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const asKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const asPubBytes = new Uint8Array(await crypto.subtle.exportKey("raw", asKeys.publicKey));
  const uaPubKey = await crypto.subtle.importKey(
    "raw",
    uaPubBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaPubKey }, asKeys.privateKey, 256)
  );

  const enc = new TextEncoder();
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(enc.encode("WebPush: info\0"), uaPubBytes, asPubBytes, new Uint8Array([1]));
  const ikm = await hmacSha256(prkKey, keyInfo);

  const prk = await hmacSha256(salt, ikm);
  const cek = (
    await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))
  ).slice(0, 16);
  const nonce = (
    await hmacSha256(prk, concatBytes(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))
  ).slice(0, 12);

  const plaintext = concatBytes(enc.encode(payloadStr), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext)
  );

  // Header: salt(16) + rs(4, 4096) + idlen(1, 65) + keyid(65)
  const rsBytes = new Uint8Array([0, 0, 16, 0]); // 4096 big-endian
  const idLen = new Uint8Array([asPubBytes.byteLength]);
  return concatBytes(salt, rsBytes, idLen, asPubBytes, ciphertext);
}

export async function sendWebPushToFamily(db, familyId, notificationObj, memberId = null) {
  if (!db || !familyId) return { sent: 0, attempted: 0, failed: 0, lastError: "" };
  let subsRes;
  if (memberId !== null && memberId !== undefined) {
    subsRes = await db
      .prepare("SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE family_id = ? AND COALESCE(member_id, '') = ?")
      .bind(familyId, String(memberId))
      .all();
  } else {
    subsRes = await db
      .prepare("SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE family_id = ?")
      .bind(familyId)
      .all();
  }
  const subs = Array.isArray(subsRes?.results) ? subsRes.results : [];
  if (subs.length === 0) return { sent: 0, attempted: 0, failed: 0, lastError: "" };

  const vapid = await getOrCreateVapidKeys(db);
  const payloadStr = JSON.stringify(notificationObj);
  let sent = 0;
  let failed = 0;
  let lastError = "";

  await Promise.all(
    subs.map(async (sub) => {
      try {
        const endpointOrigin = new URL(sub.endpoint).origin;
        const jwt = await createVapidJwt(vapid, endpointOrigin);
        const body = await encryptWebPushPayload(sub.p256dh, sub.auth, payloadStr);
        const res = await fetch(sub.endpoint, {
          method: "POST",
          headers: {
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: "86400",
            Urgency: "high",
            Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
          },
          body,
        });
        if (res.status === 404 || res.status === 410) {
          failed += 1;
          lastError = `Expired subscription (HTTP ${res.status}) — please re-enable Push Alerts on that device.`;
          await db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(sub.id).run();
          console.warn(JSON.stringify({ event: "web_push_expired", status: res.status, origin: endpointOrigin }));
        } else if (res.ok || res.status === 201) {
          sent += 1;
        } else {
          failed += 1;
          let errBody = "";
          try { errBody = (await res.text()).slice(0, 200); } catch {}
          lastError = `Push endpoint returned HTTP ${res.status}${errBody ? `: ${errBody}` : ""}`;
          console.error(
            JSON.stringify({
              event: "web_push_rejected",
              status: res.status,
              origin: endpointOrigin,
              body: errBody,
            })
          );
        }
      } catch (err) {
        failed += 1;
        lastError = err instanceof Error ? err.message : String(err);
        console.error(
          JSON.stringify({
            event: "web_push_failed",
            error: lastError,
          })
        );
      }
    })
  );
  return { sent, attempted: subs.length, failed, lastError };
}

export async function sendOptionalAlertEmail(env, toEmail, subject, bodyText) {
  if (!env?.RESEND_API_KEY || !toEmail) return false;
  const from = env.ALERT_FROM_EMAIL || "Clean Studio Alerts <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject,
        text: bodyText,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function shouldNotifyInstant(notifications, severity) {
  if (!notifications) return false;
  if (severity === "block_high") return notifications.highSeverityBlock === "instant";
  if (severity === "block") return notifications.standardBlock === "instant";
  if (severity === "questionable") return notifications.questionable === "instant";
  if (severity === "limit_warning") return notifications.dailyLimitWarning === "instant";
  return false;
}

export async function recordStudioActivityAndNotify(env, paired, event) {
  const db = env?.STUDIO_DB;
  if (!db || !paired || paired.isParent || !paired.childId) return null;

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const severity = ["block_high", "block", "questionable", "limit_warning", "normal"].includes(
    event.severity
  )
    ? event.severity
    : "normal";
  const app = ["ai", "music", "browser"].includes(event.app) ? event.app : paired.app || "ai";

  await db
    .prepare(
      `INSERT INTO activity_events
       (id, family_id, child_id, device_id, app, severity, category, summary, detail, meta_json, reviewed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .bind(
      id,
      paired.familyId,
      paired.childId,
      paired.deviceId || "",
      app,
      severity,
      String(event.category || "").slice(0, 60),
      String(event.summary || "").slice(0, 240),
      String(event.detail || "").slice(0, 1200),
      JSON.stringify(event.meta || {}).slice(0, 1000),
      createdAt
    )
    .run();

  const appLabel = app === "ai" ? "Clean AI" : app === "music" ? "Clean Music" : "Clean Browser";
  const sevLabel =
    severity === "block_high"
      ? "Urgent Block"
      : severity === "block"
        ? "Blocked"
        : severity === "questionable"
          ? "Questionable Content"
          : "Notice";
  const title = `${sevLabel} · ${paired.childName} (${appLabel})`;
  const body = String(event.summary || "Tap to review in Clean Studio Parent Portal.").slice(0, 180);
  const pushPayload = {
    title,
    body,
    tag: `clean-studio-${severity}-${paired.childId}`,
    url: "/?portal=alerts",
    eventId: id,
  };
  const emailBody = `${title}\n\n${event.summary || ""}\n\nDetails:\n${event.detail || "(none)"}\n\nReview in Clean Studio: https://clean-studio.tvstandselect.workers.dev/?portal=alerts`;

  // Check for separate co-parent accounts in family_members so each parent gets alerts per their own preferences
  let members = [];
  try {
    const mRes = await db
      .prepare("SELECT id, email, alert_email, notifications_json FROM family_members WHERE family_id = ?")
      .bind(paired.familyId)
      .all();
    members = Array.isArray(mRes?.results) ? mRes.results : [];
  } catch {
    members = [];
  }

  if (members.length > 0) {
    await Promise.all(
      members.map(async (m) => {
        let mPrefs;
        try {
          mPrefs = sanitizeNotificationPrefs(JSON.parse(m.notifications_json), true);
        } catch {
          mPrefs = defaultMemberNotificationPrefs();
        }
        const effective = mPrefs.useChildRules !== false ? paired.notifications : mPrefs;
        if (!shouldNotifyInstant(effective, severity)) return;

        if (effective.pushEnabled) {
          await sendWebPushToFamily(db, paired.familyId, pushPayload, m.id);
        }
        const targetEmail = m.alert_email || m.email || "";
        if (effective.emailEnabled && targetEmail) {
          await sendOptionalAlertEmail(env, targetEmail, title, emailBody);
        }
      })
    );
    // Also deliver to any legacy push subscriptions not yet tied to a member_id
    if (shouldNotifyInstant(paired.notifications, severity) && paired.notifications.pushEnabled) {
      await sendWebPushToFamily(db, paired.familyId, pushPayload, "");
    }
  } else if (shouldNotifyInstant(paired.notifications, severity)) {
    if (paired.notifications.pushEnabled) {
      await sendWebPushToFamily(db, paired.familyId, pushPayload);
    }
    if (paired.notifications.emailEnabled && paired.alertEmail) {
      await sendOptionalAlertEmail(env, paired.alertEmail, title, emailBody);
    }
  }

  return id;
}

// ============================================================================
// Privacy-Safe In-App Bug Reporting (Zero PII, IP-Hash Rate Limited)
// ============================================================================

const VALID_BUG_APPS = new Set(["studio", "ai", "music", "browser", "tv", "code"]);
const VALID_BUG_CATEGORIES = new Set(["bug", "feature", "install", "filter", "ui", "other"]);

function scrubDiagnosticString(raw) {
  return String(raw || "")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/csdev_[A-Za-z0-9_-]+/g, "[token]")
    .replace(/\?[^\s)]+/g, "") // strip query params
    .trim()
    .slice(0, 260);
}

export async function submitStudioBugReport(request, env, body, defaultApp = "studio", extra = {}) {
  const db = env?.STUDIO_DB;
  if (!db) {
    return { ok: false, status: 503, error: "Bug report storage is not connected." };
  }

  const input = body && typeof body === "object" ? body : {};
  const app = VALID_BUG_APPS.has(input.app) ? input.app : (VALID_BUG_APPS.has(defaultApp) ? defaultApp : "studio");
  const category = VALID_BUG_CATEGORIES.has(input.category) ? input.category : "bug";
  const summary = String(input.summary || "").trim().replace(/\s+/g, " ").slice(0, 240);
  const steps = String(input.steps || "").trim().slice(0, 1500);
  const expected = String(input.expected || "").trim().slice(0, 600);

  if (summary.length < 5) {
    return { ok: false, status: 400, error: "Please write a brief summary of the issue (at least 5 characters)." };
  }

  // Rate limit: max 5 reports per hour per hashed client IP
  const rawIp =
    request?.headers?.get("CF-Connecting-IP") ||
    request?.headers?.get("X-Forwarded-For") ||
    "unknown";
  const ipHash = await sha256Hex(`bug-rl:${rawIp.split(",")[0].trim()}`);
  const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recentRow = await db
    .prepare("SELECT COUNT(*) AS cnt FROM bug_reports WHERE ip_hash = ? AND created_at >= ?")
    .bind(ipHash, oneHourAgoIso)
    .first();
  if (Number(recentRow?.cnt || 0) >= 5) {
    return { ok: false, status: 429, error: "Too many reports submitted recently. Please try again in an hour." };
  }

  const rawDiags = Array.isArray(input.diagnostics) ? input.diagnostics.slice(-25) : [];
  const safeDiags = rawDiags
    .filter((d) => d && typeof d === "object")
    .map((d) => ({
      t: String(d.t || "").slice(0, 30),
      kind: String(d.kind || "err").slice(0, 20),
      msg: scrubDiagnosticString(d.msg || ""),
    }))
    .filter((d) => d.msg);

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const appVersion = String(input.appVersion || "").trim().slice(0, 40);
  const pagePath = String(input.pagePath || "").split("?")[0].trim().slice(0, 120);
  const displayMode = input.displayMode === "standalone" ? "standalone" : "browser";
  const userAgent = String(input.userAgent || request?.headers?.get("User-Agent") || "").slice(0, 260);
  const viewport = String(input.viewport || "").trim().slice(0, 30);
  const online = input.online === false ? 0 : 1;
  const reporterRole = extra.reporterRole === "parent" ? "parent" : "user";
  const familyId = String(extra.familyId || "").slice(0, 64);

  await db
    .prepare(
      `INSERT INTO bug_reports (
        id, app, status, category, summary, steps, expected,
        app_version, page_path, display_mode, user_agent, viewport, online,
        diagnostics_json, reporter_role, family_id, ip_hash, resolution_note, created_at, updated_at
      ) VALUES (?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
    )
    .bind(
      id,
      app,
      category,
      summary,
      steps,
      expected,
      appVersion,
      pagePath,
      displayMode,
      userAgent,
      viewport,
      online,
      JSON.stringify(safeDiags).slice(0, 6000),
      reporterRole,
      familyId,
      ipHash,
      nowIso,
      nowIso
    )
    .run();

  return {
    ok: true,
    reportId: id,
    shortId: id.slice(0, 8),
    createdAt: nowIso,
  };
}

const VALID_DEVICE_SKINS = new Set([
  "dark", "light", "sepia", "linen", "rose", "midnight", "ocean", "retro", "3d", "custom",
]);
const DEVICE_SKIN_ALIASES = {
  daylight: "light",
  night: "dark",
  blush: "rose",
  girly: "rose",
};

export async function getDeviceSkin(env, token) {
  if (!env?.STUDIO_DB || !token) return null;
  try {
    const hash = await sha256Hex(`skin:${token}`);
    const row = await env.STUDIO_DB.prepare(
      "SELECT skin_id, custom_color, updated_at FROM device_skins WHERE token_hash = ?"
    )
      .bind(hash)
      .first();
    if (!row) return null;
    const norm = DEVICE_SKIN_ALIASES[row.skin_id] || row.skin_id;
    return {
      skin: VALID_DEVICE_SKINS.has(norm) ? norm : "dark",
      customColor: /^#[0-9a-f]{6}$/i.test(String(row.custom_color || ""))
        ? String(row.custom_color).toLowerCase()
        : "",
      updatedAt: String(row.updated_at || ""),
    };
  } catch {
    return null;
  }
}

export async function saveDeviceSkin(env, token, payload) {
  if (!env?.STUDIO_DB || !token) {
    return { ok: false, status: 400, error: "Device is not linked to Clean Studio." };
  }
  const rawSkin = String(payload?.skin || "").trim().toLowerCase();
  const skin = DEVICE_SKIN_ALIASES[rawSkin] || rawSkin;
  if (!VALID_DEVICE_SKINS.has(skin)) {
    return { ok: false, status: 400, error: "Invalid skin option." };
  }
  const rawColor = String(payload?.customColor || payload?.color || "").trim();
  const customColor = /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor.toLowerCase() : "";
  if (skin === "custom" && !customColor) {
    return { ok: false, status: 400, error: "Please choose a valid hex color." };
  }
  const hash = await sha256Hex(`skin:${token}`);
  const nowIso = new Date().toISOString();
  await env.STUDIO_DB.prepare(
    "CREATE TABLE IF NOT EXISTS device_skins (token_hash TEXT PRIMARY KEY, skin_id TEXT NOT NULL, custom_color TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)"
  ).run();
  await env.STUDIO_DB.prepare(
    "INSERT OR REPLACE INTO device_skins (token_hash, skin_id, custom_color, updated_at) VALUES (?, ?, ?, ?)"
  )
    .bind(hash, skin, customColor, nowIso)
    .run();
  return { ok: true, skin, customColor, updatedAt: nowIso };
}

// ============================================================================
// Clean Studio — Unified Cross-App Device Pairing Sync (studio-sync.js)
// Runs in <head> before app boot (100% CSP-safe, zero inline scripts).
// Pairing ONCE in any Clean Studio app automatically propagates the unified
// device token across Clean AI, Clean Music, Clean Browser & Clean Code
// via URL fragment (#cs_sync=...) — never sent to servers, cleared instantly.
// Cross-app Skins sync silently via D1 (/api/studio/skin) — NEVER redirects.
// ============================================================================
(function () {
  if (window.__cleanStudioSyncLoaded) return;
  window.__cleanStudioSyncLoaded = true;

  const STORAGE_KEY = "clean_studio_device_token_v1";
  const SKIN_STORAGE_KEY = "clean_studio_skin_v2";
  const APPS = {
    studio: "https://clean-studio.tvstandselect.workers.dev/",
    ai: "https://clean-ai.tvstandselect.workers.dev/",
    music: "https://clean-music.tvstandselect.workers.dev/",
    browser: "https://clean-browser.tvstandselect.workers.dev/",
    code: "https://clean-code.tvstandselect.workers.dev/",
  };
  // Child apps only — Clean Studio (clean-suite) is Parents-Only and kept blocked on kids' phones
  const CHILD_KEYS = ["ai", "music", "browser", "code"];
  const CHILD_ORIGINS = new Set(CHILD_KEYS.map((k) => new URL(APPS[k]).origin));
  const ALLOWED_ORIGINS = new Set(
    Object.values(APPS).map((u) => new URL(u).origin)
  );

  const scriptEl = document.currentScript;
  const CURRENT_APP =
    (scriptEl && scriptEl.getAttribute("data-sync-app")) ||
    detectCurrentAppKey();

  function detectCurrentAppKey() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes("clean-ai") || h.includes("clean-gemini")) return "ai";
    if (h.includes("clean-music") || h.includes("clean-player")) return "music";
    if (h.includes("clean-browser") || h.includes("cleanbrowse")) return "browser";
    if (h.includes("clean-code")) return "code";
    return "studio";
  }

  function encodePayload(obj) {
    try {
      const json = JSON.stringify(obj);
      const bytes = new TextEncoder().encode(json);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    } catch {
      return "";
    }
  }

  function decodePayload(b64) {
    try {
      const padded =
        b64.replace(/-/g, "+").replace(/_/g, "/") +
        "===".slice((b64.length + 3) % 4);
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }

  function sanitizeReturnUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    try {
      const u = new URL(rawUrl);
      if (ALLOWED_ORIGINS.has(u.origin)) {
        return u.origin + u.pathname + u.search;
      }
    } catch {}
    return "";
  }

  function isValidToken(t) {
    return typeof t === "string" && (t.startsWith("csdev_") || t.startsWith("csparent_"));
  }

  function normalizeHex(raw) {
    const s = String(raw || "").trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : "";
  }

  function getStoredDevice() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (raw && isValidToken(raw.token)) {
        return raw;
      }
    } catch {}
    return null;
  }

  function saveStoredDevice(data) {
    try {
      if (!data) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        const tok = String(data.token);
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            token: tok,
            childName: String(data.childName || ""),
            familyName: String(data.familyName || ""),
            isParent: Boolean(data.isParent || tok.startsWith("csparent_")),
          })
        );
      }
    } catch {}
  }

  function getStoredSkin() {
    try {
      const raw = JSON.parse(localStorage.getItem(SKIN_STORAGE_KEY) || "null");
      if (raw && typeof raw === "object" && raw.skin) {
        return {
          skin: String(raw.skin),
          color: normalizeHex(raw.color) || "#1e3a5f",
          updatedAt: String(raw.updatedAt || ""),
        };
      }
    } catch {}
    return null;
  }

  function saveStoredSkin(sk) {
    if (!sk || typeof sk !== "object") return;
    if (CURRENT_APP === "studio") return; // Clean Studio Hub does not use app skins
    const skin = String(sk.skin || sk.s || "").trim().toLowerCase();
    const color = normalizeHex(sk.color || sk.c) || "#1e3a5f";
    if (!skin) return;
    try {
      localStorage.setItem(
        SKIN_STORAGE_KEY,
        JSON.stringify({
          skin,
          color,
          updatedAt: String(sk.updatedAt || sk.u || new Date().toISOString()),
        })
      );
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent("clean-studio-skin-synced"));
    } catch {}
  }

  // 1. Immediately process incoming #cs_sync=... before the page even renders
  (function handleIncomingSyncHash() {
    const hash = window.location.hash || "";
    if (!hash.startsWith("#cs_sync=")) return;

    const rawEncoded = hash.slice("#cs_sync=".length);
    try {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    } catch {}

    const payload = decodePayload(rawEncoded);
    if (!payload || typeof payload !== "object") return;

    if (payload.sk && typeof payload.sk === "object") {
      saveStoredSkin(payload.sk);
    }

    const mode = payload.m === "unlink" ? "unlink" : payload.m === "skin" ? "skin" : "pair";
    if (mode === "unlink") {
      saveStoredDevice(null);
    } else if (mode === "pair") {
      if (isValidToken(payload.t)) {
        saveStoredDevice({
          token: payload.t,
          childName: payload.c || "",
          familyName: payload.f || "",
          isParent: Boolean(payload.p || payload.t.startsWith("csparent_")),
        });
      } else {
        return;
      }
    } else {
      // Passive skin carryover on normal link click — never redirect
      return;
    }

    const rawQueue = Array.isArray(payload.q) ? payload.q : [];
    const queue = rawQueue
      .filter((k) => CHILD_KEYS.includes(k) && k !== CURRENT_APP)
      .slice(0, 4);
    const returnUrl = sanitizeReturnUrl(payload.r);

    if (queue.length > 0 && navigator.onLine) {
      const nextKey = queue[0];
      const nextEncoded = encodePayload({
        t: mode === "pair" ? payload.t || "" : "",
        c: mode === "pair" ? payload.c || "" : "",
        f: mode === "pair" ? payload.f || "" : "",
        p: mode === "pair" ? Boolean(payload.p || (payload.t && payload.t.startsWith("csparent_"))) : false,
        q: queue.slice(1),
        r: returnUrl,
        m: mode,
      });
      if (nextEncoded && APPS[nextKey]) {
        window.location.replace(APPS[nextKey] + "#cs_sync=" + nextEncoded);
        return;
      }
    }

    if (returnUrl) {
      try {
        const retU = new URL(returnUrl);
        if (retU.origin !== window.location.origin) {
          window.location.replace(returnUrl);
        }
      } catch {}
    }
  })();

  // 2. Propagate a newly paired unified token (child OR parent) across all child apps
  function propagatePair(opts) {
    const info = opts || {};
    if (!isValidToken(info.token)) return false;
    const isParent = Boolean(info.isParent || info.token.startsWith("csparent_"));
    saveStoredDevice({ ...info, isParent });

    if (!navigator.onLine || !window.location.hostname.endsWith(".workers.dev")) {
      return false;
    }

    const queue = CHILD_KEYS.filter((k) => k !== CURRENT_APP);
    if (queue.length === 0) return false;

    const retUrlObj = new URL(window.location.origin + window.location.pathname);
    retUrlObj.searchParams.set("paired_all", "1");
    const returnUrl = sanitizeReturnUrl(info.returnUrl) || retUrlObj.toString();

    const encoded = encodePayload({
      t: info.token,
      c: info.childName || "",
      f: info.familyName || "",
      p: isParent,
      q: queue.slice(1),
      r: returnUrl,
      m: "pair",
    });
    if (!encoded) return false;

    window.location.replace(APPS[queue[0]] + "#cs_sync=" + encoded);
    return true;
  }

  // 3. Propagate an unlink across all child apps
  function propagateUnlink(opts) {
    saveStoredDevice(null);
    if (!navigator.onLine || !window.location.hostname.endsWith(".workers.dev")) {
      return false;
    }

    const queue = CHILD_KEYS.filter((k) => k !== CURRENT_APP);
    if (queue.length === 0) return false;

    const retUrlObj = new URL(window.location.origin + window.location.pathname);
    retUrlObj.searchParams.set("unlinked_all", "1");
    const returnUrl =
      sanitizeReturnUrl(opts && opts.returnUrl) || retUrlObj.toString();

    const encoded = encodePayload({
      t: "",
      c: "",
      f: "",
      p: false,
      q: queue.slice(1),
      r: returnUrl,
      m: "unlink",
    });
    if (!encoded) return false;

    window.location.replace(APPS[queue[0]] + "#cs_sync=" + encoded);
    return true;
  }

  // 4. Read & strip ?paired_all=1 or ?unlinked_all=1 after returning from relay
  function consumeSyncResultFlags() {
    const params = new URLSearchParams(window.location.search);
    const pairedAll = params.get("paired_all") === "1";
    const unlinkedAll = params.get("unlinked_all") === "1";
    const skinSynced = params.get("skin_synced") === "1";
    if (pairedAll || unlinkedAll || skinSynced) {
      params.delete("paired_all");
      params.delete("unlinked_all");
      params.delete("skin_synced");
      const qs = params.toString();
      try {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + (qs ? "?" + qs : "")
        );
      } catch {}
    }
    return { pairedAll, unlinkedAll, skinSynced };
  }

  // 5. Passive cross-app link carryover (ONLY when user clicks a link to a sibling child app)
  document.addEventListener(
    "click",
    (e) => {
      const link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!link) return;
      const rawHref = link.getAttribute("href") || "";
      if (!rawHref.startsWith("https://")) return;

      let targetUrl;
      try {
        targetUrl = new URL(rawHref);
      } catch {
        return;
      }
      if (!CHILD_ORIGINS.has(targetUrl.origin)) return;
      if (targetUrl.origin === window.location.origin) return;
      if (targetUrl.pathname.endsWith("/install.html")) return;
      if (targetUrl.searchParams.has("pair")) return;

      const dev = getStoredDevice();
      const skin = CURRENT_APP !== "studio" ? getStoredSkin() : null;
      if (!dev && !skin) return;

      const payload = {
        sk: skin ? { s: skin.skin, c: skin.color, u: skin.updatedAt } : undefined,
        q: [],
        r: "",
        m: dev ? "pair" : "skin",
      };
      if (dev) {
        payload.t = dev.token;
        payload.c = dev.childName || "";
        payload.f = dev.familyName || "";
        payload.p = Boolean(dev.isParent || dev.token.startsWith("csparent_"));
      }

      const encoded = encodePayload(payload);
      if (!encoded) return;

      targetUrl.hash = "cs_sync=" + encoded;
      link.setAttribute("href", targetUrl.toString());
    },
    true
  );

  window.CleanStudioSync = {
    propagatePair,
    propagateUnlink,
    consumeSyncResultFlags,
    getStoredDevice,
    saveStoredDevice,
    getStoredSkin,
    saveStoredSkin,
  };
})();

// ============================================================================
// Clean Studio — Unified Cross-App Device Pairing Sync (studio-sync.js)
// Runs in <head> before app boot (100% CSP-safe, zero inline scripts).
// Pairing ONCE in any Clean Studio app automatically propagates the unified
// device token across Clean Studio, Clean AI, Clean Music & Clean Browser
// via URL fragment (#cs_sync=...) — never sent to servers, cleared instantly.
// ============================================================================
(function () {
  if (window.__cleanStudioSyncLoaded) return;
  window.__cleanStudioSyncLoaded = true;

  const STORAGE_KEY = "clean_studio_device_token_v1";
  const APPS = {
    studio: "https://clean-studio.tvstandselect.workers.dev/",
    ai: "https://clean-ai.tvstandselect.workers.dev/",
    music: "https://clean-music.tvstandselect.workers.dev/",
    browser: "https://clean-browser.tvstandselect.workers.dev/",
  };
  // Child apps only — Clean Studio (clean-suite) is Parents-Only and kept blocked on kids' phones
  const CHILD_KEYS = ["ai", "music", "browser"];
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

  // 1. Immediately process incoming #cs_sync=... before the page even renders
  (function handleIncomingSyncHash() {
    const hash = window.location.hash || "";
    if (!hash.startsWith("#cs_sync=")) return;

    const rawEncoded = hash.slice("#cs_sync=".length);
    // Strip the fragment immediately so tokens never remain in the URL bar or history
    try {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    } catch {}

    const payload = decodePayload(rawEncoded);
    if (!payload || typeof payload !== "object") return;

    const mode = payload.m === "unlink" ? "unlink" : "pair";
    if (mode === "unlink") {
      saveStoredDevice(null);
    } else if (isValidToken(payload.t)) {
      saveStoredDevice({
        token: payload.t,
        childName: payload.c || "",
        familyName: payload.f || "",
        isParent: Boolean(payload.p || payload.t.startsWith("csparent_")),
      });
    } else {
      return;
    }

    // Continue relay strictly across remaining child apps (never bouncing through clean-suite)
    const rawQueue = Array.isArray(payload.q) ? payload.q : [];
    const queue = rawQueue
      .filter((k) => CHILD_KEYS.includes(k) && k !== CURRENT_APP)
      .slice(0, 3);
    const returnUrl = sanitizeReturnUrl(payload.r);

    if (queue.length > 0 && navigator.onLine) {
      const nextKey = queue[0];
      const nextEncoded = encodePayload({
        t: mode === "unlink" ? "" : payload.t,
        c: payload.c || "",
        f: payload.f || "",
        p: Boolean(payload.p || (payload.t && payload.t.startsWith("csparent_"))),
        q: queue.slice(1),
        r: returnUrl,
        m: mode,
      });
      if (nextEncoded && APPS[nextKey]) {
        window.location.replace(APPS[nextKey] + "#cs_sync=" + nextEncoded);
        return;
      }
    }

    // All sibling apps synced — return cleanly to the starting app
    if (returnUrl) {
      try {
        const retU = new URL(returnUrl);
        if (retU.origin !== window.location.origin) {
          window.location.replace(returnUrl);
        }
      } catch {}
    }
  })();

  // 2. Propagate a newly paired unified token (child OR parent) across all 3 child apps
  function propagatePair(opts) {
    const info = opts || {};
    if (!isValidToken(info.token)) {
      return false;
    }
    const isParent = Boolean(info.isParent || info.token.startsWith("csparent_"));
    saveStoredDevice({ ...info, isParent });

    // Only perform cross-origin relay on deployed workers.dev origins while online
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

  // 3. Propagate an unlink across all 3 child apps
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
    if (pairedAll || unlinkedAll) {
      params.delete("paired_all");
      params.delete("unlinked_all");
      const qs = params.toString();
      try {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + (qs ? "?" + qs : "")
        );
      } catch {}
    }
    return { pairedAll, unlinkedAll };
  }

  // 5. Self-healing cross-app link carryover:
  // When navigating between Clean Studio apps via links, attach #cs_sync so even if
  // one app's storage was cleared (or opened fresh on iOS), it auto-pairs silently.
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
      if (!dev) return;

      const encoded = encodePayload({
        t: dev.token,
        c: dev.childName || "",
        f: dev.familyName || "",
        p: Boolean(dev.isParent || dev.token.startsWith("csparent_")),
        q: [],
        r: "",
        m: "pair",
      });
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
  };
})();

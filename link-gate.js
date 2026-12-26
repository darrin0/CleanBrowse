// ============================================================================
// Clean Studio — Mandatory Link Gate & Parent Sign-In Controller (link-gate.js)
// Ensures Clean AI, Clean Music, and Clean Browser can ONLY be used when:
//   1. Linked to a child profile via a 6-digit Clean Studio pairing code, OR
//   2. Signed in as a parent with a Clean Studio Parent Portal email & password
//      (unlocks Adult Clean mode across all 3 apps).
// 100% CSP-safe, zero innerHTML, zero SVG/images.
// ============================================================================
(function () {
  if (window.__cleanStudioLinkGateLoaded) return;
  window.__cleanStudioLinkGateLoaded = true;

  const scriptEl = document.currentScript;
  const APP_KEY = (scriptEl && scriptEl.getAttribute("data-gate-app")) || "ai";
  const APP_NAMES = {
    ai: "Clean AI",
    music: "Clean Music",
    browser: "Clean Browser",
  };
  const APP_NAME = APP_NAMES[APP_KEY] || "Clean Studio";

  const API_BASE =
    window.location.hostname.endsWith("workers.dev") ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
      ? ""
      : APP_KEY === "music"
        ? "https://clean-music.tvstandselect.workers.dev"
        : APP_KEY === "browser"
          ? "https://clean-browser.tvstandselect.workers.dev"
          : "https://clean-ai.tvstandselect.workers.dev";

  let backdropEl = null;
  let errorEl = null;
  let noticeEl = null;
  let childTabBtn = null;
  let parentTabBtn = null;
  let childFormEl = null;
  let parentFormEl = null;
  let codeInputEl = null;
  let labelInputEl = null;
  let childSubmitBtn = null;
  let emailInputEl = null;
  let passInputEl = null;
  let parentSubmitBtn = null;
  let locked = false;

  function getStoredDevice() {
    if (window.CleanStudioSync && typeof window.CleanStudioSync.getStoredDevice === "function") {
      return window.CleanStudioSync.getStoredDevice();
    }
    try {
      const raw = JSON.parse(localStorage.getItem("clean_studio_device_token_v1") || "null");
      if (raw && typeof raw.token === "string" && (raw.token.startsWith("csdev_") || raw.token.startsWith("csparent_"))) {
        return raw;
      }
    } catch {}
    return null;
  }

  function defaultDeviceLabel() {
    const ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) return "Android Device";
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/iPad/i.test(ua)) return "iPad";
    if (/CrOS/i.test(ua)) return "Chromebook";
    return "Child Device";
  }

  function setError(msg) {
    if (!errorEl) return;
    if (!msg) {
      errorEl.textContent = "";
      errorEl.classList.add("cs-gate-hidden");
    } else {
      errorEl.textContent = msg;
      errorEl.classList.remove("cs-gate-hidden");
    }
  }

  function setNotice(msg) {
    if (!noticeEl) return;
    if (!msg) {
      noticeEl.textContent = "";
      noticeEl.classList.add("cs-gate-hidden");
    } else {
      noticeEl.textContent = msg;
      noticeEl.classList.remove("cs-gate-hidden");
    }
  }

  function setActiveMode(mode) {
    setError("");
    const isParent = mode === "parent";
    if (childTabBtn) childTabBtn.classList.toggle("is-active", !isParent);
    if (parentTabBtn) parentTabBtn.classList.toggle("is-active", isParent);
    if (childFormEl) childFormEl.classList.toggle("cs-gate-hidden", isParent);
    if (parentFormEl) parentFormEl.classList.toggle("cs-gate-hidden", !isParent);
  }

  function buildGateModal() {
    if (backdropEl) return;

    backdropEl = document.createElement("div");
    backdropEl.id = "cs-link-gate";
    backdropEl.className = "cs-gate-backdrop cs-gate-hidden";
    backdropEl.setAttribute("data-gate-theme", APP_KEY);
    backdropEl.setAttribute("role", "dialog");
    backdropEl.setAttribute("aria-modal", "true");
    backdropEl.setAttribute("aria-labelledby", "csGateTitle");

    const card = document.createElement("div");
    card.className = "cs-gate-card";

    const badge = document.createElement("div");
    badge.className = "cs-gate-badge";
    badge.textContent = APP_NAME + " · Setup Required";

    const title = document.createElement("h2");
    title.id = "csGateTitle";
    title.className = "cs-gate-title";
    title.textContent = "Unlock " + APP_NAME;

    const sub = document.createElement("p");
    sub.className = "cs-gate-sub";
    sub.textContent =
      "You're opening " + APP_NAME + ". Link this device once to unlock Clean AI, Clean Music, and Clean Browser together.";

    const tabs = document.createElement("div");
    tabs.className = "cs-gate-tabs";

    childTabBtn = document.createElement("button");
    childTabBtn.type = "button";
    childTabBtn.className = "cs-gate-tab is-active";
    childTabBtn.textContent = "Child Code";
    childTabBtn.addEventListener("click", () => setActiveMode("child"));

    parentTabBtn = document.createElement("button");
    parentTabBtn.type = "button";
    parentTabBtn.className = "cs-gate-tab";
    parentTabBtn.textContent = "Parent Sign-In";
    parentTabBtn.addEventListener("click", () => setActiveMode("parent"));

    tabs.append(childTabBtn, parentTabBtn);

    noticeEl = document.createElement("div");
    noticeEl.className = "cs-gate-notice cs-gate-hidden";
    noticeEl.setAttribute("role", "status");

    errorEl = document.createElement("div");
    errorEl.className = "cs-gate-error cs-gate-hidden";
    errorEl.setAttribute("role", "alert");

    // --- Tab 1: Child 6-Digit Pairing Code ---
    childFormEl = document.createElement("form");
    childFormEl.className = "cs-gate-form";
    childFormEl.setAttribute("autocomplete", "off");

    const codeLabel = document.createElement("label");
    codeLabel.className = "cs-gate-label";
    codeLabel.textContent = "6-Digit Pairing Code";
    codeInputEl = document.createElement("input");
    codeInputEl.type = "text";
    codeInputEl.className = "cs-gate-input cs-gate-code-input";
    codeInputEl.inputMode = "numeric";
    codeInputEl.maxLength = 6;
    codeInputEl.required = true;
    codeInputEl.placeholder = "123456";
    codeLabel.appendChild(codeInputEl);

    const devLabel = document.createElement("label");
    devLabel.className = "cs-gate-label";
    devLabel.textContent = "Device Name (Optional)";
    labelInputEl = document.createElement("input");
    labelInputEl.type = "text";
    labelInputEl.className = "cs-gate-input";
    labelInputEl.maxLength = 50;
    labelInputEl.placeholder = "e.g., Parker's Phone";
    devLabel.appendChild(labelInputEl);

    childSubmitBtn = document.createElement("button");
    childSubmitBtn.type = "submit";
    childSubmitBtn.className = "cs-gate-submit";
    childSubmitBtn.textContent = "Link Child Device (All 3 Apps)";

    const childHint = document.createElement("p");
    childHint.className = "cs-gate-hint";
    childHint.textContent =
      "Parents: Open Clean Studio on your own phone → Parent Portal → Kids → Pair Child Device to get a 6-digit code.";

    childFormEl.append(codeLabel, devLabel, childSubmitBtn, childHint);
    childFormEl.addEventListener("submit", handleChildPairSubmit);

    // --- Tab 2: Parent Sign-In (Adult Clean Mode) ---
    parentFormEl = document.createElement("form");
    parentFormEl.className = "cs-gate-form cs-gate-hidden";

    const emailLabel = document.createElement("label");
    emailLabel.className = "cs-gate-label";
    emailLabel.textContent = "Clean Studio Parent Email";
    emailInputEl = document.createElement("input");
    emailInputEl.type = "email";
    emailInputEl.className = "cs-gate-input";
    emailInputEl.required = true;
    emailInputEl.autocomplete = "email";
    emailInputEl.placeholder = "parent@example.com";
    emailLabel.appendChild(emailInputEl);

    const passLabel = document.createElement("label");
    passLabel.className = "cs-gate-label";
    passLabel.textContent = "Password";
    passInputEl = document.createElement("input");
    passInputEl.type = "password";
    passInputEl.className = "cs-gate-input";
    passInputEl.required = true;
    passInputEl.autocomplete = "current-password";
    passInputEl.placeholder = "Enter parent password";
    passLabel.appendChild(passInputEl);

    parentSubmitBtn = document.createElement("button");
    parentSubmitBtn.type = "submit";
    parentSubmitBtn.className = "cs-gate-submit";
    parentSubmitBtn.textContent = "Sign In & Unlock " + APP_NAME;

    const parentHint = document.createElement("p");
    parentHint.className = "cs-gate-hint";
    parentHint.textContent =
      "Unlocks Adult Clean mode across Clean AI, Clean Music & Clean Browser on your own phone. To manage children, rules, or alerts, open Clean Studio instead.";

    parentFormEl.append(emailLabel, passLabel, parentSubmitBtn, parentHint);
    parentFormEl.addEventListener("submit", handleParentLoginSubmit);

    // Footer help button
    const footer = document.createElement("div");
    footer.className = "cs-gate-footer";

    const footText = document.createElement("span");
    footText.className = "cs-gate-hint";
    footText.textContent = "Blocked by Family Link?";

    const sitesBtn = document.createElement("button");
    sitesBtn.type = "button";
    sitesBtn.className = "cs-gate-link-btn";
    sitesBtn.textContent = "Sites to Approve";
    sitesBtn.setAttribute("data-open-allowlist", "1");
    if (APP_KEY === "music") sitesBtn.setAttribute("data-allowlist-spotify", "1");

    footer.append(footText, sitesBtn);

    card.append(badge, title, sub, tabs, noticeEl, errorEl, childFormEl, parentFormEl, footer);
    backdropEl.appendChild(card);
    document.body.appendChild(backdropEl);
  }

  async function handleChildPairSubmit(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    const code = (codeInputEl && codeInputEl.value || "").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) {
      setError("Please enter a 6-digit pairing code.");
      return;
    }
    if (childSubmitBtn) {
      childSubmitBtn.disabled = true;
      childSubmitBtn.textContent = "Linking all 3 apps...";
    }
    try {
      const res = await fetch(API_BASE + "/api/studio/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          deviceLabel: (labelInputEl && labelInputEl.value.trim()) || defaultDeviceLabel(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.paired || !data.deviceToken) {
        throw new Error(data.error || "Could not pair device.");
      }
      const payload = {
        token: data.deviceToken,
        childName: data.childName || "",
        familyName: data.familyName || "",
        isParent: false,
      };
      if (window.CleanStudioSync && window.CleanStudioSync.propagatePair(payload)) {
        return;
      }
      if (window.CleanStudioSync) window.CleanStudioSync.saveStoredDevice(payload);
      window.location.reload();
    } catch (err) {
      setError(err && err.message ? err.message : "Could not pair device.");
    } finally {
      if (childSubmitBtn) {
        childSubmitBtn.disabled = false;
        childSubmitBtn.textContent = "Link Child Device (All 3 Apps)";
      }
    }
  }

  async function handleParentLoginSubmit(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (parentSubmitBtn) {
      parentSubmitBtn.disabled = true;
      parentSubmitBtn.textContent = "Signing in...";
    }
    try {
      const res = await fetch(API_BASE + "/api/studio/parent-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: (emailInputEl && emailInputEl.value.trim()) || "",
          password: (passInputEl && passInputEl.value) || "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.deviceToken) {
        throw new Error(data.error || "Incorrect parent email or password.");
      }
      const payload = {
        token: data.deviceToken,
        childName: data.childName || (data.displayName ? data.displayName + " (Parent)" : "Parent"),
        familyName: data.familyName || "Clean Studio",
        isParent: true,
      };
      if (window.CleanStudioSync && window.CleanStudioSync.propagatePair(payload)) {
        return;
      }
      if (window.CleanStudioSync) window.CleanStudioSync.saveStoredDevice(payload);
      window.location.reload();
    } catch (err) {
      setError(err && err.message ? err.message : "Could not sign in.");
    } finally {
      if (parentSubmitBtn) {
        parentSubmitBtn.disabled = false;
        parentSubmitBtn.textContent = "Sign In & Unlock " + APP_NAME;
      }
    }
  }

  function lock(reasonMsg) {
    buildGateModal();
    locked = true;
    setNotice("");
    if (reasonMsg) setError(reasonMsg);
    else setError("");
    backdropEl.classList.remove("cs-gate-hidden");
    document.body.classList.add("cs-gate-locked");
  }

  function setBusy(msg) {
    buildGateModal();
    locked = true;
    setError("");
    setNotice(msg || "Pairing Clean AI, Clean Music & Clean Browser...");
    backdropEl.classList.remove("cs-gate-hidden");
    document.body.classList.add("cs-gate-locked");
  }

  function unlock() {
    locked = false;
    if (backdropEl) backdropEl.classList.add("cs-gate-hidden");
    document.body.classList.remove("cs-gate-locked");
  }

  function initGate() {
    const dev = getStoredDevice();
    const pairParam = new URLSearchParams(window.location.search).get("pair");
    if (pairParam && /^\d{6}$/.test(pairParam)) {
      setBusy("Pairing Clean AI, Clean Music & Clean Browser...");
      return;
    }
    if (!dev || !dev.token) {
      lock("");
    } else {
      unlock();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initGate);
  } else {
    initGate();
  }

  window.CleanStudioLinkGate = {
    lock,
    unlock,
    setBusy,
    isLocked: () => locked,
    getStoredDevice,
  };
})();

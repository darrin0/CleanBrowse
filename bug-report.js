// ============================================================================
// Clean Studio — Shared In-App Bug Report & Feature Request Modal
// Strict DOM-only construction (zero innerHTML, zero PII, strict CSP compliant)
// ============================================================================
(function () {
  if (window.__cleanStudioBugReporterLoaded) return;
  window.__cleanStudioBugReporterLoaded = true;

  const currentScript = document.currentScript;
  const APP_ID = (currentScript && currentScript.getAttribute("data-bug-app")) || "studio";
  const APP_VERSION = (currentScript && currentScript.getAttribute("data-bug-version")) || "";
  const APP_LABELS = {
    studio: "Clean Studio",
    ai: "Clean AI",
    music: "Clean Music",
    browser: "Clean Browser",
    tv: "Clean TV",
  };
  const APP_LABEL = APP_LABELS[APP_ID] || "Clean Studio";

  const MAX_DIAGS = 20;
  const diagnostics = [];

  function scrubText(val) {
    return String(val || "")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
      .replace(/csdev_[A-Za-z0-9_-]+/g, "[token]")
      .replace(/\?[^\s)]+/g, "")
      .trim()
      .slice(0, 220);
  }

  function pushDiag(kind, msg) {
    const clean = scrubText(msg);
    if (!clean) return;
    diagnostics.push({
      t: new Date().toISOString().slice(11, 19),
      kind: String(kind || "err").slice(0, 16),
      msg: clean,
    });
    if (diagnostics.length > MAX_DIAGS) {
      diagnostics.shift();
    }
  }

  // 1. Capture JS runtime errors & unhandled rejections (technical only)
  window.addEventListener("error", (ev) => {
    const loc = ev.filename ? ` (${String(ev.filename).split("/").pop()}:${ev.lineno || 0})` : "";
    pushDiag("js_error", `${ev.message || "Script error"}${loc}`);
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const reason = ev.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || "Promise rejected");
    pushDiag("promise", msg);
  });

  // 2. Capture console.error strings without altering console output
  const origConsoleError = console.error;
  if (typeof origConsoleError === "function") {
    console.error = function (...args) {
      try {
        const joined = args
          .map((a) => (a instanceof Error ? a.message : typeof a === "string" ? a : ""))
          .filter(Boolean)
          .join(" ");
        if (joined) pushDiag("console", joined);
      } catch {}
      return origConsoleError.apply(console, args);
    };
  }

  // 3. Wrap fetch to log ONLY failed same-origin /api/* status codes (never bodies or query strings)
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (input, init) {
      const urlStr = typeof input === "string" ? input : (input && input.url) || "";
      const method = (init && init.method) || (typeof input === "object" && input && input.method) || "GET";
      let apiPath = "";
      try {
        const parsed = new URL(urlStr, window.location.origin);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith("/api/") && parsed.pathname !== "/api/bug-report") {
          apiPath = parsed.pathname;
        }
      } catch {}
      try {
        const res = await origFetch.apply(window, arguments);
        if (apiPath && !res.ok && res.status !== 401) {
          pushDiag("api_http", `${String(method).toUpperCase()} ${apiPath} -> HTTP ${res.status}`);
        }
        return res;
      } catch (err) {
        if (apiPath) {
          pushDiag("api_net", `${String(method).toUpperCase()} ${apiPath} -> ${err && err.message ? err.message : "Network error"}`);
        }
        throw err;
      }
    };
  }

  // 4. Build Combined Bug Report & Feature Request Modal (strictly DOM APIs, zero innerHTML)
  let currentMode = "bug"; // "bug" | "feature"
  let backdropEl = null;
  let subEl = null;
  let modeBugBtn = null;
  let modeFeatureBtn = null;
  let catWrapEl = null;
  let catEl = null;
  let summaryLabelText = null;
  let summaryEl = null;
  let stepsLabelText = null;
  let stepsEl = null;
  let diagWrapEl = null;
  let diagCheckEl = null;
  let diagCountSpan = null;
  let msgEl = null;
  let submitBtnEl = null;

  function setMsg(text, isErr) {
    if (!msgEl) return;
    if (!text) {
      msgEl.className = "cs-bug-msg cs-bug-hidden";
      msgEl.textContent = "";
      return;
    }
    msgEl.className = `cs-bug-msg ${isErr ? "cs-bug-err" : "cs-bug-ok"}`;
    msgEl.textContent = text;
  }

  function closeModal() {
    if (backdropEl) backdropEl.classList.add("cs-bug-hidden");
  }

  function applyMode(mode) {
    currentMode = mode === "feature" ? "feature" : "bug";
    const isFeature = currentMode === "feature";

    if (modeBugBtn) modeBugBtn.classList.toggle("cs-bug-mode-active", !isFeature);
    if (modeFeatureBtn) modeFeatureBtn.classList.toggle("cs-bug-mode-active", isFeature);
    if (subEl) {
      subEl.textContent = isFeature
        ? `Share an idea or improvement you'd love to see in ${APP_LABEL}.`
        : "Send a quick report so we can diagnose and fix it.";
    }
    if (catWrapEl) catWrapEl.classList.toggle("cs-bug-hidden", isFeature);
    if (summaryLabelText) {
      summaryLabelText.textContent = isFeature
        ? "What feature would you like? (Required)"
        : "What happened? (Required)";
    }
    if (summaryEl) {
      summaryEl.placeholder = isFeature
        ? "e.g., Add dark mode, weekly summary, or a bedtime timer per app"
        : "e.g., Tapping Play didn't start the song";
    }
    if (stepsLabelText) {
      stepsLabelText.textContent = isFeature
        ? "How would this help your family? (Optional)"
        : "Details or steps to reproduce (Optional)";
    }
    if (stepsEl) {
      stepsEl.placeholder = isFeature
        ? "Describe how you'd like it to work..."
        : "What were you doing right before it happened?";
    }
    if (diagWrapEl) diagWrapEl.classList.toggle("cs-bug-hidden", isFeature);
    if (diagCheckEl) diagCheckEl.checked = !isFeature;
    if (submitBtnEl && !submitBtnEl.disabled) {
      submitBtnEl.textContent = isFeature ? "Send Feature Request" : "Send Bug Report";
    }
    setMsg("", false);
  }

  function ensureModal() {
    if (backdropEl) return;

    backdropEl = document.createElement("div");
    backdropEl.className = "cs-bug-backdrop cs-bug-hidden";
    backdropEl.setAttribute("role", "dialog");
    backdropEl.setAttribute("aria-modal", "true");
    backdropEl.setAttribute("aria-label", `Send Feedback for ${APP_LABEL}`);

    const card = document.createElement("div");
    card.className = "cs-bug-card";

    const head = document.createElement("div");
    head.className = "cs-bug-head";

    const titleWrap = document.createElement("div");
    const h2 = document.createElement("h2");
    h2.className = "cs-bug-title";
    h2.textContent = `Feedback — ${APP_LABEL}`;
    subEl = document.createElement("div");
    subEl.className = "cs-bug-sub";
    titleWrap.append(h2, subEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cs-bug-close";
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", closeModal);

    head.append(titleWrap, closeBtn);

    // Mode Switcher: Report a Bug | Request a Feature
    const modeBar = document.createElement("div");
    modeBar.className = "cs-bug-mode-bar";

    modeBugBtn = document.createElement("button");
    modeBugBtn.type = "button";
    modeBugBtn.className = "cs-bug-mode-btn cs-bug-mode-active";
    modeBugBtn.textContent = "Report a Bug";
    modeBugBtn.addEventListener("click", () => applyMode("bug"));

    modeFeatureBtn = document.createElement("button");
    modeFeatureBtn.type = "button";
    modeFeatureBtn.className = "cs-bug-mode-btn";
    modeFeatureBtn.textContent = "Request a Feature";
    modeFeatureBtn.addEventListener("click", () => applyMode("feature"));

    modeBar.append(modeBugBtn, modeFeatureBtn);

    const form = document.createElement("form");
    form.className = "cs-bug-form";

    // Category (shown in Bug mode)
    catWrapEl = document.createElement("label");
    catWrapEl.className = "cs-bug-label";
    catWrapEl.textContent = "Issue Type";
    catEl = document.createElement("select");
    catEl.className = "cs-bug-select";
    [
      ["bug", "Something broke / Bug"],
      ["install", "App Install / Home Screen"],
      ["filter", "Content Filter / Safety Rule"],
      ["ui", "Layout / Button / Display"],
      ["other", "Other Issue"],
    ].forEach(([val, text]) => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = text;
      catEl.appendChild(opt);
    });
    catWrapEl.appendChild(catEl);

    // Summary
    const sumLbl = document.createElement("label");
    sumLbl.className = "cs-bug-label";
    summaryLabelText = document.createElement("span");
    summaryEl = document.createElement("input");
    summaryEl.type = "text";
    summaryEl.className = "cs-bug-input";
    summaryEl.required = true;
    summaryEl.minLength = 5;
    summaryEl.maxLength = 240;
    sumLbl.append(summaryLabelText, summaryEl);

    // Details / Steps
    const stepsLbl = document.createElement("label");
    stepsLbl.className = "cs-bug-label";
    stepsLabelText = document.createElement("span");
    stepsEl = document.createElement("textarea");
    stepsEl.className = "cs-bug-textarea";
    stepsEl.maxLength = 1500;
    stepsLbl.append(stepsLabelText, stepsEl);

    // Diagnostics checkbox (shown in Bug mode)
    diagWrapEl = document.createElement("label");
    diagWrapEl.className = "cs-bug-check-row";
    diagCheckEl = document.createElement("input");
    diagCheckEl.type = "checkbox";
    diagCheckEl.checked = true;
    diagCountSpan = document.createElement("span");
    diagCountSpan.textContent = "Include technical diagnostics (app version, browser info, and recent error codes — never chat or browsing history).";
    diagWrapEl.append(diagCheckEl, diagCountSpan);

    msgEl = document.createElement("div");
    msgEl.className = "cs-bug-msg cs-bug-hidden";
    msgEl.setAttribute("role", "status");

    const actions = document.createElement("div");
    actions.className = "cs-bug-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "cs-bug-btn";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", closeModal);

    submitBtnEl = document.createElement("button");
    submitBtnEl.type = "submit";
    submitBtnEl.className = "cs-bug-btn cs-bug-btn-primary";
    submitBtnEl.textContent = "Send Bug Report";

    actions.append(cancelBtn, submitBtnEl);
    form.append(catWrapEl, sumLbl, stepsLbl, diagWrapEl, msgEl, actions);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      setMsg("", false);
      const summary = summaryEl.value.trim();
      if (summary.length < 5) {
        setMsg("Please enter a short summary (at least 5 characters).", true);
        return;
      }
      const isFeature = currentMode === "feature";
      submitBtnEl.disabled = true;
      submitBtnEl.textContent = "Sending...";

      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true;

      const payload = {
        app: APP_ID,
        appVersion: APP_VERSION,
        category: isFeature ? "feature" : catEl.value,
        summary,
        steps: stepsEl.value.trim(),
        pagePath: window.location.pathname || "/",
        displayMode: isStandalone ? "standalone" : "browser",
        userAgent: navigator.userAgent || "",
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        online: navigator.onLine !== false,
        diagnostics: !isFeature && diagCheckEl.checked ? diagnostics.slice(-MAX_DIAGS) : [],
      };

      try {
        const res = await origFetch("/api/bug-report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `Could not submit feedback (HTTP ${res.status}).`);
        }
        summaryEl.value = "";
        stepsEl.value = "";
        setMsg(
          isFeature
            ? `Thank you! Feature request #${data.shortId || "ok"} saved for Clean Studio.`
            : `Saved! Bug report #${data.shortId || "ok"} sent to Clean Studio.`,
          false
        );
      } catch (err) {
        setMsg(err.message || "Could not send feedback right now.", true);
      } finally {
        submitBtnEl.disabled = false;
        submitBtnEl.textContent = isFeature ? "Send Feature Request" : "Send Bug Report";
      }
    });

    card.append(head, modeBar, form);
    backdropEl.appendChild(card);
    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdropEl && !backdropEl.classList.contains("cs-bug-hidden")) {
        closeModal();
      }
    });

    document.body.appendChild(backdropEl);
  }

  function openFeedbackModal(initialMode = "bug") {
    ensureModal();
    applyMode(initialMode);
    if (diagCountSpan) {
      const n = diagnostics.length;
      diagCountSpan.textContent = `Include technical diagnostics (app version, browser info, ${n} captured error event${n === 1 ? "" : "s"} — never chat or browsing history).`;
    }
    backdropEl.classList.remove("cs-bug-hidden");
    if (summaryEl) summaryEl.focus();
  }

  window.openCleanStudioBugReport = openFeedbackModal;

  document.addEventListener("click", (ev) => {
    const trigger = ev.target && ev.target.closest ? ev.target.closest("#reportBugBtn, [data-open-bug-report]") : null;
    if (!trigger) return;
    ev.preventDefault();
    const mode = trigger.getAttribute("data-feedback-mode") || "bug";
    openFeedbackModal(mode);
  });
})();

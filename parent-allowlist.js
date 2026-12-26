// ============================================================================
// Clean Studio — Shared Parent Site Approval List & Automatic Block-Help Popup
// Renders cleanly both inline (in Clean Studio Parent Setup) and as a pop-up
// whenever any app detects a blocked domain (Family Link / DNS / filter).
// Zero innerHTML, zero SVG/images, 100% CSP-safe.
// ============================================================================
(function () {
  if (window.__cleanStudioAllowlistLoaded) return;
  window.__cleanStudioAllowlistLoaded = true;

  const scriptEl = document.currentScript;
  const CURRENT_APP = (scriptEl && scriptEl.getAttribute("data-allowlist-app")) || "studio";

  const APP_LABELS = {
    studio: "Clean Studio",
    ai: "Clean AI",
    music: "Clean Music",
    browser: "Clean Browser",
    code: "Clean Code",
  };

  // Basic, plain-English site groups (exact domains for Google Family Link & DNS filters)
  const SITE_GROUPS = [
    {
      id: "apps",
      title: "1. Clean Studio Kid Apps (Required on Kids' Phones)",
      note: "Approve these 4 apps on your child's phone. Keep Clean Studio itself on parents' phones only!",
      includeInFullCopy: true,
      sites: [
        { domain: "clean-ai.tvstandselect.workers.dev", label: "Clean AI" },
        { domain: "clean-music.tvstandselect.workers.dev", label: "Clean Music" },
        { domain: "clean-browser.tvstandselect.workers.dev", label: "Clean Browser" },
        { domain: "clean-code.tvstandselect.workers.dev", label: "Clean Code" },
      ],
    },
    {
      id: "music",
      title: "2. Clean Music — Spotify, Lyrics & Karaoke (Required for Music)",
      note: "Needed for Spotify sign-in, audio playback, synced karaoke lyrics, and swear-word muting.",
      includeInFullCopy: true,
      sites: [
        { domain: "accounts.spotify.com", label: "Spotify sign-in" },
        { domain: "api.spotify.com", label: "Playlists, songs & search" },
        { domain: "sdk.scdn.co", label: "Music audio player" },
        { domain: "scdn.co", label: "Spotify audio files" },
        { domain: "spotify.com", label: "Spotify audio service" },
        { domain: "lrclib.net", label: "Synced lyrics, karaoke & swear muting" },
        { domain: "itunes.apple.com", label: "Song genres & podcast search" },
      ],
    },
    {
      id: "captcha",
      title: "3. Sign-In Security & CAPTCHA Checks (Required for Login)",
      note: "Used by Spotify's 'I'm not a robot' check during sign-in.",
      includeInFullCopy: true,
      sites: [
        { domain: "challenge.spotify.com", label: "Spotify security check" },
        { domain: "recaptcha.net", label: "CAPTCHA verification" },
        { domain: "gstatic.com", label: "CAPTCHA scripts & checkmarks" },
        { domain: "hcaptcha.com", label: "CAPTCHA verification" },
        { domain: "challenges.cloudflare.com", label: "Security check" },
      ],
    },
    {
      id: "optional",
      title: "4. Optional (Only If You Use These Features)",
      note: "Skip these if your child does not use RSS podcasts or direct Wikipedia links.",
      includeInFullCopy: false,
      sites: [
        { domain: "clean-play-rss.tvstandselect.workers.dev", label: "Clean Music RSS Podcasts" },
        { domain: "en.wikipedia.org", label: "Faster Wikipedia in Clean Browser" },
      ],
    },
    {
      id: "blocked",
      title: "5. Keep Blocked on Kids' Phones (Parents Only / Lockdown)",
      note: "Do NOT approve Clean Studio on kids' phones (stops them from opening Parent Portal or making a fake parent account), and keep regular Spotify blocked.",
      includeInFullCopy: false,
      isBlockedList: true,
      sites: [
        { domain: "clean-studio.tvstandselect.workers.dev", label: "Parents' phones ONLY — Parent Portal" },
        { domain: "open.spotify.com", label: "Regular Spotify web player" },
        { domain: "www.spotify.com", label: "Regular Spotify website" },
      ],
    },
  ];

  const KNOWN_REQUIRED_HOSTS = new Set(
    SITE_GROUPS.filter((g) => !g.isBlockedList)
      .flatMap((g) => g.sites.map((s) => s.domain.toLowerCase()))
  );

  function getFullPermanentDomains() {
    const list = [];
    for (const g of SITE_GROUPS) {
      if (!g.includeInFullCopy) continue;
      for (const s of g.sites) list.push(s.domain);
    }
    return list;
  }

  async function copyTextWithFeedback(text, btn, copiedLabel) {
    const orig = btn.dataset.origLabel || btn.textContent;
    btn.dataset.origLabel = orig;
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {}
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.className = "cs-allow-copy-ta";
        ta.setAttribute("readonly", "readonly");
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {}
    }
    btn.textContent = ok ? (copiedLabel || "✓ Copied") : "Copy failed";
    if (ok) btn.classList.add("is-copied");
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.textContent = orig;
      btn.classList.remove("is-copied");
    }, 1800);
  }

  function createSiteRow(site, highlightDomain) {
    const row = document.createElement("div");
    const isMatch =
      Boolean(highlightDomain) &&
      (site.domain.toLowerCase() === highlightDomain.toLowerCase() ||
        highlightDomain.toLowerCase().endsWith("." + site.domain.toLowerCase()));
    row.className = "cs-allow-row" + (isMatch ? " is-highlighted" : "");

    const main = document.createElement("div");
    main.className = "cs-allow-row-main";

    const dom = document.createElement("div");
    dom.className = "cs-allow-domain";
    dom.textContent = site.domain;

    const lbl = document.createElement("div");
    lbl.className = "cs-allow-label";
    lbl.textContent = site.label;

    main.append(dom, lbl);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cs-allow-copy-btn";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy " + site.domain);
    btn.addEventListener("click", () => copyTextWithFeedback(site.domain, btn, "✓ Copied"));

    row.append(main, btn);
    return row;
  }

  function buildTemporaryGoogleBox() {
    const box = document.createElement("div");
    box.className = "cs-allow-temp-box";

    const title = document.createElement("div");
    title.className = "cs-allow-temp-title";
    title.textContent = "⚠ Temporary Only — Spotify Sign-In (google.com)";

    const desc = document.createElement("p");
    desc.className = "cs-allow-temp-desc";
    desc.textContent =
      "Spotify requires google.com to finish signing in. Only unblock it during login — do not leave it approved!";

    const steps = document.createElement("ol");
    steps.className = "cs-allow-temp-steps";
    const stepTexts = [
      "Temporarily approve google.com right before signing into Spotify in Clean Music.",
      "Finish signing into Spotify.",
      "Immediately remove or block google.com afterward so kids cannot use regular Google Search.",
    ];
    for (const st of stepTexts) {
      const li = document.createElement("li");
      li.textContent = st;
      steps.appendChild(li);
    }

    const row = createSiteRow(
      { domain: "google.com", label: "UNBLOCK ONLY during Spotify login — block right afterward" },
      ""
    );

    box.append(title, desc, steps, row);
    return box;
  }

  function buildAllowlistContent(options) {
    const opts = options || {};
    const highlightDomain = String(opts.blockedDomain || "").trim().toLowerCase();
    const wrap = document.createElement("div");
    wrap.className = "cs-allow-wrap";

    // Top bar with Copy Full List button
    const topBar = document.createElement("div");
    topBar.className = "cs-allow-top-bar";

    const topInfo = document.createElement("div");
    topInfo.className = "cs-allow-top-info";

    const topTitle = document.createElement("div");
    topTitle.className = "cs-allow-top-title";
    topTitle.textContent = "Sites to Approve in Family Link / Parental Controls";

    const topHint = document.createElement("div");
    topHint.className = "cs-allow-top-hint";
    topHint.textContent =
      "In Google Family Link (Controls → Chrome → Only allow approved sites → Approved), add each site without https://. Full list excludes temporary google.com.";

    topInfo.append(topTitle, topHint);

    const fullDomains = getFullPermanentDomains();
    const copyAllBtn = document.createElement("button");
    copyAllBtn.type = "button";
    copyAllBtn.className = "cs-allow-copy-all-btn";
    copyAllBtn.textContent = "Copy Full List (" + fullDomains.length + ")";
    copyAllBtn.addEventListener("click", () =>
      copyTextWithFeedback(fullDomains.join("\n"), copyAllBtn, "✓ Full List Copied")
    );

    topBar.append(topInfo, copyAllBtn);
    wrap.appendChild(topBar);

    // Put Temporary google.com warning right near the top when relevant (or right after CAPTCHA)
    if (opts.showSpotifyLoginTip) {
      wrap.appendChild(buildTemporaryGoogleBox());
    }

    for (const group of SITE_GROUPS) {
      const sec = document.createElement("div");
      sec.className = "cs-allow-section" + (group.isBlockedList ? " cs-allow-section-block" : "");

      const h = document.createElement("div");
      h.className = "cs-allow-section-title";
      h.textContent = group.title;

      const note = document.createElement("div");
      note.className = "cs-allow-section-note";
      note.textContent = group.note;

      const list = document.createElement("div");
      list.className = "cs-allow-list";
      for (const site of group.sites) {
        list.appendChild(createSiteRow(site, highlightDomain));
      }

      sec.append(h, note, list);
      wrap.appendChild(sec);

      // Show Temporary google.com box right after CAPTCHA section when not already shown at top
      if (group.id === "captcha" && !opts.showSpotifyLoginTip) {
        wrap.appendChild(buildTemporaryGoogleBox());
      }
    }

    const foot = document.createElement("div");
    foot.className = "cs-allow-footer-note";
    foot.textContent =
      "Tip: Google Family Link only lets you add one site at a time. Open familylink.google.com on a computer or tap each Copy button above.";
    wrap.appendChild(foot);

    return wrap;
  }

  // Render inline inside any container (e.g., Clean Studio Parent Portal Setup / Sites tab)
  function renderParentAllowlistInto(container, options) {
    if (!container) return;
    container.replaceChildren(buildAllowlistContent(options || {}));
  }

  // Modal Pop-up (used when any app detects a block OR when a parent clicks "Sites to Approve")
  let backdropEl = null;
  let modalContentEl = null;
  let modalTitleEl = null;
  let modalSubEl = null;
  let alertMountEl = null;

  function ensureModal() {
    if (backdropEl) return;

    backdropEl = document.createElement("div");
    backdropEl.id = "cs-allowlist-modal";
    backdropEl.className = "cs-allow-backdrop cs-allow-hidden";
    backdropEl.setAttribute("role", "dialog");
    backdropEl.setAttribute("aria-modal", "true");
    backdropEl.setAttribute("aria-labelledby", "csAllowModalTitle");

    const card = document.createElement("div");
    card.className = "cs-allow-modal";

    const head = document.createElement("div");
    head.className = "cs-allow-modal-head";

    const headText = document.createElement("div");
    modalTitleEl = document.createElement("h2");
    modalTitleEl.id = "csAllowModalTitle";
    modalTitleEl.className = "cs-allow-modal-title";
    modalTitleEl.textContent = "Parent Setup: Sites to Approve";

    modalSubEl = document.createElement("p");
    modalSubEl.className = "cs-allow-modal-sub";
    modalSubEl.textContent = "Approve these sites in Family Link or your parental filter so Clean Studio works smoothly.";

    headText.append(modalTitleEl, modalSubEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cs-allow-close";
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", closeAllowlistModal);

    head.append(headText, closeBtn);

    alertMountEl = document.createElement("div");
    modalContentEl = document.createElement("div");

    card.append(head, alertMountEl, modalContentEl);
    backdropEl.appendChild(card);

    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl) closeAllowlistModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdropEl && !backdropEl.classList.contains("cs-allow-hidden")) {
        closeAllowlistModal();
      }
    });

    document.body.appendChild(backdropEl);
  }

  function closeAllowlistModal() {
    if (!backdropEl) return;
    backdropEl.classList.add("cs-allow-hidden");
  }

  function normalizeDomainInput(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    try {
      if (/^https?:\/\//i.test(s)) return new URL(s).hostname.toLowerCase();
    } catch {}
    return s.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0].toLowerCase();
  }

  function showParentAllowlistHelp(options) {
    ensureModal();
    const opts = options || {};
    const appName = opts.appName || APP_LABELS[CURRENT_APP] || "Clean Studio";
    const blockedDomain = normalizeDomainInput(opts.blockedDomain);

    alertMountEl.replaceChildren();

    if (blockedDomain || opts.isBlockDetected) {
      modalTitleEl.textContent = "A Site May Be Blocked";
      modalSubEl.textContent =
        "Parent Help — " + appName + " could not reach a site it needs. Approve the address below in Family Link or your parental filter.";

      const alertBox = document.createElement("div");
      alertBox.className = "cs-allow-alert";

      const at = document.createElement("div");
      at.className = "cs-allow-alert-title";
      at.textContent = "Still Needs Parent Approval";

      const ap = document.createElement("p");
      ap.className = "cs-allow-alert-text";
      ap.textContent =
        opts.reason ||
        (blockedDomain
          ? appName + " tried to connect to this address and was blocked or unreachable. Approve it in your child's allowed sites:"
          : appName + " was blocked from connecting. Check that the sites below are approved:");

      alertBox.append(at, ap);

      if (blockedDomain) {
        const domRow = document.createElement("div");
        domRow.className = "cs-allow-alert-domain-row";

        const domText = document.createElement("span");
        domText.className = "cs-allow-alert-domain";
        domText.textContent = blockedDomain;

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "cs-allow-copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => copyTextWithFeedback(blockedDomain, copyBtn, "✓ Copied"));

        domRow.append(domText, copyBtn);
        alertBox.appendChild(domRow);
      }

      alertMountEl.appendChild(alertBox);
    } else {
      modalTitleEl.textContent = "Parent Setup: Sites to Approve";
      modalSubEl.textContent =
        "Approve these addresses in Family Link or your parental filter so Clean Studio apps work without blocks.";
    }

    const showSpotifyTip =
      Boolean(opts.showSpotifyLoginTip) ||
      CURRENT_APP === "music" ||
      blockedDomain.includes("spotify") ||
      blockedDomain.includes("scdn") ||
      blockedDomain.includes("captcha");

    modalContentEl.replaceChildren(
      buildAllowlistContent({
        blockedDomain,
        showSpotifyLoginTip: showSpotifyTip,
      })
    );

    backdropEl.classList.remove("cs-allow-hidden");
  }

  // --- Automatic Block Detection (network/DNS/Family Link blocks while online) ---
  const lastAutoPopupByHost = new Map();
  const AUTO_POPUP_COOLDOWN_MS = 90000;

  function reportBlockedDomain(rawHost, reason, extraOpts) {
    if (!navigator.onLine) return;
    const host = normalizeDomainInput(rawHost);
    if (!host) return;
    const now = Date.now();
    const prev = lastAutoPopupByHost.get(host) || 0;
    if (now - prev < AUTO_POPUP_COOLDOWN_MS) return;
    lastAutoPopupByHost.set(host, now);

    // Don't interrupt if another popup is already visible
    if (backdropEl && !backdropEl.classList.contains("cs-allow-hidden")) return;

    showParentAllowlistHelp({
      isBlockDetected: true,
      blockedDomain: host,
      reason: reason || "",
      showSpotifyLoginTip:
        Boolean(extraOpts && extraOpts.showSpotifyLoginTip) ||
        host.includes("spotify") ||
        host.includes("scdn"),
    });
  }

  function shouldWatchHost(hostname) {
    const h = String(hostname || "").toLowerCase();
    if (!h) return false;
    if (h === window.location.hostname.toLowerCase()) return true;
    if (KNOWN_REQUIRED_HOSTS.has(h)) return true;
    if (h.endsWith(".spotify.com") || h.endsWith(".scdn.co") || h.endsWith(".tvstandselect.workers.dev")) {
      return true;
    }
    return false;
  }

  // Wrap fetch to catch Family Link / DNS blocks (TypeError while online, never HTTP 4xx/5xx or AbortError)
  if (typeof window.fetch === "function") {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      let urlStr = "";
      try {
        urlStr = typeof input === "string" ? input : (input && input.url) || "";
      } catch {}
      let resolvedUrl = null;
      try {
        resolvedUrl = new URL(urlStr, window.location.href);
      } catch {}

      return nativeFetch(input, init).catch((err) => {
        const isAbort = err && (err.name === "AbortError" || /aborted/i.test(String(err.message || "")));
        const isNetworkBlock = !isAbort && navigator.onLine && err instanceof TypeError;
        if (isNetworkBlock && resolvedUrl && shouldWatchHost(resolvedUrl.hostname)) {
          // Ignore background silent telemetry/event posts so kids aren't interrupted by background pings
          const path = resolvedUrl.pathname || "";
          const isBackgroundTelemetry =
            path === "/api/studio/event" ||
            path === "/api/studio/policy" ||
            path === "/api/mutes";
          if (!isBackgroundTelemetry) {
            reportBlockedDomain(
              resolvedUrl.hostname,
              (APP_LABELS[CURRENT_APP] || "This app") +
                " could not reach " +
                resolvedUrl.hostname +
                ". If parental controls are on, approve this address below."
            );
          }
        }
        throw err;
      });
    };
  }

  // Catch blocked external scripts (e.g., https://sdk.scdn.co/spotify-player.js in Clean Music)
  window.addEventListener(
    "error",
    (event) => {
      const target = event && event.target;
      if (!target || target.tagName !== "SCRIPT") return;
      const src = target.getAttribute("src") || "";
      if (!src || !navigator.onLine) return;
      try {
        const u = new URL(src, window.location.href);
        if (shouldWatchHost(u.hostname)) {
          reportBlockedDomain(
            u.hostname,
            "A required script from " +
              u.hostname +
              " was blocked from loading. Approve this site in Family Link or your parental filter.",
            { showSpotifyLoginTip: u.hostname.includes("scdn") || u.hostname.includes("spotify") }
          );
        }
      } catch {}
    },
    true
  );

  // Wire any declarative buttons with data-open-allowlist="1"
  document.addEventListener("click", (e) => {
    const trigger = e.target && e.target.closest ? e.target.closest("[data-open-allowlist]") : null;
    if (!trigger) return;
    e.preventDefault();
    const blocked = trigger.getAttribute("data-allowlist-domain") || "";
    const spotifyTip = trigger.getAttribute("data-allowlist-spotify") === "1";
    showParentAllowlistHelp({
      blockedDomain: blocked,
      isBlockDetected: Boolean(blocked),
      showSpotifyLoginTip: spotifyTip,
    });
  });

  // Expose clean global API
  window.CleanStudioAllowlist = {
    show: showParentAllowlistHelp,
    close: closeAllowlistModal,
    renderInto: renderParentAllowlistInto,
    reportBlocked: reportBlockedDomain,
    getFullDomains: getFullPermanentDomains,
  };
  window.showParentAllowlistHelp = showParentAllowlistHelp;
})();

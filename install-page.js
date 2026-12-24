// Shared dedicated /install.html PWA helper (CSP-safe external script)
(function () {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const promptBox = document.getElementById("promptBox");
  const installNowBtn = document.getElementById("installNowBtn");
  const statusPill = document.getElementById("statusPill");
  const copyLinkBtn = document.getElementById("copyLinkBtn");

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  let deferredPrompt = window.__cleanInstallPrompt || null;

  function showStatus(msg) {
    if (!statusPill) return;
    statusPill.textContent = msg;
    statusPill.classList.remove("hidden");
  }

  if (isStandalone) {
    showStatus("This app is already installed! Tap Open App below to launch it.");
  }

  function revealPromptButton() {
    if (isStandalone || !deferredPrompt || !promptBox) return;
    promptBox.classList.remove("hidden");
  }

  window.addEventListener("clean-install-ready", () => {
    if (window.__cleanInstallPrompt) {
      deferredPrompt = window.__cleanInstallPrompt;
      revealPromptButton();
    }
  });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    window.__cleanInstallPrompt = event;
    revealPromptButton();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    window.__cleanInstallPrompt = null;
    if (promptBox) promptBox.classList.add("hidden");
    showStatus("Installed! Look for the app icon on your home screen.");
  });

  if (deferredPrompt) {
    revealPromptButton();
  }

  if (installNowBtn) {
    installNowBtn.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      const ev = deferredPrompt;
      deferredPrompt = null;
      window.__cleanInstallPrompt = null;
      ev.prompt();
      try {
        const choice = await ev.userChoice;
        if (choice && choice.outcome === "accepted") {
          if (promptBox) promptBox.classList.add("hidden");
          showStatus("Installing! Look for the app icon on your home screen.");
          return;
        }
      } catch {}
      if (promptBox) promptBox.classList.add("hidden");
    });
  }

  if (copyLinkBtn) {
    copyLinkBtn.addEventListener("click", async () => {
      const url = `${window.location.origin}/install.html`;
      try {
        await navigator.clipboard.writeText(url);
        showStatus("Install link copied! Paste it into Chrome's address bar to install.");
      } catch {
        showStatus(`Open ${window.location.host}/install.html in Chrome to install.`);
      }
    });
  }
})();

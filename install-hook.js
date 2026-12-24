window.__cleanInstallPrompt = null;
window.addEventListener("beforeinstallprompt", function (event) {
  event.preventDefault();
  window.__cleanInstallPrompt = event;
  window.dispatchEvent(new CustomEvent("clean-install-ready"));
});

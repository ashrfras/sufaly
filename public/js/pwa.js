(function () {
  var deferredPrompt = null;
  var shell = null;
  var title = null;
  var copy = null;
  var action = null;
  var closeButton = null;
  var currentMode = "";
  var iosStepsVisible = false;
  var dismissKey = "sufaly-pwa-install-dismissed";
  var standaloneMediaQuery = null;
  var mobileNavPages = {
    dashboard: true,
    feed: true,
    notifs: true,
    payouts: true,
    settings: true
  };

  syncDisplayMode();
  bindDisplayModeListeners();
  registerServiceWorker();
  onReady(function () {
    syncDisplayMode();

    if (canShowManualIosInstall()) {
      showInstallUi("ios");
    }
  });

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    showInstallUi("prompt");
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    hideInstallUi(true);
  });

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      return;
    }

    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js", {
        scope: "/",
        updateViaCache: "none"
      }).catch(function (error) {
        console.warn("PWA registration failed.", error);
      });
    });
  }

  function onReady(callback) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", callback, { once: true });
      return;
    }

    callback();
  }

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  function syncDisplayMode() {
    var standalone = isStandalone();
    var root = document.documentElement;
    var body = document.body;

    if (root) {
      root.classList.toggle("sufaly-pwa-standalone", standalone);
      root.setAttribute("data-display-mode", standalone ? "standalone" : "browser");
    }

    if (body) {
      body.classList.toggle("sufaly-pwa-standalone", standalone);
      body.setAttribute("data-display-mode", standalone ? "standalone" : "browser");
    }
  }

  function bindDisplayModeListeners() {
    if (!window.matchMedia) {
      return;
    }

    standaloneMediaQuery = window.matchMedia("(display-mode: standalone)");

    if (typeof standaloneMediaQuery.addEventListener === "function") {
      standaloneMediaQuery.addEventListener("change", syncDisplayMode);
      return;
    }

    if (typeof standaloneMediaQuery.addListener === "function") {
      standaloneMediaQuery.addListener(syncDisplayMode);
    }
  }

  function isIosDevice() {
    var userAgent = window.navigator.userAgent || "";
    return /iPad|iPhone|iPod/.test(userAgent) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  }

  function isSafariBrowser() {
    var userAgent = window.navigator.userAgent || "";
    var isWebKit = /WebKit/i.test(userAgent);
    var excludedBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium|Android/i.test(userAgent);
    return isWebKit && !excludedBrowser;
  }

  function canShowManualIosInstall() {
    return isIosDevice() && isSafariBrowser() && !isStandalone();
  }

  function isDismissedForSession() {
    try {
      return window.sessionStorage.getItem(dismissKey) === "1";
    } catch (error) {
      return false;
    }
  }

  function dismissForSession() {
    try {
      window.sessionStorage.setItem(dismissKey, "1");
    } catch (error) {
      return;
    }
  }

  function clearDismissal() {
    try {
      window.sessionStorage.removeItem(dismissKey);
    } catch (error) {
      return;
    }
  }

  function hasFixedMobileNav() {
    var body = document.body;
    var page = body && body.dataset ? body.dataset.appPage || "" : "";
    return mobileNavPages[page] === true;
  }

  function getBottomOffset() {
    if (window.innerWidth < 768 && hasFixedMobileNav()) {
      return "calc(env(safe-area-inset-bottom, 0px) + 96px)";
    }

    return "calc(env(safe-area-inset-bottom, 0px) + 16px)";
  }

  function ensureUi() {
    if (shell || !document.body || !document.head) {
      return;
    }

    var style = document.createElement("style");
    style.textContent = [
      ".sufaly-install-shell{position:fixed;right:16px;bottom:16px;z-index:60;width:min(100% - 32px,360px);font-family:'Poppins','Segoe UI',sans-serif;}",
      ".sufaly-install-card{background:rgba(25,23,29,.96);border:1px solid rgba(196,144,73,.18);border-radius:24px;padding:16px 16px 14px;box-shadow:0 20px 48px rgba(0,0,0,.3);backdrop-filter:blur(18px);}",
      ".sufaly-install-title{font-size:15px;font-weight:600;color:#f5f1e8;}",
      ".sufaly-install-copy{margin:8px 0 0;font-size:13px;line-height:1.7;color:#d8d2c6;}",
      ".sufaly-install-actions{display:flex;gap:10px;align-items:center;margin-top:14px;}",
      ".sufaly-install-primary,.sufaly-install-secondary{min-height:42px;border-radius:14px;border:1px solid transparent;padding:0 16px;font-size:13px;font-weight:600;cursor:pointer;transition:transform .18s ease,border-color .18s ease,background .18s ease,color .18s ease;}",
      ".sufaly-install-primary{background:#c49049;border-color:#c49049;color:#19171d;}",
      ".sufaly-install-primary:hover,.sufaly-install-secondary:hover{transform:translateY(-1px);}",
      ".sufaly-install-primary:disabled{opacity:.7;cursor:wait;transform:none;}",
      ".sufaly-install-secondary{background:rgba(255,255,255,.03);border-color:rgba(196,144,73,.14);color:#f5f1e8;}",
      "@media (max-width: 767px){.sufaly-install-shell{left:16px;right:16px;width:auto;}}"
    ].join("");
    document.head.appendChild(style);

    shell = document.createElement("aside");
    shell.className = "sufaly-install-shell";
    shell.hidden = true;
    shell.innerHTML = [
      '<div class="sufaly-install-card" role="status" aria-live="polite">',
      '  <div class="sufaly-install-title"></div>',
      '  <p class="sufaly-install-copy"></p>',
      '  <div class="sufaly-install-actions">',
      '    <button type="button" class="sufaly-install-primary"></button>',
      '    <button type="button" class="sufaly-install-secondary">Not Now</button>',
      "  </div>",
      "</div>"
    ].join("");

    document.body.appendChild(shell);

    title = shell.querySelector(".sufaly-install-title");
    copy = shell.querySelector(".sufaly-install-copy");
    action = shell.querySelector(".sufaly-install-primary");
    closeButton = shell.querySelector(".sufaly-install-secondary");

    action.addEventListener("click", handlePrimaryAction);
    closeButton.addEventListener("click", function () {
      hideInstallUi(true);
    });
    window.addEventListener("resize", updateOffset);
  }

  function updateOffset() {
    if (!shell) {
      return;
    }

    shell.style.bottom = getBottomOffset();
  }

  function showInstallUi(mode) {
    onReady(function () {
      if (isStandalone() || isDismissedForSession()) {
        return;
      }

      ensureUi();

      if (!shell || !title || !copy || !action) {
        return;
      }

      currentMode = mode;
      iosStepsVisible = false;
      clearDismissal();

      if (mode === "prompt") {
        title.textContent = "Install Sufaly";
        copy.textContent = "Open Sufaly from your home screen with a faster, app-like experience.";
        action.textContent = "Install App";
        action.disabled = false;
      } else {
        title.textContent = "Install Sufaly";
        copy.textContent = "Add Sufaly to your Home Screen so it opens like an app on iPhone and iPad.";
        action.textContent = "Show Steps";
        action.disabled = false;
      }

      shell.hidden = false;
      updateOffset();
    });
  }

  function hideInstallUi(remember) {
    if (!shell) {
      if (remember) {
        dismissForSession();
      }
      return;
    }

    shell.hidden = true;
    if (remember) {
      dismissForSession();
    }
  }

  function handlePrimaryAction() {
    if (currentMode === "prompt") {
      promptInstall();
      return;
    }

    if (!iosStepsVisible) {
      iosStepsVisible = true;
      copy.textContent = "Open Sufaly in Safari, tap Share, then choose Add to Home Screen.";
      action.textContent = "Done";
      return;
    }

    hideInstallUi(true);
  }

  async function promptInstall() {
    if (!deferredPrompt) {
      hideInstallUi(true);
      return;
    }

    action.disabled = true;
    action.textContent = "Opening...";

    try {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
    } catch (error) {
      console.warn("Install prompt failed.", error);
    }

    deferredPrompt = null;
    hideInstallUi(true);
  }
})();

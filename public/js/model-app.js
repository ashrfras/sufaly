(function() {
  const body = document.body;
  const logoutButtons = document.querySelectorAll("[data-logout]");
  const protectedPages = new Set(["dashboard", "payouts", "settings"]);
  const page = body ? body.dataset.appPage || "" : "";

  if (!body) {
    return;
  }

  function getLoginUrl() {
    const nextPath = protectedPages.has(page) ? window.location.pathname : "/dashboard";
    return "/login?next=" + encodeURIComponent(nextPath);
  }

  function getModelValue(model, key) {
    if (!key) {
      return "";
    }

    const value = model[key];
    return typeof value === "string" ? value : "";
  }

  function applyModelBindings(model) {
    window.__SUFALY_MODEL__ = model;

    document.querySelectorAll("[data-model-text]").forEach((element) => {
      const value = getModelValue(model, element.dataset.modelText);
      element.textContent = value || element.dataset.modelFallback || "";
    });

    document.querySelectorAll("[data-model-value]").forEach((element) => {
      element.value = getModelValue(model, element.dataset.modelValue);
    });
  }

  async function fetchCurrentModel() {
    const response = await fetch("/api/model/me", {
      credentials: "include",
      headers: {
        "Accept": "application/json"
      }
    });

    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(payload.error || "Authentication is required.");
      error.status = response.status;
      throw error;
    }

    return payload.model || {};
  }

  async function logout() {
    logoutButtons.forEach((button) => {
      button.disabled = true;
      button.textContent = "Logging out...";
    });

    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: {
          "Accept": "application/json"
        }
      });
    } catch (error) {
      console.error("Logout request failed", error);
    } finally {
      window.location.assign("/login");
    }
  }

  async function bootstrapProtectedPage() {
    if (!protectedPages.has(page)) {
      return;
    }

    try {
      const model = await fetchCurrentModel();
      applyModelBindings(model);
    } catch (error) {
      window.location.replace(getLoginUrl());
    }
  }

  logoutButtons.forEach((button) => {
    button.addEventListener("click", logout);
  });

  bootstrapProtectedPage();
})();

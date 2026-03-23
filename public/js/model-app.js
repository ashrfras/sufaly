(function() {
  const body = document.body;
  const logoutButtons = document.querySelectorAll("[data-logout]");
  const protectedPages = new Set(["dashboard", "admin", "payouts", "settings"]);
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

  function applyAvatarBindings(model) {
    document.querySelectorAll("[data-model-avatar]").forEach((element) => {
      const imageUrl = getModelValue(model, element.dataset.modelAvatar);
      const fallbackKey = element.dataset.modelAvatarFallback || element.dataset.modelText || "initials";
      const fallbackText = getModelValue(model, fallbackKey) || element.dataset.modelFallback || "";

      element.innerHTML = "";

      if (!imageUrl) {
        element.classList.remove("overflow-hidden");
        element.textContent = fallbackText;
        return;
      }

      element.classList.add("overflow-hidden");

      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = getModelValue(model, "full_legal_name") || "Profile image";
      image.className = "w-full h-full object-cover block";
      image.loading = "lazy";
      element.appendChild(image);
    });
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

    applyAvatarBindings(model);
    document.dispatchEvent(new CustomEvent("sufaly:model-applied", {
      detail: {
        model
      }
    }));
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

      if (body.dataset.requiresAdmin === "true" && model.is_admin !== true) {
        window.location.replace(getLoginUrl());
        return;
      }

      applyModelBindings(model);
    } catch (error) {
      window.location.replace(getLoginUrl());
    }
  }

  logoutButtons.forEach((button) => {
    button.addEventListener("click", logout);
  });

  window.__SUFALY_MODEL_APP__ = {
    applyModelBindings
  };

  bootstrapProtectedPage();
})();

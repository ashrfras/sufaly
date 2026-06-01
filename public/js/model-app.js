(function() {
  const body = document.body;
  const logoutButtons = document.querySelectorAll("[data-logout]");
  const notificationLinks = document.querySelectorAll("[data-notifications-link]");
  const notificationBadges = document.querySelectorAll("[data-notifications-badge]");
  const protectedPages = new Set(["dashboard", "feed", "admin", "notifs", "payouts", "settings"]);
  const page = body ? body.dataset.appPage || "" : "";
  const pageLoader =
    window.__SUFALY_PAGE_LOADER__ &&
    typeof window.__SUFALY_PAGE_LOADER__.complete === "function" ?
      window.__SUFALY_PAGE_LOADER__ :
      null;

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

  function formatPostCountLabel(value) {
    const parsedValue = Number(value);
    const normalizedValue = Number.isFinite(parsedValue) && parsedValue >= 0 ? Math.round(parsedValue) : 0;
    return normalizedValue === 1 ? "1 post" : normalizedValue.toLocaleString("en-US") + " posts";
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
      image.alt = getModelValue(model, "stage_name") || getModelValue(model, "email") || "Profile image";
      image.className = "w-full h-full object-cover block";
      image.loading = "lazy";
      element.appendChild(image);
    });
  }

  function applyPostCountBindings(model) {
    document.querySelectorAll("[data-model-post-count]").forEach((element) => {
      element.textContent = formatPostCountLabel(model && typeof model === "object" ? model.post_count : 0);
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
    applyPostCountBindings(model);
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

  function formatNotificationCount(count) {
    if (!Number.isFinite(count) || count <= 0) {
      return "";
    }

    if (count > 99) {
      return "99+";
    }

    return String(count);
  }

  function setNotificationCount(count) {
    const normalizedCount = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
    const label = formatNotificationCount(normalizedCount);

    notificationLinks.forEach((link) => {
      link.setAttribute(
        "aria-label",
        normalizedCount > 0 ? label + " new notifications" : "Notifications"
      );
      link.setAttribute(
        "title",
        normalizedCount > 0 ? label + " new notifications" : "Notifications"
      );
    });

    notificationBadges.forEach((badge) => {
      badge.textContent = label;

      if (label) {
        badge.classList.remove("hidden");
        badge.classList.add("inline-flex");
        return;
      }

      badge.classList.add("hidden");
      badge.classList.remove("inline-flex");
    });
  }

  async function fetchNotificationSummary() {
    const response = await fetch("/api/notifications?summary=1", {
      credentials: "include",
      headers: {
        "Accept": "application/json"
      }
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(payload.error || "Unable to load notifications.");
      error.status = response.status;
      throw error;
    }

    return payload;
  }

  async function refreshNotificationSummary() {
    if (!notificationLinks.length || page === "admin" || page === "notifs") {
      return;
    }

    try {
      const payload = await fetchNotificationSummary();
      setNotificationCount(payload.new_count || 0);
    } catch (error) {
      if (error && error.status === 401) {
        return;
      }

      console.error("Notification summary failed", error);
    }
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

      if (pageLoader) {
        pageLoader.complete("model");
      }

      await refreshNotificationSummary();
    } catch (error) {
      window.location.replace(getLoginUrl());
    }
  }

  logoutButtons.forEach((button) => {
    button.addEventListener("click", logout);
  });

  window.__SUFALY_MODEL_APP__ = {
    applyModelBindings,
    refreshNotificationSummary,
    setNotificationCount
  };

  bootstrapProtectedPage();
})();

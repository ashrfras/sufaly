(function() {
  const saveButton = document.querySelector("[data-settings-save]");
  const statusElement = document.querySelector("[data-settings-status]");
  const profileImageInput = document.getElementById("profile-image-input");
  const profileImageTrigger = document.querySelector("[data-profile-image-trigger]");
  const profileImageName = document.querySelector("[data-profile-image-name]");
  const previewImage = document.querySelector("[data-settings-avatar-image]");
  const previewFallback = document.querySelector("[data-settings-avatar-fallback]");
  const valueFields = Array.from(document.querySelectorAll("[data-model-value]"));
  const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024;
  const SUPPORTED_PROFILE_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/avif"
  ]);
  const LOGIN_URL = "/login?next=" + encodeURIComponent("/settings");

  let isSaving = false;
  let selectedProfileImageFile = null;
  let previewObjectUrl = "";

  if (!saveButton) {
    return;
  }

  function getCurrentModel() {
    return window.__SUFALY_MODEL__ && typeof window.__SUFALY_MODEL__ === "object" ?
      window.__SUFALY_MODEL__ :
      {};
  }

  function getFallbackText(model) {
    if (model && typeof model.initials === "string" && model.initials.trim()) {
      return model.initials.trim();
    }

    return "S";
  }

  function revokePreviewObjectUrl() {
    if (!previewObjectUrl) {
      return;
    }

    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = "";
  }

  function renderProfilePreview(imageUrl, fallbackText) {
    if (!previewImage || !previewFallback) {
      return;
    }

    if (imageUrl) {
      previewImage.src = imageUrl;
      previewImage.classList.remove("hidden");
      previewFallback.classList.add("hidden");
      previewFallback.textContent = fallbackText || "S";
      return;
    }

    previewImage.removeAttribute("src");
    previewImage.classList.add("hidden");
    previewFallback.classList.remove("hidden");
    previewFallback.textContent = fallbackText || "S";
  }

  function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return "";
    }

    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    }

    return Math.max(1, Math.round(bytes / 1024)) + " KB";
  }

  function syncProfileImageName(model) {
    if (!profileImageName) {
      return;
    }

    if (selectedProfileImageFile) {
      profileImageName.textContent =
        selectedProfileImageFile.name + " (" + formatFileSize(selectedProfileImageFile.size) + ")";
      return;
    }

    if (model && typeof model.profile_image_url === "string" && model.profile_image_url.trim()) {
      profileImageName.textContent = "Current image saved. Choose a new file to replace it.";
      return;
    }

    profileImageName.textContent = "No new image selected.";
  }

  function syncProfilePreviewFromModel(model) {
    if (selectedProfileImageFile) {
      return;
    }

    renderProfilePreview(
      model && typeof model.profile_image_url === "string" ? model.profile_image_url.trim() : "",
      getFallbackText(model)
    );
    syncProfileImageName(model);
  }

  function setStatus(message, tone) {
    if (!statusElement) {
      return;
    }

    statusElement.textContent = message || "";
    statusElement.classList.toggle("muted", tone !== "success" && tone !== "error");
    statusElement.style.color =
      tone === "success" ? "#86efac" :
      tone === "error" ? "#fca5a5" :
      "";
  }

  function setSavingState(nextValue) {
    isSaving = nextValue;
    saveButton.disabled = nextValue;
    saveButton.textContent = nextValue ? "Saving..." : "Save Changes";

    if (profileImageTrigger) {
      profileImageTrigger.disabled = nextValue;
    }
  }

  async function parseJson(response) {
    return response.json().catch(() => ({}));
  }

  async function apiRequest(url, options) {
    const response = await fetch(url, {
      credentials: "include",
      headers: {
        "Accept": "application/json",
        ...(options && options.body ? {"Content-Type": "application/json"} : {})
      },
      ...options
    });
    const payload = await parseJson(response);

    if (!response.ok) {
      const error = new Error(payload.error || "Request failed.");
      error.status = response.status;
      throw error;
    }

    return payload;
  }

  async function requestProfileImageUpload(file) {
    return apiRequest("/api/model/profile-image-upload", {
      method: "POST",
      body: JSON.stringify({
        name: file.name,
        type: file.type,
        size: file.size
      })
    });
  }

  async function uploadProfileImage(file) {
    const prepared = await requestProfileImageUpload(file);
    const upload = prepared && prepared.upload ? prepared.upload : null;

    if (!upload || !upload.upload_url || !upload.storage_path) {
      throw new Error("Profile image upload could not be prepared.");
    }

    setStatus("Uploading profile image...", "muted");

    const response = await fetch(upload.upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": upload.content_type
      },
      body: file
    });

    if (!response.ok) {
      throw new Error("Failed to upload the profile image.");
    }

    return upload.storage_path;
  }

  function collectSettingsPayload(profileImageStoragePath) {
    const payload = {};

    valueFields.forEach((field) => {
      const key = field.dataset.modelValue;

      if (!key) {
        return;
      }

      payload[key] = typeof field.value === "string" ? field.value : "";
    });

    if (profileImageStoragePath) {
      payload.profile_image_storage_path = profileImageStoragePath;
    }

    return payload;
  }

  function clearSelectedProfileImage() {
    selectedProfileImageFile = null;

    if (profileImageInput) {
      profileImageInput.value = "";
    }

    revokePreviewObjectUrl();
  }

  function applyUpdatedModel(model) {
    if (
      window.__SUFALY_MODEL_APP__ &&
      typeof window.__SUFALY_MODEL_APP__.applyModelBindings === "function"
    ) {
      window.__SUFALY_MODEL_APP__.applyModelBindings(model);
      return;
    }

    window.__SUFALY_MODEL__ = model;
    syncProfilePreviewFromModel(model);
  }

  function validateSelectedImage(file) {
    if (!file) {
      return false;
    }

    if (!file.type || !file.type.startsWith("image/")) {
      throw new Error("Profile image must be an image file.");
    }

    const normalizedContentType = file.type.toLowerCase();

    if (normalizedContentType === "image/gif") {
      throw new Error("GIF profile images are not supported.");
    }

    if (!SUPPORTED_PROFILE_IMAGE_TYPES.has(normalizedContentType)) {
      throw new Error("Profile image must be JPG, PNG, WEBP, HEIC, HEIF, or AVIF.");
    }

    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      throw new Error("Profile image exceeds the 10 MB size limit.");
    }

    return true;
  }

  function handleProfileImageSelection() {
    const file = profileImageInput && profileImageInput.files ? profileImageInput.files[0] : null;

    if (!file) {
      clearSelectedProfileImage();
      syncProfilePreviewFromModel(getCurrentModel());
      return;
    }

    try {
      validateSelectedImage(file);
      selectedProfileImageFile = file;
      revokePreviewObjectUrl();
      previewObjectUrl = URL.createObjectURL(file);
      renderProfilePreview(previewObjectUrl, getFallbackText(getCurrentModel()));
      syncProfileImageName(getCurrentModel());
      setStatus("Profile image ready. Save changes to upload it.", "muted");
    } catch (error) {
      clearSelectedProfileImage();
      syncProfilePreviewFromModel(getCurrentModel());
      setStatus(error && error.message ? error.message : "Unable to use that image.", "error");
    }
  }

  async function saveSettings() {
    if (isSaving) {
      return;
    }

    setSavingState(true);
    setStatus("Saving changes...", "muted");

    try {
      let profileImageStoragePath = "";

      if (selectedProfileImageFile) {
        profileImageStoragePath = await uploadProfileImage(selectedProfileImageFile);
        setStatus("Saving profile details...", "muted");
      }

      const result = await apiRequest("/api/model/me", {
        method: "POST",
        body: JSON.stringify(collectSettingsPayload(profileImageStoragePath))
      });
      const model = result && result.model ? result.model : {};

      clearSelectedProfileImage();
      applyUpdatedModel(model);
      syncProfileImageName(model);
      setStatus(result.message || "Settings saved successfully.", "success");
    } catch (error) {
      if (error && error.status === 401) {
        window.location.assign(LOGIN_URL);
        return;
      }

      setStatus(
        error && error.message ? error.message : "Unable to save settings right now.",
        "error"
      );
    } finally {
      setSavingState(false);
    }
  }

  if (profileImageTrigger && profileImageInput) {
    profileImageTrigger.addEventListener("click", () => {
      if (!isSaving) {
        profileImageInput.click();
      }
    });

    profileImageInput.addEventListener("change", handleProfileImageSelection);
  }

  saveButton.addEventListener("click", saveSettings);

  document.addEventListener("sufaly:model-applied", (event) => {
    const model = event && event.detail && event.detail.model ? event.detail.model : getCurrentModel();
    syncProfilePreviewFromModel(model);
  });

  syncProfilePreviewFromModel(getCurrentModel());
})();

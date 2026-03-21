(function() {
  const uploadConfigs = {
    photo: {
      accept: "image/*",
      multiple: false,
      minFiles: 1,
      maxFiles: 1,
      title: "Upload a photo",
      description: "JPG, PNG, WEBP, GIF, or HEIC. Choose one image for this post.",
      postLabel: "Photo Post"
    },
    video: {
      accept: "video/*",
      multiple: false,
      minFiles: 1,
      maxFiles: 1,
      title: "Upload a video",
      description: "MP4, MOV, WEBM, or OGV. Choose one video for this post.",
      postLabel: "Video Post"
    },
    carousel: {
      accept: "image/*",
      multiple: true,
      minFiles: 2,
      maxFiles: 10,
      title: "Upload a carousel",
      description: "Select between 2 and 10 images for a carousel submission.",
      postLabel: "Carousel"
    }
  };

  const uploadTypeButtons = Array.from(document.querySelectorAll(".upload-type-btn"));
  const composerTrigger = document.getElementById("composer-trigger");
  const composerModal = document.getElementById("composer-modal");
  const composerClose = document.getElementById("composer-close");
  const postText = document.getElementById("post-text");
  const mediaInput = document.getElementById("media-input");
  const composer = document.getElementById("composer");
  const mediaDropzone = document.getElementById("media-dropzone");
  const uploadHeading = document.getElementById("upload-heading");
  const uploadCopy = document.getElementById("upload-copy");
  const selectedFilesPanel = document.getElementById("selected-files");
  const selectedMeta = document.getElementById("selected-meta");
  const mediaPreview = document.getElementById("media-preview");
  const clearFilesButton = document.getElementById("clear-files");
  const publishButton = document.getElementById("publish-post");
  const publishStatus = document.getElementById("publish-status");
  const feedList = document.getElementById("feed-list");

  if (
    !composerTrigger ||
    !composerModal ||
    !composerClose ||
    !composer ||
    !postText ||
    !mediaInput ||
    !mediaDropzone ||
    !uploadHeading ||
    !uploadCopy ||
    !selectedFilesPanel ||
    !selectedMeta ||
    !mediaPreview ||
    !clearFilesButton ||
    !publishButton ||
    !publishStatus
  ) {
    return;
  }

  const publishButtonDefaultText = publishButton.textContent.trim();
  let currentUploadType = "photo";
  let selectedFiles = [];
  let previewUrls = [];
  let isSubmitting = false;
  let lastFocusedElement = null;

  function getLoginUrl() {
    return "/login?next=" + encodeURIComponent(window.location.pathname || "/dashboard");
  }

  function isComposerModalOpen() {
    return composerModal.dataset.open === "true";
  }

  function openComposerModal() {
    if (isComposerModalOpen()) {
      return;
    }

    lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    composerModal.dataset.open = "true";
    composerModal.setAttribute("aria-hidden", "false");
    composerTrigger.setAttribute("aria-expanded", "true");
    document.body.classList.add("composer-modal-open");

    window.setTimeout(() => {
      postText.focus();
    }, 40);
  }

  function closeComposerModal(options) {
    if (!isComposerModalOpen() || isSubmitting) {
      return;
    }

    composerModal.dataset.open = "false";
    composerModal.setAttribute("aria-hidden", "true");
    composerTrigger.setAttribute("aria-expanded", "false");
    document.body.classList.remove("composer-modal-open");

    if ((!options || options.restoreFocus !== false) && lastFocusedElement && typeof lastFocusedElement.focus === "function") {
      lastFocusedElement.focus();
    }
  }

  function formatFileSize(bytes) {
    if (bytes < 1024 * 1024) {
      return (bytes / 1024).toFixed(1) + " KB";
    }

    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function setStatus(message, tone) {
    publishStatus.textContent = message;
    publishStatus.classList.remove("text-red-300", "gold", "muted");

    if (tone === "error") {
      publishStatus.classList.add("text-red-300");
      return;
    }

    if (tone === "success") {
      publishStatus.classList.add("gold");
      return;
    }

    publishStatus.classList.add("muted");
  }

  function revokePreviewUrls() {
    previewUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    previewUrls = [];
  }

  function setSubmittingState(submitting) {
    isSubmitting = submitting;
    publishButton.disabled = submitting;
    mediaDropzone.disabled = submitting;
    clearFilesButton.disabled = submitting;
    postText.disabled = submitting;

    uploadTypeButtons.forEach((button) => {
      button.disabled = submitting;
    });

    publishButton.textContent = submitting ? "Submitting..." : publishButtonDefaultText;
  }

  function clearSelectedFiles(options) {
    selectedFiles = [];
    mediaInput.value = "";
    mediaPreview.innerHTML = "";
    selectedFilesPanel.classList.add("hidden");
    revokePreviewUrls();

    if (!options || !options.keepStatus) {
      setStatus("Choose your media, then send the post for review.");
    }
  }

  function setUploadType(type) {
    currentUploadType = type;
    const config = uploadConfigs[type];

    uploadTypeButtons.forEach((button) => {
      const isActive = button.dataset.uploadType === type;
      button.classList.toggle("upload-type-active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    mediaInput.accept = config.accept;
    mediaInput.multiple = config.multiple;
    uploadHeading.textContent = config.title;
    uploadCopy.textContent = config.description;

    clearSelectedFiles({keepStatus: true});
    setStatus("Ready to prepare a " + config.postLabel.toLowerCase() + ".", "muted");
  }

  function getValidFiles(fileList) {
    const items = Array.from(fileList || []);
    const config = uploadConfigs[currentUploadType];

    if (currentUploadType === "video") {
      return items.filter((file) => file.type.startsWith("video/")).slice(0, config.maxFiles);
    }

    return items.filter((file) => file.type.startsWith("image/")).slice(0, config.maxFiles);
  }

  function renderSelectedFiles() {
    mediaPreview.innerHTML = "";
    revokePreviewUrls();

    if (!selectedFiles.length) {
      selectedFilesPanel.classList.add("hidden");
      return;
    }

    const config = uploadConfigs[currentUploadType];
    selectedFilesPanel.classList.remove("hidden");
    selectedMeta.textContent =
      config.postLabel +
      " • " +
      selectedFiles.length +
      " file" +
      (selectedFiles.length > 1 ? "s" : "") +
      " selected";

    selectedFiles.forEach((file, index) => {
      const previewTile = document.createElement("div");
      previewTile.className = "preview-tile rounded-[18px] p-3";

      const previewUrl = URL.createObjectURL(file);
      previewUrls.push(previewUrl);

      let mediaMarkup = "";

      if (file.type.startsWith("video/")) {
        mediaMarkup =
          '<video src="' +
          previewUrl +
          '" class="w-full aspect-[16/11] rounded-[14px] object-cover" controls preload="metadata"></video>';
      } else {
        mediaMarkup =
          '<img src="' +
          previewUrl +
          '" alt="' +
          escapeHtml(file.name) +
          '" class="w-full aspect-[16/11] rounded-[14px] object-cover" />';
      }

      previewTile.innerHTML = [
        mediaMarkup,
        '<div class="mt-3 text-sm font-medium">' + escapeHtml(file.name) + "</div>",
        '<div class="mt-1 text-xs uppercase tracking-[0.14em] muted">Item ' +
          (index + 1) +
          " • " +
          formatFileSize(file.size) +
          "</div>"
      ].join("");

      mediaPreview.appendChild(previewTile);
    });
  }

  function updateSelectedFiles(fileList) {
    const validFiles = getValidFiles(fileList);
    const config = uploadConfigs[currentUploadType];

    if (!validFiles.length) {
      clearSelectedFiles({keepStatus: true});
      setStatus("Choose a valid file for this post type before submitting.", "error");
      return;
    }

    selectedFiles = validFiles;
    renderSelectedFiles();

    if (validFiles.length < config.minFiles) {
      setStatus("Carousel posts need at least two images.", "error");
      return;
    }

    setStatus(
      validFiles.length +
        " file" +
        (validFiles.length > 1 ? "s" : "") +
        " ready to upload.",
      "success"
    );
  }

  function getDisplayModel(postModel) {
    const activeModel = postModel || window.__SUFALY_MODEL__ || {};

    return {
      fullName:
        activeModel.full_legal_name ||
        activeModel.stage_name ||
        activeModel.email ||
        "Creator",
      initials: activeModel.initials || "S"
    };
  }

  function buildPostMediaMarkup(post) {
    if (!post || !Array.isArray(post.media) || !post.media.length) {
      return "";
    }

    if (post.post_type === "video") {
      return [
        '<div class="mt-4 overflow-hidden rounded-[22px] border line">',
        '<video src="' +
          escapeHtml(post.media[0].download_url) +
          '" class="w-full aspect-[16/11] object-cover block" controls preload="metadata"></video>',
        "</div>"
      ].join("");
    }

    if (post.post_type === "carousel") {
      return (
        '<div class="mt-4 flex gap-3 overflow-x-auto hide-scrollbar">' +
        post.media
          .map((item, index) => {
            return (
              '<img src="' +
              escapeHtml(item.download_url) +
              '" alt="Carousel item ' +
              (index + 1) +
              '" class="w-[180px] sm:w-[210px] aspect-[3/4] object-cover rounded-[20px] border line shrink-0" />'
            );
          })
          .join("") +
        "</div>"
      );
    }

    return [
      '<div class="mt-4 overflow-hidden rounded-[22px] border line">',
      '<img src="' +
        escapeHtml(post.media[0].download_url) +
        '" alt="Post image" class="w-full aspect-[16/11] object-cover block" />',
      "</div>"
    ].join("");
  }

  function createPendingReviewPost(post) {
    if (!feedList || !post) {
      return null;
    }

    const article = document.createElement("article");
    const postConfig = uploadConfigs[post.post_type] || {postLabel: "Post"};
    const displayModel = getDisplayModel(post.model);
    const safeCaption = escapeHtml(post.caption || "");

    article.className = "panel rounded-[28px] overflow-hidden";
    article.innerHTML = [
      '<div class="p-4 sm:p-5">',
      '<div class="flex items-start justify-between gap-3">',
      '<div class="flex items-start gap-3 min-w-0">',
      '<div class="w-11 h-11 rounded-full avatar-ring flex items-center justify-center gold font-semibold text-sm shrink-0">' +
        escapeHtml(displayModel.initials) +
        "</div>",
      '<div class="min-w-0">',
      '<div class="font-semibold">' + escapeHtml(displayModel.fullName) + "</div>",
      '<div class="mt-1 text-xs uppercase tracking-[0.14em] muted">' +
        escapeHtml(postConfig.postLabel) +
        " • Just submitted</div>",
      "</div>",
      "</div>",
      '<span class="px-3 py-2 rounded-xl btn-soft text-sm gold">Pending review</span>',
      "</div>",
      safeCaption ? '<p class="mt-4 text-sm sm:text-[15px] leading-7 soft">' + safeCaption + "</p>" : "",
      buildPostMediaMarkup(post),
      '<div class="mt-4 flex flex-wrap items-center gap-2 text-sm">',
      '<span class="px-3 py-2 rounded-full metric gold">Awaiting approval</span>',
      '<span class="px-3 py-2 rounded-full metric">' +
        post.media_count +
        " media item" +
        (post.media_count > 1 ? "s" : "") +
        "</span>",
      '<span class="px-3 py-2 rounded-full metric">Saved to Cloud Storage</span>',
      "</div>",
      "</div>"
    ].join("");

    return article;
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

  async function requestUploadUrls() {
    return apiRequest("/api/posts/upload-urls", {
      method: "POST",
      body: JSON.stringify({
        type: currentUploadType,
        files: selectedFiles.map((file) => {
          return {
            name: file.name,
            type: file.type,
            size: file.size
          };
        })
      })
    });
  }

  async function uploadPreparedFiles(preparedUploads) {
    for (let index = 0; index < preparedUploads.length; index += 1) {
      const upload = preparedUploads[index];
      const file = selectedFiles[index];

      setStatus(
        "Uploading media " + (index + 1) + " of " + preparedUploads.length + "...",
        "muted"
      );

      const response = await fetch(upload.upload_url, {
        method: "PUT",
        headers: {
          "Content-Type": upload.content_type
        },
        body: file
      });

      if (!response.ok) {
        throw new Error("Failed to upload " + file.name + " to Cloud Storage.");
      }
    }
  }

  async function finalizePost(prepared) {
    return apiRequest("/api/posts", {
      method: "POST",
      body: JSON.stringify({
        draft_id: prepared.draft_id,
        type: currentUploadType,
        caption: postText.value.trim(),
        media: prepared.uploads.map((upload) => {
          return {
            name: upload.name,
            content_type: upload.content_type,
            size: upload.size,
            storage_path: upload.storage_path
          };
        })
      })
    });
  }

  async function submitPostForReview() {
    const config = uploadConfigs[currentUploadType];

    if (isSubmitting) {
      return;
    }

    if (!selectedFiles.length) {
      setStatus("Choose media before sending your post for review.", "error");
      return;
    }

    if (selectedFiles.length < config.minFiles) {
      setStatus("Carousel posts need at least two images.", "error");
      return;
    }

    setSubmittingState(true);

    try {
      setStatus("Preparing secure upload links...", "muted");
      const prepared = await requestUploadUrls();
      await uploadPreparedFiles(prepared.uploads);

      setStatus("Saving the post and sending it for review...", "muted");
      const result = await finalizePost(prepared);

      const pendingReviewPost = createPendingReviewPost(result.post);

      postText.value = "";
      clearSelectedFiles({keepStatus: true});

      if (pendingReviewPost) {
        feedList.prepend(pendingReviewPost);
      }

      setStatus(result.message || "Your post has been sent for review.", "success");
      publishButton.blur();
      closeComposerModal();
    } catch (error) {
      if (error && error.status === 401) {
        document.body.classList.remove("composer-modal-open");
        window.location.assign(getLoginUrl());
        return;
      }

      setStatus(
        error && error.message ? error.message : "Unable to submit the post right now.",
        "error"
      );
    } finally {
      setSubmittingState(false);
    }
  }

  uploadTypeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (!isSubmitting) {
        setUploadType(button.dataset.uploadType);
      }
    });
  });

  mediaDropzone.addEventListener("click", () => {
    if (!isSubmitting) {
      mediaInput.click();
    }
  });

  mediaInput.addEventListener("change", (event) => {
    updateSelectedFiles(event.target.files);
  });

  mediaDropzone.addEventListener("dragover", (event) => {
    event.preventDefault();

    if (!isSubmitting) {
      mediaDropzone.classList.add("media-dropzone-active");
    }
  });

  mediaDropzone.addEventListener("dragleave", () => {
    mediaDropzone.classList.remove("media-dropzone-active");
  });

  mediaDropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    mediaDropzone.classList.remove("media-dropzone-active");

    if (!isSubmitting) {
      updateSelectedFiles(event.dataTransfer.files);
    }
  });

  clearFilesButton.addEventListener("click", () => {
    if (!isSubmitting) {
      clearSelectedFiles({keepStatus: true});
      setStatus("Media selection cleared.", "muted");
    }
  });

  composerTrigger.addEventListener("click", () => {
    openComposerModal();
  });

  composerClose.addEventListener("click", () => {
    closeComposerModal();
  });

  composerModal.addEventListener("click", (event) => {
    if (event.target === composerModal) {
      closeComposerModal();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isComposerModalOpen()) {
      event.preventDefault();
      closeComposerModal();
    }
  });

  publishButton.addEventListener("click", submitPostForReview);

  setUploadType("photo");
})();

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
  const feedStatus = document.getElementById("feed-status");
  const feedEmptyState = document.getElementById("feed-empty");
  const loadMoreButton = document.getElementById("load-more-posts");
  const feedLightbox = document.getElementById("feed-lightbox");
  const feedLightboxClose = document.getElementById("feed-lightbox-close");
  const feedLightboxImage = document.getElementById("feed-lightbox-image");
  const activePostsCount = document.getElementById("dashboard-active-posts-count");
  const reviewPostsCount = document.getElementById("dashboard-review-posts-count");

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
    !publishStatus ||
    !feedList ||
    !feedStatus ||
    !feedEmptyState ||
    !loadMoreButton ||
    !feedLightbox ||
    !feedLightboxClose ||
    !feedLightboxImage
  ) {
    return;
  }

  const POSTS_PAGE_SIZE = 6;
  const publishButtonDefaultText = publishButton.textContent.trim();
  const loadMoreButtonDefaultText = loadMoreButton.textContent.trim();
  let currentUploadType = "photo";
  let selectedFiles = [];
  let previewUrls = [];
  let isSubmitting = false;
  let isFeedLoading = false;
  let hasLoadedFeed = false;
  let hasFeedError = false;
  let hasMorePosts = false;
  let nextPostsCursor = "";
  let lastFocusedElement = null;
  const deletingPostIds = new Set();
  const dashboardStats = {
    activePosts: 0,
    reviewPosts: 0
  };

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

  function setFeedStatus(message, tone) {
    feedStatus.textContent = message || "";
    feedStatus.classList.remove("hidden", "text-red-300", "gold", "muted");

    if (!message) {
      feedStatus.classList.add("hidden");
      return;
    }

    if (tone === "error") {
      feedStatus.classList.add("text-red-300");
      return;
    }

    if (tone === "success") {
      feedStatus.classList.add("gold");
      return;
    }

    feedStatus.classList.add("muted");
  }

  function normalizeCount(value) {
    const parsedValue = Number(value);

    if (!Number.isFinite(parsedValue) || parsedValue < 0) {
      return 0;
    }

    return Math.round(parsedValue);
  }

  function renderDashboardStats() {
    if (activePostsCount) {
      activePostsCount.textContent = String(dashboardStats.activePosts);
    }

    if (reviewPostsCount) {
      reviewPostsCount.textContent = String(dashboardStats.reviewPosts);
    }
  }

  function applyDashboardStats(stats) {
    if (!stats || typeof stats !== "object") {
      renderDashboardStats();
      return;
    }

    dashboardStats.activePosts = normalizeCount(stats.active_posts);
    dashboardStats.reviewPosts = normalizeCount(stats.review_posts);
    renderDashboardStats();
  }

  function getReviewStatusValue(post) {
    return typeof post.review_status === "string" ? post.review_status.trim().toLowerCase() : "";
  }

  function isPostActive(post) {
    const reviewStatus = getReviewStatusValue(post);
    return !!(post && (post.is_approved || reviewStatus === "approved"));
  }

  function isPostUnderReview(post) {
    const reviewStatus = getReviewStatusValue(post);

    return (
      !isPostActive(post) &&
      (reviewStatus === "" || reviewStatus === "pending" || reviewStatus === "in_review" || reviewStatus === "under_review")
    );
  }

  function incrementDashboardStatsForPost(post) {
    if (isPostActive(post)) {
      dashboardStats.activePosts += 1;
    } else if (isPostUnderReview(post)) {
      dashboardStats.reviewPosts += 1;
    }

    renderDashboardStats();
  }

  function decrementDashboardStatsForPost(post) {
    if (isPostActive(post)) {
      dashboardStats.activePosts = Math.max(0, dashboardStats.activePosts - 1);
    } else if (isPostUnderReview(post)) {
      dashboardStats.reviewPosts = Math.max(0, dashboardStats.reviewPosts - 1);
    }

    renderDashboardStats();
  }

  function closePostMenu(menuRoot) {
    if (!menuRoot) {
      return;
    }

    const menuTrigger = menuRoot.querySelector("[data-post-menu-trigger]");
    const menuPanel = menuRoot.querySelector("[data-post-menu-panel]");

    if (menuPanel) {
      menuPanel.dataset.open = "false";
    }

    if (menuTrigger) {
      menuTrigger.setAttribute("aria-expanded", "false");
    }
  }

  function closeAllPostMenus(exceptMenuRoot) {
    Array.from(feedList.querySelectorAll("[data-post-menu]")).forEach((menuRoot) => {
      if (menuRoot !== exceptMenuRoot) {
        closePostMenu(menuRoot);
      }
    });
  }

  function hasOpenPostMenu() {
    return !!feedList.querySelector('[data-post-menu-panel][data-open="true"]');
  }

  function togglePostMenu(menuRoot) {
    if (!menuRoot) {
      return;
    }

    const menuTrigger = menuRoot.querySelector("[data-post-menu-trigger]");
    const menuPanel = menuRoot.querySelector("[data-post-menu-panel]");

    if (!menuTrigger || !menuPanel) {
      return;
    }

    const shouldOpen = menuPanel.dataset.open !== "true";
    closeAllPostMenus(menuRoot);

    menuPanel.dataset.open = shouldOpen ? "true" : "false";
    menuTrigger.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
  }

  function syncFeedUi() {
    const hasPosts = feedList.children.length > 0;
    const showEmptyState = hasLoadedFeed && !isFeedLoading && !hasFeedError && !hasPosts;
    const showLoadMoreButton = hasPosts && hasMorePosts;

    feedEmptyState.classList.toggle("hidden", !showEmptyState);
    loadMoreButton.classList.toggle("hidden", !showLoadMoreButton);
    loadMoreButton.disabled = isFeedLoading;
    loadMoreButton.textContent = isFeedLoading ? "Loading..." : loadMoreButtonDefaultText;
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

  function formatRelativeTime(value) {
    if (!value) {
      return "";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    const diffMs = date.getTime() - Date.now();
    const absDiffMs = Math.abs(diffMs);
    const minuteMs = 60 * 1000;
    const hourMs = 60 * minuteMs;
    const dayMs = 24 * hourMs;
    const weekMs = 7 * dayMs;

    if (absDiffMs < minuteMs) {
      return "Just now";
    }

    if (absDiffMs < hourMs) {
      const minutes = Math.round(diffMs / minuteMs);
      return Math.abs(minutes) === 1 ? "1 minute ago" : Math.abs(minutes) + " minutes ago";
    }

    if (absDiffMs < dayMs) {
      const hours = Math.round(diffMs / hourMs);
      return Math.abs(hours) === 1 ? "1 hour ago" : Math.abs(hours) + " hours ago";
    }

    if (absDiffMs < weekMs) {
      const days = Math.round(diffMs / dayMs);
      return Math.abs(days) === 1 ? "1 day ago" : Math.abs(days) + " days ago";
    }

    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric"
    });
  }

  function getPostTimeLabel(post) {
    return (
      formatRelativeTime(post && (post.submitted_at || post.created_at || post.updated_at)) ||
      "Recently"
    );
  }

  function getReviewStatusConfig(post) {
    if (isPostActive(post)) {
      return {
        label: "Approved",
        badgeClassName: "text-emerald-300",
        chipClassName: "text-emerald-300",
        summary: "Visible on your feed"
      };
    }

    const reviewStatus = getReviewStatusValue(post);

    if (
      reviewStatus === "rejected" ||
      reviewStatus === "changes_requested" ||
      reviewStatus === "needs_changes"
    ) {
      return {
        label: "Changes requested",
        badgeClassName: "text-red-300",
        chipClassName: "text-red-300",
        summary: "Review returned"
      };
    }

    return {
      label: "Pending review",
      badgeClassName: "gold",
      chipClassName: "gold",
      summary: "Awaiting approval"
    };
  }

  function isFeedLightboxOpen() {
    return feedLightbox.dataset.open === "true";
  }

  function openFeedLightbox(src, alt) {
    if (!src) {
      return;
    }

    feedLightboxImage.src = src;
    feedLightboxImage.alt = alt || "Post image";
    feedLightbox.dataset.open = "true";
    feedLightbox.setAttribute("aria-hidden", "false");
    document.body.classList.add("feed-lightbox-open");
    feedLightboxClose.focus();
  }

  function closeFeedLightbox() {
    if (!isFeedLightboxOpen()) {
      return;
    }

    feedLightbox.dataset.open = "false";
    feedLightbox.setAttribute("aria-hidden", "true");
    feedLightboxImage.removeAttribute("src");
    feedLightboxImage.alt = "";
    document.body.classList.remove("feed-lightbox-open");
  }

  function buildPostMediaMarkup(post) {
    const mediaItems =
      post && Array.isArray(post.media) ?
        post.media.filter((item) => item && typeof item.download_url === "string" && item.download_url) :
        [];

    if (!mediaItems.length) {
      return "";
    }

    if (post.post_type === "video") {
      return [
        '<div class="mt-4 overflow-hidden rounded-[22px] border line">',
        '<video src="' +
          escapeHtml(mediaItems[0].download_url) +
          '" class="w-full aspect-[16/11] object-cover block" controls preload="metadata"></video>',
        "</div>"
      ].join("");
    }

    if (post.post_type === "carousel") {
      return (
        '<div class="mt-4 flex gap-3 overflow-x-auto hide-scrollbar">' +
        mediaItems
          .map((item, index) => {
            return (
              '<img src="' +
              escapeHtml(item.download_url) +
              '" alt="Carousel item ' +
              (index + 1) +
              '" data-feed-image="true" data-image-src="' +
              escapeHtml(item.download_url) +
              '" class="feed-image-trigger w-[180px] sm:w-[210px] aspect-[3/4] object-cover rounded-[20px] border line shrink-0" />'
            );
          })
          .join("") +
        "</div>"
      );
    }

    return [
      '<div class="mt-4 overflow-hidden rounded-[22px] border line">',
      '<img src="' +
        escapeHtml(mediaItems[0].download_url) +
        '" alt="Post image" data-feed-image="true" data-image-src="' +
        escapeHtml(mediaItems[0].download_url) +
        '" class="feed-image-trigger w-full aspect-[16/11] object-cover block" />',
      "</div>"
    ].join("");
  }

  function createPostElement(post) {
    if (!post) {
      return null;
    }

    const article = document.createElement("article");
    const postStatus = getReviewStatusConfig(post);
    const displayModel = getDisplayModel(post.model);
    const safeCaption = escapeHtml(post.caption || "");
    const mediaCount = Number.isFinite(post.media_count) ? post.media_count : Array.isArray(post.media) ? post.media.length : 0;
    const postId = typeof post.id === "string" ? post.id : "";

    article.className = "panel rounded-[28px] overflow-hidden";
    article.dataset.postId = postId;
    article.__postData = post;
    article.innerHTML = [
      '<div class="p-4 sm:p-5">',
      '<div class="flex items-start justify-between gap-3">',
      '<div class="flex items-start gap-3 min-w-0">',
      '<div class="w-11 h-11 rounded-full avatar-ring flex items-center justify-center gold font-semibold text-sm shrink-0">' +
        escapeHtml(displayModel.initials) +
        "</div>",
      '<div class="min-w-0">',
      '<div class="font-semibold">' + escapeHtml(displayModel.fullName) + "</div>",
      '<div class="mt-1 text-xs uppercase tracking-[0.14em] muted">' + escapeHtml(getPostTimeLabel(post)) + "</div>",
      "</div>",
      "</div>",
      '<div class="shrink-0">',
      '<div class="relative" data-post-menu="true">',
      '<button type="button" class="post-menu-trigger btn-soft" data-post-menu-trigger="true" data-post-id="' +
        escapeHtml(postId) +
        '" aria-haspopup="menu" aria-expanded="false" aria-label="Open post actions">...</button>',
      '<div class="post-menu-panel panel rounded-[20px] p-2" data-post-menu-panel="true" data-open="false" role="menu">',
      '<button type="button" class="post-menu-item text-red-300" data-post-delete="true" data-post-id="' +
        escapeHtml(postId) +
        '" role="menuitem">Delete</button>',
      "</div>",
      "</div>",
      "</div>",
      "</div>",
      safeCaption ? '<p class="mt-4 text-sm sm:text-[15px] leading-7 soft">' + safeCaption + "</p>" : "",
      buildPostMediaMarkup(post),
      '<div class="mt-4 flex flex-wrap items-center gap-2 text-sm">',
      '<span class="px-3 py-2 rounded-full metric ' + postStatus.chipClassName + '">' +
        escapeHtml(postStatus.summary) +
        "</span>",
      '<span class="px-3 py-2 rounded-full metric">' +
        mediaCount +
        " media item" +
        (mediaCount > 1 ? "s" : "") +
        "</span>",
      "</div>",
      "</div>"
    ].join("");

    return article;
  }

  function prependPostToFeed(post) {
    const postElement = createPostElement(post);

    if (!postElement) {
      return;
    }

    hasLoadedFeed = true;
    hasFeedError = false;
    feedList.prepend(postElement);
    incrementDashboardStatsForPost(post);
    setFeedStatus("", "muted");
    syncFeedUi();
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

  async function fetchPostsPage(cursor) {
    const params = new URLSearchParams({
      limit: String(POSTS_PAGE_SIZE)
    });

    if (cursor) {
      params.set("cursor", cursor);
    }

    return apiRequest("/api/posts/list?" + params.toString());
  }

  async function requestPostDeletion(postId) {
    return apiRequest("/api/posts/delete", {
      method: "POST",
      body: JSON.stringify({
        post_id: postId
      })
    });
  }

  async function loadPosts(options) {
    const shouldAppend = !!(options && options.append);

    if (isFeedLoading) {
      return;
    }

    isFeedLoading = true;
    hasFeedError = false;
    setFeedStatus(shouldAppend ? "Loading more posts..." : "Loading posts...", "muted");
    syncFeedUi();

    try {
      const result = await fetchPostsPage(shouldAppend ? nextPostsCursor : "");
      const posts = Array.isArray(result.posts) ? result.posts : [];
      const pagination = result.pagination || {};
      const fragment = document.createDocumentFragment();
      applyDashboardStats(result.stats);

      if (!shouldAppend) {
        feedList.innerHTML = "";
      }

      posts.forEach((post) => {
        const postElement = createPostElement(post);

        if (postElement) {
          fragment.appendChild(postElement);
        }
      });

      feedList.appendChild(fragment);
      hasLoadedFeed = true;
      hasFeedError = false;
      hasMorePosts = pagination.has_more === true;
      nextPostsCursor = typeof pagination.next_cursor === "string" ? pagination.next_cursor : "";
      setFeedStatus("", "muted");
    } catch (error) {
      if (error && error.status === 401) {
        document.body.classList.remove("composer-modal-open");
        window.location.assign(getLoginUrl());
        return;
      }

      hasLoadedFeed = true;
      hasFeedError = true;
      setFeedStatus(
        error && error.message ? error.message : "Unable to load posts right now.",
        "error"
      );
    } finally {
      isFeedLoading = false;
      syncFeedUi();
    }
  }

  function getDeleteConfirmationMessage(post) {
    const caption = post && typeof post.caption === "string" ? post.caption.trim() : "";

    if (caption) {
      const preview = caption.length > 120 ? caption.slice(0, 117) + "..." : caption;
      return 'Delete this post?\n\n"' + preview + '"\n\nThis action cannot be undone.';
    }

    return "Delete this post?\n\nThis action cannot be undone.";
  }

  function confirmPostDeletion(post) {
    if (typeof window.confirm !== "function") {
      return true;
    }

    return window.confirm(getDeleteConfirmationMessage(post));
  }

  async function deleteFeedPost(postId, article, deleteButton) {
    if (!postId || !article || deletingPostIds.has(postId)) {
      return;
    }

    if (!confirmPostDeletion(article.__postData)) {
      closeAllPostMenus();
      return;
    }

    deletingPostIds.add(postId);
    closeAllPostMenus();

    const originalDeleteLabel = deleteButton ? deleteButton.textContent : "";

    if (deleteButton) {
      deleteButton.disabled = true;
      deleteButton.textContent = "Deleting...";
    }

    try {
      const result = await requestPostDeletion(postId);
      decrementDashboardStatsForPost(article.__postData);
      article.remove();
      hasLoadedFeed = true;
      hasFeedError = false;
      setFeedStatus(result.message || "Post deleted.", "success");

      if (!feedList.children.length && hasMorePosts) {
        await loadPosts({append: true});
        return;
      }

      syncFeedUi();
    } catch (error) {
      if (error && error.status === 401) {
        document.body.classList.remove("composer-modal-open");
        window.location.assign(getLoginUrl());
        return;
      }

      setFeedStatus(
        error && error.message ? error.message : "Unable to delete this post right now.",
        "error"
      );

      if (deleteButton) {
        deleteButton.disabled = false;
        deleteButton.textContent = originalDeleteLabel;
      }
    } finally {
      deletingPostIds.delete(postId);
    }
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

      postText.value = "";
      clearSelectedFiles({keepStatus: true});
      prependPostToFeed({
        ...result.post,
        created_at: new Date().toISOString()
      });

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

  feedLightboxClose.addEventListener("click", () => {
    closeFeedLightbox();
  });

  feedLightbox.addEventListener("click", (event) => {
    if (event.target === feedLightbox) {
      closeFeedLightbox();
    }
  });

  feedList.addEventListener("click", (event) => {
    const deleteButton = event.target.closest("[data-post-delete]");

    if (deleteButton && feedList.contains(deleteButton)) {
      event.preventDefault();
      const article = deleteButton.closest("article");
      deleteFeedPost(deleteButton.dataset.postId || "", article, deleteButton);
      return;
    }

    const menuTrigger = event.target.closest("[data-post-menu-trigger]");

    if (menuTrigger && feedList.contains(menuTrigger)) {
      event.preventDefault();
      togglePostMenu(menuTrigger.closest("[data-post-menu]"));
      return;
    }

    const image = event.target.closest("[data-feed-image]");

    if (!image || !feedList.contains(image)) {
      return;
    }

    openFeedLightbox(image.dataset.imageSrc || image.getAttribute("src"), image.getAttribute("alt"));
  });

  document.addEventListener("click", (event) => {
    const menuRoot = event.target.closest("[data-post-menu]");

    if (!menuRoot || !feedList.contains(menuRoot)) {
      closeAllPostMenus();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && hasOpenPostMenu()) {
      event.preventDefault();
      closeAllPostMenus();
      return;
    }

    if (event.key === "Escape" && isFeedLightboxOpen()) {
      event.preventDefault();
      closeFeedLightbox();
      return;
    }

    if (event.key === "Escape" && isComposerModalOpen()) {
      event.preventDefault();
      closeComposerModal();
    }
  });

  loadMoreButton.addEventListener("click", () => {
    loadPosts({append: true});
  });

  publishButton.addEventListener("click", submitPostForReview);

  setUploadType("photo");
  renderDashboardStats();
  syncFeedUi();
  loadPosts();
})();

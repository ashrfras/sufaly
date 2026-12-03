(function() {
  const postFeed = window.__SUFALY_POST_FEED__;
  const IMAGE_FILE_ACCEPT = "image/jpeg,image/jpg,image/png,image/webp,image/heic,image/heif,image/avif";
  const SUPPORTED_IMAGE_CONTENT_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/avif"
  ]);
  const uploadConfigs = {
    photo: {
      accept: IMAGE_FILE_ACCEPT,
      multiple: false,
      minFiles: 1,
      maxFiles: 1,
      title: "Upload a photo",
      description: "JPG, PNG, WEBP, HEIC, HEIF, or AVIF. GIF is not supported.",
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
      accept: IMAGE_FILE_ACCEPT,
      multiple: true,
      minFiles: 2,
      maxFiles: 10,
      title: "Upload a carousel",
      description: "Select 2 to 10 JPG, PNG, WEBP, HEIC, HEIF, or AVIF images. GIF is not supported.",
      postLabel: "Carousel"
    }
  };

  const uploadTypeButtons = Array.from(document.querySelectorAll(".upload-type-btn"));
  const composerTrigger = document.getElementById("composer-trigger");
  const backToTopButton = document.getElementById("back-to-top");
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
  const feedLoadingIndicator = document.getElementById("feed-loading-indicator");
  const loadMoreButton = document.getElementById("load-more-posts");
  const feedLightbox = document.getElementById("feed-lightbox");
  const feedLightboxClose = document.getElementById("feed-lightbox-close");
  const feedLightboxImage = document.getElementById("feed-lightbox-image");
  const totalEarningsAmount = document.getElementById("dashboard-total-earnings");
  const likesEarningsAmount = document.getElementById("dashboard-likes-earnings");
  const tipsEarningsAmount = document.getElementById("dashboard-tips-earnings");
  const pageLoader =
    window.__SUFALY_PAGE_LOADER__ &&
    typeof window.__SUFALY_PAGE_LOADER__.complete === "function" ?
      window.__SUFALY_PAGE_LOADER__ :
      null;

  if (
    !postFeed ||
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
    !feedLoadingIndicator ||
    !loadMoreButton ||
    !feedLightbox ||
    !feedLightboxClose ||
    !feedLightboxImage
  ) {
    return;
  }

  const {createPostCard, escapeHtml} = postFeed;

  const POSTS_PAGE_SIZE = 6;
  const publishButtonDefaultText = publishButton.textContent.trim();
  const loadMoreButtonDefaultText = loadMoreButton.textContent.trim();
  const supportsAutoPagination = "IntersectionObserver" in window;
  const loadMoreSentinel = document.createElement("div");
  const requestedPostId = getRequestedPostId();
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
  let hasHandledRequestedPost = false;
  let postFocusResetTimer = 0;
  let loadMoreObserver = null;
  let autoLoadMoreTimer = 0;
  const deletingPostIds = new Set();
  const dashboardStats = {
    totalEarnings: 0,
    likes: 0,
    tips: 0
  };

  function getLoginUrl() {
    return "/login?next=" + encodeURIComponent(window.location.pathname || "/dashboard");
  }

  function getRequestedPostId() {
    const searchParams = new URLSearchParams(window.location.search);
    const postId = (searchParams.get("post_id") || "").trim();

    if (postId.length < 6 || postId.length > 160) {
      return "";
    }

    return postId;
  }

  function clearRequestedPostIdFromUrl() {
    try {
      const url = new URL(window.location.href);

      if (!url.searchParams.has("post_id")) {
        return;
      }

      url.searchParams.delete("post_id");
      const nextPath =
        url.pathname +
        (url.searchParams.toString() ? "?" + url.searchParams.toString() : "") +
        url.hash;

      window.history.replaceState(window.history.state, "", nextPath);
    } catch (error) {
      console.warn("Unable to clear requested post id from the URL", error);
    }
  }

  function getFeedArticleByPostId(postId) {
    return Array.from(feedList.querySelectorAll("article[data-post-id]")).find((article) => (
      article.dataset.postId === postId
    )) || null;
  }

  function focusFeedArticle(article) {
    if (!article) {
      return;
    }

    if (postFocusResetTimer) {
      window.clearTimeout(postFocusResetTimer);
      postFocusResetTimer = 0;
    }

    article.classList.remove("post-focus-target");
    void article.offsetWidth;
    article.classList.add("post-focus-target");
    article.setAttribute("tabindex", "-1");

    try {
      article.focus({preventScroll: true});
    } catch (error) {
      article.focus();
    }

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    article.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center"
    });

    postFocusResetTimer = window.setTimeout(() => {
      article.classList.remove("post-focus-target");
    }, 2600);
  }

  function scheduleFeedArticleFocus(article) {
    if (!article) {
      return;
    }

    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          focusFeedArticle(article);
        });
      });
      return;
    }

    window.setTimeout(() => {
      focusFeedArticle(article);
    }, 32);
  }

  async function focusRequestedPostFromUrl() {
    if (!requestedPostId || hasHandledRequestedPost) {
      return;
    }

    hasHandledRequestedPost = true;

    let article = getFeedArticleByPostId(requestedPostId);

    while (!article && hasMorePosts && !hasFeedError) {
      const previousCursor = nextPostsCursor;

      await loadPosts({append: true});
      article = getFeedArticleByPostId(requestedPostId);

      if (!article && previousCursor === nextPostsCursor) {
        break;
      }
    }

    if (article) {
      scheduleFeedArticleFocus(article);
      clearRequestedPostIdFromUrl();
      return;
    }

    if (!hasFeedError) {
      setFeedStatus(
        "We couldn't find the post linked from that notification. It may have been deleted.",
        "error"
      );
      clearRequestedPostIdFromUrl();
    }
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

  function normalizeAmount(value) {
    const parsedValue = Number(value);

    if (!Number.isFinite(parsedValue) || parsedValue < 0) {
      return 0;
    }

    return Math.round(parsedValue * 100) / 100;
  }

  function formatCurrency(value) {
    const amount = normalizeAmount(value);

    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(amount);
  }

  function renderDashboardStats() {
    if (totalEarningsAmount) {
      totalEarningsAmount.textContent = formatCurrency(dashboardStats.totalEarnings);
    }

    if (likesEarningsAmount) {
      likesEarningsAmount.textContent = formatCurrency(dashboardStats.likes);
    }

    if (tipsEarningsAmount) {
      tipsEarningsAmount.textContent = formatCurrency(dashboardStats.tips);
    }
  }

  function applyDashboardStats(stats) {
    if (!stats || typeof stats !== "object") {
      renderDashboardStats();
      return;
    }

    dashboardStats.totalEarnings = normalizeAmount(stats.total_earnings);
    dashboardStats.likes = normalizeAmount(stats.likes);
    dashboardStats.tips = normalizeAmount(stats.tips);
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
    const showLoadMoreButton = hasPosts && hasMorePosts && (!supportsAutoPagination || hasFeedError);
    const showFeedLoadingIndicator = isFeedLoading && (hasPosts || hasLoadedFeed);

    feedEmptyState.classList.toggle("hidden", !showEmptyState);
    feedLoadingIndicator.classList.toggle("hidden", !showFeedLoadingIndicator);
    feedLoadingIndicator.classList.toggle("flex", showFeedLoadingIndicator);
    loadMoreButton.classList.toggle("hidden", !showLoadMoreButton);
    loadMoreButton.disabled = isFeedLoading;
    loadMoreButton.textContent = isFeedLoading ? "Loading..." : loadMoreButtonDefaultText;
    loadMoreSentinel.classList.toggle("hidden", !(supportsAutoPagination && hasPosts && hasMorePosts));
  }

  function shouldAutoLoadMorePosts() {
    return (
      supportsAutoPagination &&
      hasLoadedFeed &&
      hasMorePosts &&
      !hasFeedError &&
      !isFeedLoading &&
      feedList.children.length > 0
    );
  }

  function isLoadMoreSentinelNearViewport() {
    const sentinelBounds = loadMoreSentinel.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;

    return sentinelBounds.top <= viewportHeight + 600 && sentinelBounds.bottom >= -100;
  }

  function queueAutoLoadMorePosts() {
    if (
      autoLoadMoreTimer ||
      !shouldAutoLoadMorePosts() ||
      !isLoadMoreSentinelNearViewport()
    ) {
      return;
    }

    autoLoadMoreTimer = window.setTimeout(() => {
      autoLoadMoreTimer = 0;

      if (shouldAutoLoadMorePosts() && isLoadMoreSentinelNearViewport()) {
        loadPosts({append: true});
      }
    }, 80);
  }

  function setupAutoPostLoading() {
    loadMoreSentinel.setAttribute("aria-hidden", "true");
    loadMoreSentinel.className = "hidden";
    loadMoreSentinel.style.cssText = "height:1px;width:100%;";
    loadMoreButton.parentElement.appendChild(loadMoreSentinel);

    if (!supportsAutoPagination) {
      return;
    }

    loadMoreObserver = new IntersectionObserver((entries) => {
      const isVisible = entries.some((entry) => entry.isIntersecting);

      if (isVisible) {
        queueAutoLoadMorePosts();
      }
    }, {
      root: null,
      rootMargin: "600px 0px",
      threshold: 0
    });
    loadMoreObserver.observe(loadMoreSentinel);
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

    publishButton.textContent = submitting ? "Publishing..." : publishButtonDefaultText;
  }

  function clearSelectedFiles(options) {
    selectedFiles = [];
    mediaInput.value = "";
    mediaPreview.innerHTML = "";
    selectedFilesPanel.classList.add("hidden");
    revokePreviewUrls();

    if (!options || !options.keepStatus) {
      setStatus("Choose your media, then publish your post.");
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
    const supportedFiles = currentUploadType === "video" ?
      items.filter((file) => file.type.startsWith("video/")) :
      items.filter((file) => SUPPORTED_IMAGE_CONTENT_TYPES.has((file.type || "").toLowerCase()));

    return {
      files: supportedFiles.slice(0, config.maxFiles),
      unsupportedCount: Math.max(0, items.length - supportedFiles.length),
      overflowCount: Math.max(0, supportedFiles.length - config.maxFiles)
    };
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
      const safeFileName = escapeHtml(file.name);
      const itemLabel = currentUploadType === "carousel" ? "Slide " + (index + 1) : "Item " + (index + 1);

      let mediaMarkup = "";

      if (file.type.startsWith("video/")) {
        mediaMarkup =
          '<video src="' +
          previewUrl +
          '" class="preview-media preview-media-video" controls preload="metadata" playsinline></video>';
      } else {
        mediaMarkup =
          '<img src="' +
          previewUrl +
          '" alt="' +
          safeFileName +
          '" class="preview-media" />';
      }

      previewTile.innerHTML = [
        '<div class="preview-media-shell">',
        '<div class="preview-badge">' + itemLabel + "</div>",
        mediaMarkup,
        "</div>",
        '<div class="min-w-0">',
        '<div class="preview-title text-sm font-medium" title="' + safeFileName + '">' + safeFileName + "</div>",
        '<div class="mt-1 text-xs uppercase tracking-[0.14em] muted">' + formatFileSize(file.size) + "</div>",
        "</div>"
      ].join("");

      mediaPreview.appendChild(previewTile);
    });
  }

  function updateSelectedFiles(fileList) {
    const validation = getValidFiles(fileList);
    const validFiles = validation.files;
    const config = uploadConfigs[currentUploadType];

    if (!validFiles.length) {
      clearSelectedFiles({keepStatus: true});
      setStatus(
        currentUploadType === "video" ?
          "Choose a valid file for this post type before publishing." :
          "Choose a JPG, PNG, WEBP, HEIC, HEIF, or AVIF image. GIF is not supported.",
        "error"
      );
      return;
    }

    selectedFiles = validFiles;
    renderSelectedFiles();

    if (validFiles.length < config.minFiles) {
      setStatus("Carousel posts need at least two supported images.", "error");
      return;
    }

    if (validation.unsupportedCount > 0 && currentUploadType !== "video") {
      setStatus(
        validation.unsupportedCount +
          " unsupported file" +
          (validation.unsupportedCount > 1 ? "s were" : " was") +
          " skipped. GIF is not supported.",
        "muted"
      );
      return;
    }

    if (validation.overflowCount > 0) {
      setStatus(
        "Only the first " + config.maxFiles + " file" + (config.maxFiles > 1 ? "s were" : " was") + " kept.",
        "muted"
      );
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

  function createPostElement(post) {
    const article = createPostCard(post, {
      fallbackModel: window.__SUFALY_MODEL__ || {},
      showActions: true
    });

    if (!article) {
      return null;
    }

    article.__postData = post;
    return article;
  }

  function prependPostToFeed(post) {
    const postElement = createPostElement(post);

    if (!postElement) {
      return null;
    }

    hasLoadedFeed = true;
    hasFeedError = false;
    feedList.prepend(postElement);
    setFeedStatus("", "muted");
    syncFeedUi();
    return postElement;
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
      queueAutoLoadMorePosts();

      if (pageLoader) {
        pageLoader.complete("feed");
      }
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

  async function publishPost() {
    const config = uploadConfigs[currentUploadType];

    if (isSubmitting) {
      return;
    }

    if (!selectedFiles.length) {
      setStatus("Choose media before publishing your post.", "error");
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

      setStatus("Saving and publishing your post...", "muted");
      const result = await finalizePost(prepared);

      postText.value = "";
      clearSelectedFiles({keepStatus: true});
      const publishedPostElement = prependPostToFeed({
        ...result.post,
        created_at: new Date().toISOString()
      });

      setStatus(result.message || "Your post has been published.", "success");
      setFeedStatus(result.message || "Your post has been published.", "success");
      setSubmittingState(false);
      publishButton.blur();
      closeComposerModal();

      if (publishedPostElement) {
        scheduleFeedArticleFocus(publishedPostElement);
      }

      return;
    } catch (error) {
      if (error && error.status === 401) {
        document.body.classList.remove("composer-modal-open");
        window.location.assign(getLoginUrl());
        return;
      }

      setStatus(
        error && error.message ? error.message : "Unable to publish the post right now.",
        "error"
      );
    } finally {
      if (isSubmitting) {
        setSubmittingState(false);
      }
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

  if (backToTopButton) {
    const updateBackToTopVisibility = () => {
      backToTopButton.hidden = window.scrollY <= 240;
    };

    window.addEventListener("scroll", updateBackToTopVisibility, {passive: true});
    updateBackToTopVisibility();

    backToTopButton.addEventListener("click", (event) => {
      if (event.detail === 0) {
        composerTrigger.focus({preventScroll: true});
      }

      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({top: 0, behavior: prefersReducedMotion ? "auto" : "smooth"});
    });
  }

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

  publishButton.addEventListener("click", publishPost);

  setUploadType("photo");
  renderDashboardStats();
  setupAutoPostLoading();
  syncFeedUi();
  async function initializeDashboard() {
    await loadPosts();
    await focusRequestedPostFromUrl();
  }

  initializeDashboard();
})();

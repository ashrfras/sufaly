(function() {
  const postFeed = window.__SUFALY_POST_FEED__;
  const feedList = document.getElementById("feed-list");
  const feedStatus = document.getElementById("feed-status");
  const feedEmptyState = document.getElementById("feed-empty");
  const feedLoadingIndicator = document.getElementById("feed-loading-indicator");
  const loadMoreButton = document.getElementById("load-more-posts");
  const feedLightbox = document.getElementById("feed-lightbox");
  const feedLightboxClose = document.getElementById("feed-lightbox-close");
  const feedLightboxImage = document.getElementById("feed-lightbox-image");
  const tipModal = document.getElementById("tip-modal");
  const tipModalClose = document.getElementById("tip-modal-close");
  const tipCancelButton = document.getElementById("tip-cancel");
  const tipForm = document.getElementById("tip-form");
  const tipPostIdInput = document.getElementById("tip-post-id");
  const tipAmountInput = document.getElementById("tip-amount");
  const tipSubmitButton = document.getElementById("tip-submit");
  const tipStatus = document.getElementById("tip-status");
  const reportContentModal = document.getElementById("report-content-modal");
  const reportContentModalClose = document.getElementById("report-content-modal-close");
  const reportContentCancelButton = document.getElementById("report-content-cancel");
  const reportContentForm = document.getElementById("report-content-form");
  const reportContentPostIdInput = document.getElementById("report-content-post-id");
  const reportContentMessageInput = document.getElementById("report-content-message");
  const reportContentSubmitButton = document.getElementById("report-content-submit");
  const reportContentStatus = document.getElementById("report-content-status");

  if (
    !postFeed ||
    !feedList ||
    !feedStatus ||
    !feedEmptyState ||
    !feedLoadingIndicator ||
    !loadMoreButton ||
    !feedLightbox ||
    !feedLightboxClose ||
    !feedLightboxImage ||
    !tipModal ||
    !tipModalClose ||
    !tipCancelButton ||
    !tipForm ||
    !tipPostIdInput ||
    !tipAmountInput ||
    !tipSubmitButton ||
    !tipStatus ||
    !reportContentModal ||
    !reportContentModalClose ||
    !reportContentCancelButton ||
    !reportContentForm ||
    !reportContentPostIdInput ||
    !reportContentMessageInput ||
    !reportContentSubmitButton ||
    !reportContentStatus
  ) {
    return;
  }

  const {calculatePostEarningsAmount: sharedCalculatePostEarningsAmount, createPostCard} = postFeed;
  const POSTS_PAGE_SIZE = 6;
  const POST_LIKE_EARNING_RATE = 0.1;
  const loadMoreButtonDefaultText = loadMoreButton.textContent.trim();
  const tipSubmitButtonDefaultText = tipSubmitButton.textContent.trim();
  const reportContentSubmitButtonDefaultText = reportContentSubmitButton.textContent.trim();
  const supportsAutoPagination = "IntersectionObserver" in window;
  const loadMoreSentinel = document.createElement("div");
  const currencyFormatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const likingPostIds = new Set();
  let isFeedLoading = false;
  let hasLoadedFeed = false;
  let hasFeedError = false;
  let hasMorePosts = false;
  let nextPostsCursor = "";
  let hasBootstrappedFeed = false;
  let loadMoreObserver = null;
  let autoLoadMoreTimer = 0;
  let isTipSubmitting = false;
  let isReportContentSubmitting = false;
  let activeTipArticle = null;
  let activeTipTrigger = null;
  let activeReportContentArticle = null;
  let activeReportContentTrigger = null;

  function getLoginUrl() {
    return "/login?next=" + encodeURIComponent(window.location.pathname || "/admin");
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

  async function fetchPostsPage(cursor) {
    const params = new URLSearchParams({
      limit: String(POSTS_PAGE_SIZE)
    });

    if (cursor) {
      params.set("cursor", cursor);
    }

    return apiRequest("/api/posts/admin-list?" + params.toString());
  }

  async function requestPostLike(postId) {
    return apiRequest("/api/posts/admin-like", {
      method: "POST",
      body: JSON.stringify({
        post_id: postId
      })
    });
  }

  async function requestPostTip(postId, amount) {
    return apiRequest("/api/posts/admin-tip", {
      method: "POST",
      body: JSON.stringify({
        post_id: postId,
        amount
      })
    });
  }

  async function requestReportContent(postId, message) {
    return apiRequest("/api/posts/admin-report-content", {
      method: "POST",
      body: JSON.stringify({
        post_id: postId,
        message
      })
    });
  }

  function formatCount(value) {
    const parsedValue = Number(value);

    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      return "0";
    }

    return Math.round(parsedValue).toLocaleString("en-US");
  }

  function formatCurrency(value) {
    const parsedValue = Number(value);

    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      return currencyFormatter.format(0);
    }

    return currencyFormatter.format(Math.round(parsedValue * 100) / 100);
  }

  function calculatePostEarningsAmount(likeCount, tipsAmount) {
    if (typeof sharedCalculatePostEarningsAmount === "function") {
      return sharedCalculatePostEarningsAmount(likeCount, tipsAmount);
    }

    const normalizedLikeCount = Math.max(0, Math.round(Number(likeCount) || 0));
    const normalizedTipsAmount = Math.max(0, Math.round((Number(tipsAmount) || 0) * 100) / 100);

    return Math.round((normalizedTipsAmount + (normalizedLikeCount * POST_LIKE_EARNING_RATE)) * 100) / 100;
  }

  function buildAdminOriginalDownloadUrl(postId, mediaIndex) {
    const params = new URLSearchParams({
      post_id: postId,
      media_index: String(mediaIndex)
    });

    return "/api/posts/admin-download-original?" + params.toString();
  }

  function buildOriginalDownloadMenuItems(post) {
    if (!post || typeof post.id !== "string" || !post.id.trim()) {
      return [];
    }

    const mediaItems = Array.isArray(post.media) ? post.media : [];
    const originalMediaItems = mediaItems.reduce((items, mediaItem, mediaIndex) => {
      if (!mediaItem || mediaItem.original_available !== true) {
        return items;
      }

      items.push({
        mediaIndex,
        originalName:
          typeof mediaItem.original_name === "string" && mediaItem.original_name.trim() ?
            mediaItem.original_name.trim() :
            ""
      });

      return items;
    }, []);

    const downloadMenuItems = originalMediaItems.reduce((items, item, index) => {
      const mediaItem = mediaItems[item.mediaIndex] || {};
      const isImage = typeof mediaItem.content_type === "string" && mediaItem.content_type.startsWith("image/");

      if (isImage) {
        items.push({
          kind: "download-webp",
          label: originalMediaItems.length > 1 ? "Download webp " + String(index + 1) : "Download webp",
          mediaIndex: item.mediaIndex
        });
      }

      items.push({
        label:
          originalMediaItems.length > 1 ?
            "Download original " + String(index + 1) :
            "Download original",
        href: buildAdminOriginalDownloadUrl(post.id.trim(), item.mediaIndex),
        downloadName: item.originalName
      });

      return items;
    }, []);

    return downloadMenuItems.concat({
      kind: "report",
      label: "Report content",
      className: "text-amber-200"
    });
  }

  function createWebpLoadingOverlay() {
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-live", "polite");
    overlay.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:150",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "background:rgba(9,8,12,.72)",
      "backdrop-filter:blur(10px)"
    ].join(";");
    overlay.innerHTML = [
      '<div class="panel rounded-[24px] px-7 py-6 flex flex-col items-center gap-4 shadow-2xl">',
      '<div class="feed-loading-dot" aria-hidden="true"></div>',
      '<p class="soft text-sm font-medium">Preparing optimized webp...</p>',
      '<p class="muted text-xs">This may take a few seconds.</p>',
      "</div>"
    ].join("");
    document.body.appendChild(overlay);
    return overlay;
  }

  async function downloadSocialWebp(postId, mediaIndex, triggerButton) {
    const watermarkUrl = window.prompt("Enter the watermark URL to place on the image:");

    if (watermarkUrl === null) {
      return;
    }

    const normalizedUrl = watermarkUrl.trim();

    if (!normalizedUrl) {
      setFeedStatus("Enter a watermark URL.", "error");
      return;
    }

    setFeedStatus("Preparing optimized webp...", "muted");
    const loadingOverlay = createWebpLoadingOverlay();

    if (triggerButton) {
      triggerButton.disabled = true;
      triggerButton.setAttribute("aria-busy", "true");
    }

    try {
      const response = await fetch("/api/posts/admin-download-webp", {
        method: "POST",
        credentials: "include",
        headers: {"Content-Type": "application/json", "Accept": "image/webp, application/json"},
        body: JSON.stringify({post_id: postId, media_index: mediaIndex, watermark_url: normalizedUrl})
      });

      if (!response.ok) {
        const payload = await parseJson(response);
        const error = new Error(payload.error || "Unable to prepare the webp image.");
        error.status = response.status;
        throw error;
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const nameMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      const fileName = nameMatch ? decodeURIComponent(nameMatch[1]) : "social-image.webp";
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setFeedStatus("Webp downloaded.", "success");
    } catch (error) {
      if (error && (error.status === 401 || error.status === 403)) {
        window.location.assign(getLoginUrl());
        return;
      }
      setFeedStatus(error && error.message ? error.message : "Unable to prepare the webp image.", "error");
    } finally {
      loadingOverlay.remove();

      if (triggerButton) {
        triggerButton.disabled = false;
        triggerButton.removeAttribute("aria-busy");
      }
    }
  }

  function setTipStatus(message, tone) {
    tipStatus.textContent = message || "";
    tipStatus.classList.remove("text-red-300", "gold", "muted");

    if (tone === "error") {
      tipStatus.classList.add("text-red-300");
      return;
    }

    if (tone === "success") {
      tipStatus.classList.add("gold");
      return;
    }

    tipStatus.classList.add("muted");
  }

  function setReportContentStatus(message, tone) {
    reportContentStatus.textContent = message || "";
    reportContentStatus.classList.remove("text-red-300", "gold", "muted");

    if (tone === "error") {
      reportContentStatus.classList.add("text-red-300");
      return;
    }

    if (tone === "success") {
      reportContentStatus.classList.add("gold");
      return;
    }

    reportContentStatus.classList.add("muted");
  }

  function isTipModalOpen() {
    return tipModal.dataset.open === "true";
  }

  function isReportContentModalOpen() {
    return reportContentModal.dataset.open === "true";
  }

  function setTipSubmitState(isBusy) {
    isTipSubmitting = isBusy;
    tipSubmitButton.disabled = isBusy;
    tipCancelButton.disabled = isBusy;
    tipModalClose.disabled = isBusy;
    tipAmountInput.disabled = isBusy;
    tipPostIdInput.disabled = isBusy;
    tipSubmitButton.textContent = isBusy ? "Saving..." : tipSubmitButtonDefaultText;
  }

  function setReportContentSubmitState(isBusy) {
    isReportContentSubmitting = isBusy;
    reportContentSubmitButton.disabled = isBusy;
    reportContentCancelButton.disabled = isBusy;
    reportContentModalClose.disabled = isBusy;
    reportContentMessageInput.disabled = isBusy;
    reportContentPostIdInput.disabled = isBusy;
    reportContentSubmitButton.textContent = isBusy ? "Saving..." : reportContentSubmitButtonDefaultText;
  }

  function openTipModal(postId, article, triggerButton) {
    if (!postId || !article || isTipSubmitting) {
      return;
    }

    activeTipArticle = article;
    activeTipTrigger = triggerButton instanceof HTMLElement ? triggerButton : null;
    tipPostIdInput.value = postId;
    tipAmountInput.value = "";
    setTipStatus("", "muted");
    tipModal.dataset.open = "true";
    tipModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("tip-modal-open");

    window.setTimeout(() => {
      tipAmountInput.focus();
      tipAmountInput.select();
    }, 40);
  }

  function openReportContentModal(postId, article, triggerButton) {
    if (!postId || !article || isReportContentSubmitting) {
      return;
    }

    const postData = getArticlePostData(article);
    const currentMessage =
      typeof postData.content_report_text === "string" ? postData.content_report_text.trim() : "";

    activeReportContentArticle = article;
    activeReportContentTrigger = triggerButton instanceof HTMLElement ? triggerButton : null;
    reportContentPostIdInput.value = postId;
    reportContentMessageInput.value = currentMessage ||
      "This content is unavailable because it may infringe copyright.";
    setReportContentStatus("", "muted");
    reportContentModal.dataset.open = "true";
    reportContentModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("tip-modal-open");

    window.setTimeout(() => {
      reportContentMessageInput.focus();
      reportContentMessageInput.select();
    }, 40);
  }

  function closeTipModal(options) {
    if (!isTipModalOpen() || isTipSubmitting) {
      return;
    }

    const shouldRestoreFocus = !options || options.restoreFocus !== false;
    const previousTrigger = activeTipTrigger;

    tipModal.dataset.open = "false";
    tipModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("tip-modal-open");
    tipPostIdInput.value = "";
    tipAmountInput.value = "";
    setTipStatus("", "muted");
    activeTipArticle = null;
    activeTipTrigger = null;

    if (shouldRestoreFocus && previousTrigger && typeof previousTrigger.focus === "function") {
      previousTrigger.focus();
    }
  }

  function closeReportContentModal(options) {
    if (!isReportContentModalOpen() || isReportContentSubmitting) {
      return;
    }

    const shouldRestoreFocus = !options || options.restoreFocus !== false;
    const previousTrigger = activeReportContentTrigger;

    reportContentModal.dataset.open = "false";
    reportContentModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("tip-modal-open");
    reportContentPostIdInput.value = "";
    reportContentMessageInput.value = "";
    setReportContentStatus("", "muted");
    activeReportContentArticle = null;
    activeReportContentTrigger = null;

    if (shouldRestoreFocus && previousTrigger && typeof previousTrigger.focus === "function") {
      previousTrigger.focus();
    }
  }

  function parseTipAmount(rawValue) {
    const normalizedValue =
      typeof rawValue === "string" ? rawValue.trim().replace(/,/g, "") : "";

    if (!normalizedValue) {
      throw new Error("Enter a tip amount.");
    }

    if (!/^\d+(\.\d{1,2})?$/.test(normalizedValue)) {
      throw new Error("Tip amount must be a valid number with up to 2 decimals.");
    }

    const parsedValue = Number(normalizedValue);

    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      throw new Error("Tip amount must be greater than zero.");
    }

    return Math.round(parsedValue * 100) / 100;
  }

  function createPostElement(post) {
    const article = createPostCard(post, {
      enableAdminLikes: true,
      enableAdminTips: true,
      menuItems: buildOriginalDownloadMenuItems(post)
    });

    if (!article) {
      return null;
    }

    article.__postData = post;
    return article;
  }

  function setLikeButtonBusy(article, isBusy) {
    if (!article) {
      return;
    }

    const likeButton = article.querySelector("[data-admin-post-like]");

    if (!likeButton) {
      return;
    }

    likeButton.disabled = isBusy;
    likeButton.setAttribute("aria-busy", isBusy ? "true" : "false");
  }

  function setTipButtonBusy(article, isBusy) {
    if (!article) {
      return;
    }

    const tipButton = article.querySelector("[data-admin-post-tip]");

    if (!tipButton) {
      return;
    }

    tipButton.disabled = isBusy;
    tipButton.setAttribute("aria-busy", isBusy ? "true" : "false");
  }

  function getArticlePostData(article) {
    if (!article.__postData || typeof article.__postData !== "object") {
      article.__postData = {};
    }

    return article.__postData;
  }

  function replaceArticlePostData(article, nextPostData) {
    if (!article || !nextPostData || typeof nextPostData !== "object") {
      return;
    }

    const nextArticle = createPostElement(nextPostData);

    if (!nextArticle || !article.parentElement) {
      return;
    }

    article.parentElement.replaceChild(nextArticle, article);
  }

  function applyUpdatedEarningsAmount(article, nextEarningsAmount) {
    if (!article) {
      return;
    }

    const earningsAmountNode = article.querySelector("[data-post-earnings-amount]");

    if (earningsAmountNode) {
      earningsAmountNode.textContent = formatCurrency(nextEarningsAmount);
    }

    getArticlePostData(article).earnings_amount = nextEarningsAmount;
  }

  function syncArticleEarningsAmount(article) {
    if (!article) {
      return;
    }

    const postData = getArticlePostData(article);
    const nextLikeCount = Number(postData.likes_count);
    const nextTipsAmount = Number(postData.tips_amount);

    applyUpdatedEarningsAmount(
      article,
      calculatePostEarningsAmount(
        Number.isFinite(nextLikeCount) ? nextLikeCount : 0,
        Number.isFinite(nextTipsAmount) ? nextTipsAmount : 0
      )
    );
  }

  function applyUpdatedLikeCount(article, nextLikeCount) {
    if (!article) {
      return;
    }

    const likeCountNode = article.querySelector("[data-post-like-count]");

    if (likeCountNode) {
      likeCountNode.textContent = formatCount(nextLikeCount);
    }

    const postData = getArticlePostData(article);
    postData.likes_count = nextLikeCount;
    syncArticleEarningsAmount(article);
  }

  function applyUpdatedTipsAmount(article, nextTipsAmount) {
    if (!article) {
      return;
    }

    const tipsAmountNode = article.querySelector("[data-post-tips-amount]");

    if (tipsAmountNode) {
      tipsAmountNode.textContent = formatCurrency(nextTipsAmount);
    }

    getArticlePostData(article).tips_amount = nextTipsAmount;
    syncArticleEarningsAmount(article);
  }

  async function likeFeedPost(postId, article) {
    if (!postId || !article || likingPostIds.has(postId)) {
      return;
    }

    likingPostIds.add(postId);
    setLikeButtonBusy(article, true);

    try {
      const result = await requestPostLike(postId);
      const nextLikeCount = Number(result.likes_count);

      applyUpdatedLikeCount(article, Number.isFinite(nextLikeCount) ? nextLikeCount : 0);
      setFeedStatus("", "muted");
    } catch (error) {
      if (error && (error.status === 401 || error.status === 403)) {
        window.location.assign(getLoginUrl());
        return;
      }

      setFeedStatus(
        error && error.message ? error.message : "Unable to like this post right now.",
        "error"
      );
    } finally {
      likingPostIds.delete(postId);
      setLikeButtonBusy(article, false);
    }
  }

  async function submitTip(event) {
    event.preventDefault();

    if (isTipSubmitting) {
      return;
    }

    const postId = tipPostIdInput.value.trim();
    const targetArticle = activeTipArticle;

    if (!postId || !targetArticle) {
      setTipStatus("Choose a post before saving a tip.", "error");
      return;
    }

    let tipAmount;

    try {
      tipAmount = parseTipAmount(tipAmountInput.value);
    } catch (error) {
      setTipStatus(error && error.message ? error.message : "Enter a valid tip amount.", "error");
      tipAmountInput.focus();
      tipAmountInput.select();
      return;
    }

    let shouldCloseModal = false;

    setTipStatus("Saving tip...", "muted");
    setTipSubmitState(true);
    setTipButtonBusy(targetArticle, true);

    try {
      const result = await requestPostTip(postId, tipAmount);
      const nextTipsAmount = Number(result.tips_amount);

      applyUpdatedTipsAmount(targetArticle, Number.isFinite(nextTipsAmount) ? nextTipsAmount : 0);
      setFeedStatus("", "muted");
      shouldCloseModal = true;
    } catch (error) {
      if (error && (error.status === 401 || error.status === 403)) {
        window.location.assign(getLoginUrl());
        return;
      }

      setTipStatus(
        error && error.message ? error.message : "Unable to save this tip right now.",
        "error"
      );
    } finally {
      setTipSubmitState(false);
      setTipButtonBusy(targetArticle, false);

      if (shouldCloseModal) {
        closeTipModal();
      }
    }
  }

  function parseReportContentMessage(rawValue) {
    const normalizedValue = typeof rawValue === "string" ? rawValue.trim() : "";

    if (!normalizedValue) {
      throw new Error("Enter the message to show instead of the content.");
    }

    if (normalizedValue.length < 6) {
      throw new Error("Report message must be at least 6 characters.");
    }

    if (normalizedValue.length > 1200) {
      throw new Error("Report message must be 1200 characters or less.");
    }

    return normalizedValue;
  }

  async function submitReportContent(event) {
    event.preventDefault();

    if (isReportContentSubmitting) {
      return;
    }

    const postId = reportContentPostIdInput.value.trim();
    const targetArticle = activeReportContentArticle;

    if (!postId || !targetArticle) {
      setReportContentStatus("Choose a post before reporting content.", "error");
      return;
    }

    let reportMessage;

    try {
      reportMessage = parseReportContentMessage(reportContentMessageInput.value);
    } catch (error) {
      setReportContentStatus(
        error && error.message ? error.message : "Enter a valid report message.",
        "error"
      );
      reportContentMessageInput.focus();
      return;
    }

    let shouldCloseModal = false;

    setReportContentStatus("Saving report...", "muted");
    setReportContentSubmitState(true);

    try {
      const result = await requestReportContent(postId, reportMessage);
      const postData = getArticlePostData(targetArticle);

      postData.is_content_reported = true;
      postData.content_report_text = result.content_report_text || reportMessage;
      postData.likes_count = 0;
      postData.tips_amount = 0;
      postData.earnings_amount = 0;
      replaceArticlePostData(targetArticle, postData);
      setFeedStatus("Content report saved and post earnings were deducted.", "success");
      shouldCloseModal = true;
    } catch (error) {
      if (error && (error.status === 401 || error.status === 403)) {
        window.location.assign(getLoginUrl());
        return;
      }

      setReportContentStatus(
        error && error.message ? error.message : "Unable to report this content right now.",
        "error"
      );
    } finally {
      setReportContentSubmitState(false);

      if (shouldCloseModal) {
        closeReportContentModal({restoreFocus: false});
      }
    }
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
      if (error && (error.status === 401 || error.status === 403)) {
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
    }
  }

  function bootstrapFeed() {
    if (hasBootstrappedFeed) {
      return;
    }

    const currentModel = window.__SUFALY_MODEL__;

    if (!currentModel || currentModel.is_admin !== true) {
      return;
    }

    hasBootstrappedFeed = true;
    loadPosts();
  }

  document.addEventListener("sufaly:model-applied", bootstrapFeed);

  feedList.addEventListener("click", (event) => {
    const menuTrigger = event.target.closest("[data-post-menu-trigger]");

    if (menuTrigger && feedList.contains(menuTrigger)) {
      event.preventDefault();
      togglePostMenu(menuTrigger.closest("[data-post-menu]"));
      return;
    }

    const menuLink = event.target.closest("[data-post-menu-link]");

    if (menuLink && feedList.contains(menuLink)) {
      closeAllPostMenus();
      return;
    }

    const reportContentButton = event.target.closest("[data-admin-report-content]");

    const downloadWebpButton = event.target.closest("[data-admin-download-webp]");

    if (downloadWebpButton && feedList.contains(downloadWebpButton)) {
      event.preventDefault();
      closeAllPostMenus();
      downloadSocialWebp(
        downloadWebpButton.dataset.postId || "",
        Number.parseInt(downloadWebpButton.dataset.mediaIndex || "", 10),
        downloadWebpButton
      );
      return;
    }

    if (reportContentButton && feedList.contains(reportContentButton)) {
      event.preventDefault();
      closeAllPostMenus();
      openReportContentModal(
        reportContentButton.dataset.postId || "",
        reportContentButton.closest("article"),
        reportContentButton
      );
      return;
    }

    const likeButton = event.target.closest("[data-admin-post-like]");

    if (likeButton && feedList.contains(likeButton)) {
      event.preventDefault();
      likeFeedPost(likeButton.dataset.postId || "", likeButton.closest("article"));
      return;
    }

    const tipButton = event.target.closest("[data-admin-post-tip]");

    if (tipButton && feedList.contains(tipButton)) {
      event.preventDefault();
      openTipModal(tipButton.dataset.postId || "", tipButton.closest("article"), tipButton);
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

  feedLightboxClose.addEventListener("click", closeFeedLightbox);

  feedLightbox.addEventListener("click", (event) => {
    if (event.target === feedLightbox) {
      closeFeedLightbox();
    }
  });

  tipModalClose.addEventListener("click", () => {
    closeTipModal();
  });

  tipCancelButton.addEventListener("click", () => {
    closeTipModal();
  });

  reportContentModalClose.addEventListener("click", () => {
    closeReportContentModal();
  });

  reportContentCancelButton.addEventListener("click", () => {
    closeReportContentModal();
  });

  tipModal.addEventListener("click", (event) => {
    if (event.target === tipModal) {
      closeTipModal();
    }
  });

  reportContentModal.addEventListener("click", (event) => {
    if (event.target === reportContentModal) {
      closeReportContentModal();
    }
  });

  tipForm.addEventListener("submit", submitTip);
  reportContentForm.addEventListener("submit", submitReportContent);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (hasOpenPostMenu()) {
        event.preventDefault();
        closeAllPostMenus();
        return;
      }

      if (isTipModalOpen()) {
        closeTipModal();
        return;
      }

      if (isReportContentModalOpen()) {
        closeReportContentModal();
        return;
      }

      closeFeedLightbox();
    }
  });

  loadMoreButton.addEventListener("click", () => {
    loadPosts({append: true});
  });

  setupAutoPostLoading();
  syncFeedUi();
  bootstrapFeed();
})();

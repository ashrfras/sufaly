(function() {
  const postFeed = window.__SUFALY_POST_FEED__;
  const feedList = document.getElementById("feed-list");
  const feedStatus = document.getElementById("feed-status");
  const feedEmptyState = document.getElementById("feed-empty");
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

  if (
    !postFeed ||
    !feedList ||
    !feedStatus ||
    !feedEmptyState ||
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
    !tipStatus
  ) {
    return;
  }

  const {calculatePostEarningsAmount: sharedCalculatePostEarningsAmount, createPostCard} = postFeed;
  const POSTS_PAGE_SIZE = 6;
  const POST_LIKE_EARNING_RATE = 0.1;
  const loadMoreButtonDefaultText = loadMoreButton.textContent.trim();
  const tipSubmitButtonDefaultText = tipSubmitButton.textContent.trim();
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
  let isTipSubmitting = false;
  let activeTipArticle = null;
  let activeTipTrigger = null;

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
    const showLoadMoreButton = hasPosts && hasMorePosts;

    feedEmptyState.classList.toggle("hidden", !showEmptyState);
    loadMoreButton.classList.toggle("hidden", !showLoadMoreButton);
    loadMoreButton.disabled = isFeedLoading;
    loadMoreButton.textContent = isFeedLoading ? "Loading..." : loadMoreButtonDefaultText;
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

    return originalMediaItems.map((item, index) => {
      return {
        label:
          originalMediaItems.length > 1 ?
            "Download original " + String(index + 1) :
            "Download original",
        href: buildAdminOriginalDownloadUrl(post.id.trim(), item.mediaIndex),
        downloadName: item.originalName
      };
    });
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

  function isTipModalOpen() {
    return tipModal.dataset.open === "true";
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

  tipModal.addEventListener("click", (event) => {
    if (event.target === tipModal) {
      closeTipModal();
    }
  });

  tipForm.addEventListener("submit", submitTip);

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

      closeFeedLightbox();
    }
  });

  loadMoreButton.addEventListener("click", () => {
    loadPosts({append: true});
  });

  bootstrapFeed();
})();

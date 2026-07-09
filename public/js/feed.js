(function() {
  const postFeed = window.__SUFALY_POST_FEED__;
  const feedList = document.getElementById("feed-list");
  const feedStatus = document.getElementById("feed-status");
  const feedEmpty = document.getElementById("feed-empty");
  const loadMoreButton = document.getElementById("load-more-posts");
  const loadingIndicator = document.getElementById("feed-loading-indicator");
  const lightbox = document.getElementById("feed-lightbox");
  const lightboxImage = document.getElementById("feed-lightbox-image");
  const lightboxClose = document.getElementById("feed-lightbox-close");
  const pageLoader =
    window.__SUFALY_PAGE_LOADER__ &&
    typeof window.__SUFALY_PAGE_LOADER__.complete === "function" ?
      window.__SUFALY_PAGE_LOADER__ :
      null;

  if (!postFeed || !feedList || !feedStatus || !feedEmpty || !loadMoreButton || !loadingIndicator) {
    return;
  }

  const {createPostCard} = postFeed;
  const POSTS_PAGE_SIZE = 6;
  const supportsAutoPagination = "IntersectionObserver" in window;
  const loadMoreSentinel = document.createElement("div");
  let isFeedLoading = false;
  let hasLoadedFeed = false;
  let hasFeedError = false;
  let hasMorePosts = false;
  let nextPostsCursor = "";
  let loadMoreObserver = null;
  let autoLoadMoreTimer = 0;

  function getLoginUrl() {
    return "/login?next=" + encodeURIComponent(window.location.pathname || "/feed");
  }

  function setFeedStatus(message, tone) {
    feedStatus.textContent = message || "";
    feedStatus.classList.toggle("hidden", !message);
    feedStatus.classList.toggle("gold", tone === "success");
    feedStatus.classList.toggle("text-red-300", tone === "error");
    feedStatus.classList.toggle("muted", tone !== "error" && tone !== "success");
  }

  function syncFeedUi() {
    const hasPosts = feedList.children.length > 0;
    const showEmptyState = hasLoadedFeed && !isFeedLoading && !hasFeedError && !hasPosts;
    const showLoadMoreButton = hasPosts && hasMorePosts && (!supportsAutoPagination || hasFeedError);
    const showLoadingIndicator = isFeedLoading && (hasPosts || hasLoadedFeed);

    feedEmpty.classList.toggle("hidden", !showEmptyState);
    loadMoreButton.classList.toggle("hidden", !showLoadMoreButton);
    loadMoreButton.disabled = isFeedLoading;
    loadingIndicator.classList.toggle("hidden", !showLoadingIndicator);
    loadingIndicator.classList.toggle("flex", showLoadingIndicator);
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

  async function apiRequest(url) {
    const response = await fetch(url, {
      credentials: "include",
      headers: {
        "Accept": "application/json"
      }
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(payload.error || "Unable to load feed.");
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

    return apiRequest("/api/posts/feed?" + params.toString());
  }

  function createPostElement(post) {
    const article = createPostCard(post, {
      hideAuthor: true,
      hideMetrics: true
    });

    if (!article) {
      return null;
    }

    article.querySelectorAll("[data-feed-image]").forEach((image) => {
      image.classList.add("feed-image-trigger");
      image.setAttribute("role", "button");
      image.setAttribute("tabindex", "0");
      image.setAttribute("aria-label", "Open image");
    });

    return article;
  }

  function openLightbox(imageSrc, alt) {
    if (!lightbox || !lightboxImage || !imageSrc) {
      return;
    }

    lightboxImage.src = imageSrc;
    lightboxImage.alt = alt || "Post image";
    lightbox.dataset.open = "true";
    lightbox.setAttribute("aria-hidden", "false");
    document.body.classList.add("feed-lightbox-open");
  }

  function closeLightbox() {
    if (!lightbox || !lightboxImage) {
      return;
    }

    lightbox.dataset.open = "false";
    lightbox.setAttribute("aria-hidden", "true");
    document.body.classList.remove("feed-lightbox-open");
    lightboxImage.removeAttribute("src");
    lightboxImage.alt = "";
  }

  async function loadPosts(options) {
    const settings = options && typeof options === "object" ? options : {};
    const shouldAppend = settings.append === true;

    if (isFeedLoading) {
      return;
    }

    isFeedLoading = true;
    hasFeedError = false;
    syncFeedUi();

    if (!shouldAppend) {
      setFeedStatus("Loading feed...", "muted");
    }

    try {
      const result = await fetchPostsPage(shouldAppend ? nextPostsCursor : "");
      const posts = Array.isArray(result.posts) ? result.posts : [];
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

      const pagination = result.pagination && typeof result.pagination === "object" ? result.pagination : {};
      hasMorePosts = pagination.has_more === true;
      nextPostsCursor = typeof pagination.next_cursor === "string" ? pagination.next_cursor : "";
      hasLoadedFeed = true;
      setFeedStatus("", "muted");
    } catch (error) {
      hasFeedError = true;

      if (error && error.status === 401) {
        window.location.replace(getLoginUrl());
        return;
      }

      setFeedStatus(
        error && error.message ? error.message : "Unable to load feed right now.",
        "error"
      );
    } finally {
      isFeedLoading = false;

      if (pageLoader) {
        pageLoader.complete("feed");
      }

      syncFeedUi();
      queueAutoLoadMorePosts();
    }
  }

  document.addEventListener("sufaly:model-applied", () => {
    loadPosts();
  }, {once: true});

  feedList.addEventListener("click", (event) => {
    const image = event.target.closest("[data-feed-image]");

    if (!image) {
      return;
    }

    openLightbox(image.dataset.imageSrc || image.currentSrc || image.src, image.alt || "");
  });

  feedList.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    const image = event.target.closest("[data-feed-image]");

    if (!image) {
      return;
    }

    event.preventDefault();
    openLightbox(image.dataset.imageSrc || image.currentSrc || image.src, image.alt || "");
  });

  if (lightbox) {
    lightbox.addEventListener("click", (event) => {
      if (event.target === lightbox) {
        closeLightbox();
      }
    });
  }

  if (lightboxClose) {
    lightboxClose.addEventListener("click", closeLightbox);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && lightbox && lightbox.dataset.open === "true") {
      closeLightbox();
    }
  });

  loadMoreButton.addEventListener("click", () => {
    loadPosts({append: true});
  });

  setupAutoPostLoading();
  syncFeedUi();
})();

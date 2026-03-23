(function() {
  const postFeed = window.__SUFALY_POST_FEED__;
  const feedList = document.getElementById("feed-list");
  const feedStatus = document.getElementById("feed-status");
  const feedEmptyState = document.getElementById("feed-empty");
  const loadMoreButton = document.getElementById("load-more-posts");
  const feedLightbox = document.getElementById("feed-lightbox");
  const feedLightboxClose = document.getElementById("feed-lightbox-close");
  const feedLightboxImage = document.getElementById("feed-lightbox-image");

  if (
    !postFeed ||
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

  const {createPostCard} = postFeed;
  const POSTS_PAGE_SIZE = 6;
  const loadMoreButtonDefaultText = loadMoreButton.textContent.trim();
  let isFeedLoading = false;
  let hasLoadedFeed = false;
  let hasFeedError = false;
  let hasMorePosts = false;
  let nextPostsCursor = "";
  let hasBootstrappedFeed = false;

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

  function createPostElement(post) {
    const article = createPostCard(post);

    if (!article) {
      return null;
    }

    article.__postData = post;
    return article;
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
    const image = event.target.closest("[data-feed-image]");

    if (!image || !feedList.contains(image)) {
      return;
    }

    openFeedLightbox(image.dataset.imageSrc || image.getAttribute("src"), image.getAttribute("alt"));
  });

  feedLightboxClose.addEventListener("click", closeFeedLightbox);

  feedLightbox.addEventListener("click", (event) => {
    if (event.target === feedLightbox) {
      closeFeedLightbox();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeFeedLightbox();
    }
  });

  loadMoreButton.addEventListener("click", () => {
    loadPosts({append: true});
  });

  bootstrapFeed();
})();

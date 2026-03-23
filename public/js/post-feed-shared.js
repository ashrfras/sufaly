(function() {
  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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

  function getDisplayModel(postModel, fallbackModel) {
    const activeModel = postModel || fallbackModel || window.__SUFALY_MODEL__ || {};

    return {
      fullName:
        activeModel.full_legal_name ||
        activeModel.stage_name ||
        activeModel.email ||
        "Creator",
      initials: activeModel.initials || "S",
      handle: typeof activeModel.handle === "string" ? activeModel.handle : "",
      profileImageUrl:
        typeof activeModel.profile_image_url === "string" ? activeModel.profile_image_url : ""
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

  function buildAvatarMarkup(displayModel) {
    if (displayModel.profileImageUrl) {
      return (
        '<img src="' +
        escapeHtml(displayModel.profileImageUrl) +
        '" alt="' +
        escapeHtml(displayModel.fullName || "Creator") +
        '" class="w-full h-full object-cover block" loading="lazy" />'
      );
    }

    return escapeHtml(displayModel.initials);
  }

  function createPostCard(post, options) {
    if (!post) {
      return null;
    }

    const settings = options && typeof options === "object" ? options : {};
    const article = document.createElement("article");
    const postStatus = getReviewStatusConfig(post);
    const displayModel = getDisplayModel(post.model, settings.fallbackModel);
    const safeCaption = escapeHtml(post.caption || "");
    const mediaCount = Number.isFinite(post.media_count) ? post.media_count : Array.isArray(post.media) ? post.media.length : 0;
    const postId = typeof post.id === "string" ? post.id : "";
    const metaParts = [];

    if (displayModel.handle) {
      metaParts.push(escapeHtml(displayModel.handle));
    }

    metaParts.push(escapeHtml(getPostTimeLabel(post)));

    article.className = "panel rounded-[28px] overflow-hidden";
    article.dataset.postId = postId;
    article.innerHTML = [
      '<div class="p-4 sm:p-5">',
      '<div class="flex items-start justify-between gap-3">',
      '<div class="flex items-start gap-3 min-w-0">',
      '<div class="w-11 h-11 rounded-full avatar-ring flex items-center justify-center gold font-semibold text-sm shrink-0 overflow-hidden">' +
        buildAvatarMarkup(displayModel) +
        "</div>",
      '<div class="min-w-0">',
      '<div class="font-semibold">' + escapeHtml(displayModel.fullName) + "</div>",
      '<div class="mt-1 text-xs tracking-[0.14em] muted">' + metaParts.join(" | ") + "</div>",
      "</div>",
      "</div>",
      settings.showActions ?
        [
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
          "</div>"
        ].join("") :
        "",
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

  window.__SUFALY_POST_FEED__ = {
    createPostCard,
    escapeHtml,
    getDisplayModel,
    getPostTimeLabel,
    getReviewStatusConfig,
    getReviewStatusValue,
    isPostActive,
    isPostUnderReview
  };
})();

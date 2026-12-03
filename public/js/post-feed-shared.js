(function() {
  const POST_LIKE_EARNING_RATE = 0.1;
  const ARABIC_CHARACTER_PATTERN = /[\u0600-\u06FF\u0750-\u077F\u0870-\u089F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  const VIDEO_PREVIEW_TIME = "0.001";

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function hasArabicCharacters(value) {
    return typeof value === "string" && ARABIC_CHARACTER_PATTERN.test(value);
  }

  function getTextDisplayAttributes(value, baseClassName) {
    const classNames = [];

    if (baseClassName) {
      classNames.push(baseClassName);
    }

    if (hasArabicCharacters(value)) {
      classNames.push("arabic-copy");
      return [
        ' dir="rtl"',
        ' lang="ar"',
        ' class="' + escapeHtml(classNames.join(" ")) + '"'
      ].join("");
    }

    if (!classNames.length) {
      return "";
    }

    return ' class="' + escapeHtml(classNames.join(" ")) + '"';
  }

  function buildVideoPreviewUrl(value) {
    if (typeof value !== "string") {
      return "";
    }

    const trimmedValue = value.trim();

    if (!trimmedValue) {
      return "";
    }

    if (trimmedValue.includes("#")) {
      return trimmedValue;
    }

    return trimmedValue + "#t=" + VIDEO_PREVIEW_TIME;
  }

  function getDisplayModel(postModel, fallbackModel) {
    const activeModel = postModel || fallbackModel || window.__SUFALY_MODEL__ || {};

    return {
      fullName:
        activeModel.stage_name ||
        activeModel.email ||
        "Creator",
      initials: activeModel.initials || "S",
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

  function parseMetricNumber(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === "string" && value.trim()) {
      const parsedValue = Number(value);

      if (Number.isFinite(parsedValue)) {
        return parsedValue;
      }
    }

    return null;
  }

  function sumMetricArray(values) {
    if (!Array.isArray(values)) {
      return 0;
    }

    return values.reduce((total, item) => {
      const directValue = parseMetricNumber(item);

      if (directValue !== null) {
        return total + directValue;
      }

      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return total;
      }

      const amountKeys = ["amount", "value", "tip_amount", "tips_amount", "earnings_amount", "earnings"];

      for (const key of amountKeys) {
        const nestedValue = parseMetricNumber(item[key]);

        if (nestedValue !== null) {
          return total + nestedValue;
        }
      }

      return total;
    }, 0);
  }

  function getPostMetricValue(post, keys, options) {
    if (!post || typeof post !== "object") {
      return 0;
    }

    const settings = options && typeof options === "object" ? options : {};
    const sources = [post];

    if (post.metrics && typeof post.metrics === "object" && !Array.isArray(post.metrics)) {
      sources.push(post.metrics);
    }

    for (const source of sources) {
      for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(source, key)) {
          continue;
        }

        const value = source[key];

        if (Array.isArray(value)) {
          if (settings.arrayMode === "count") {
            return value.length;
          }

          if (settings.arrayMode === "sum") {
            return sumMetricArray(value);
          }

          continue;
        }

        const parsedValue = parseMetricNumber(value);

        if (parsedValue !== null) {
          return parsedValue;
        }
      }
    }

    return 0;
  }

  function getPostLikeCount(post) {
    const likeCount = getPostMetricValue(post, ["likes_count"]);

    return likeCount > 0 ? Math.round(likeCount) : 0;
  }

  function getPostTipsAmount(post) {
    const tipsAmount = getPostMetricValue(post, ["tips_amount"]);

    return tipsAmount > 0 ? Math.round(tipsAmount * 100) / 100 : 0;
  }

  function calculatePostEarningsAmount(likeCount, tipsAmount) {
    const normalizedLikeCount = Math.max(0, Math.round(Number(likeCount) || 0));
    const normalizedTipsAmount = Math.max(0, Math.round((Number(tipsAmount) || 0) * 100) / 100);

    return Math.round((normalizedTipsAmount + (normalizedLikeCount * POST_LIKE_EARNING_RATE)) * 100) / 100;
  }

  function getPostEarningsAmount(post) {
    return calculatePostEarningsAmount(getPostLikeCount(post), getPostTipsAmount(post));
  }

  function formatCount(value) {
    return Math.max(0, Math.round(value)).toLocaleString("en-US");
  }

  const currencyFormatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatCurrency(value) {
    return currencyFormatter.format(Math.max(0, Math.round(value * 100) / 100));
  }

  function getMetricIconMarkup(iconName) {
    if (iconName === "tips") {
      return [
        '<svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
        '<circle cx="12" cy="12" r="7"></circle>',
        '<path d="M12 8v8"></path>',
        '<path d="M9.5 10.5c0-1.1 1-2 2.5-2s2.5.8 2.5 2-1 1.7-2.5 2-2.5.9-2.5 2 1 2 2.5 2 2.5-.9 2.5-2"></path>',
        "</svg>"
      ].join("");
    }

    return [
      '<svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
      '<path d="M12 20.5l-1-1C5.4 14.4 2 11.4 2 7.8 2 5.2 4.1 3.2 6.7 3.2c1.7 0 3.4.8 4.3 2.1.9-1.3 2.6-2.1 4.3-2.1C17.9 3.2 20 5.2 20 7.8c0 3.6-3.4 6.6-9 11.7l-1 1z"></path>',
      "</svg>"
    ].join("");
  }

  function buildIconMetricMarkup(iconName, label, value) {
    return [
      '<span class="px-3 py-2 rounded-full metric inline-flex items-center gap-2">',
      '<span class="gold inline-flex items-center justify-center">' + getMetricIconMarkup(iconName) + "</span>",
      '<span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0, 0, 0, 0);white-space:nowrap;border:0;">' +
        escapeHtml(label) +
        "</span>",
      '<span style="font-variant-numeric:tabular-nums;">' + escapeHtml(value) + "</span>",
      "</span>"
    ].join("");
  }

  function buildAdminLikeMetricMarkup(postId, value) {
    return [
      '<button type="button" class="px-3 py-2 rounded-full metric inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed" data-admin-post-like="true" data-post-id="' +
        escapeHtml(postId) +
        '" aria-label="Add like to this post">',
      '<span class="gold inline-flex items-center justify-center">' + getMetricIconMarkup("likes") + "</span>",
      '<span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0, 0, 0, 0);white-space:nowrap;border:0;">Add like</span>',
      '<span data-post-like-count="true" style="font-variant-numeric:tabular-nums;">' + escapeHtml(value) + "</span>",
      "</button>"
    ].join("");
  }

  function buildAdminTipMetricMarkup(postId, value) {
    return [
      '<button type="button" class="px-3 py-2 rounded-full metric inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed" data-admin-post-tip="true" data-post-id="' +
        escapeHtml(postId) +
        '" aria-label="Add tip to this post">',
      '<span class="gold inline-flex items-center justify-center">' + getMetricIconMarkup("tips") + "</span>",
      '<span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0, 0, 0, 0);white-space:nowrap;border:0;">Add tip</span>',
      '<span data-post-tips-amount="true" style="font-variant-numeric:tabular-nums;">' + escapeHtml(value) + "</span>",
      "</button>"
    ].join("");
  }

  function buildEarningsMetricMarkup(value) {
    return [
      '<span class="px-3 py-2 rounded-full metric inline-flex items-center gap-2">',
      '<span class="font-medium">Earnings</span>',
      '<span class="gold" data-post-earnings-amount="true" style="font-variant-numeric:tabular-nums;">' + escapeHtml(value) + "</span>",
      "</span>"
    ].join("");
  }

  function buildDeletedBadgeMarkup() {
    return (
      '<span class="inline-flex items-center rounded-full border border-red-300/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-red-200">' +
      "Deleted" +
      "</span>"
    );
  }

  function buildReportedContentMarkup(message) {
    const normalizedMessage = typeof message === "string" ? message.trim() : "";

    if (!normalizedMessage) {
      return "";
    }

    return [
      '<div class="mt-4 rounded-[18px] border border-amber-300/25 bg-amber-400/10 px-4 py-3">',
      '<div class="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200">Reported content</div>',
      '<p' +
        getTextDisplayAttributes(normalizedMessage, "mt-2 text-sm sm:text-[15px] leading-7 text-amber-50/90") +
        ">" +
        escapeHtml(normalizedMessage) +
      "</p>",
      "</div>"
    ].join("");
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
      const videoUrl = buildVideoPreviewUrl(mediaItems[0].download_url);

      return [
        '<div class="mt-4 overflow-hidden rounded-[22px] border line">',
        '<video src="' +
          escapeHtml(videoUrl || mediaItems[0].download_url) +
          '" class="w-full aspect-[16/11] object-cover block bg-black" controls preload="metadata" playsinline webkit-playsinline></video>',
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

  function getPostMenuItems(post, settings) {
    const resolvedItems =
      settings && typeof settings.getMenuItems === "function" ?
        settings.getMenuItems(post) :
      settings && Array.isArray(settings.menuItems) ?
        settings.menuItems :
        null;

    if (Array.isArray(resolvedItems)) {
      return resolvedItems.filter((item) => {
        return item && typeof item === "object" && typeof item.label === "string" && item.label.trim();
      });
    }

    if (settings && settings.showActions) {
      return [
        {
          kind: "delete",
          label: "Delete",
          className: "text-red-300"
        }
      ];
    }

    return [];
  }

  function buildPostMenuItemMarkup(item, postId) {
    if (!item || typeof item !== "object") {
      return "";
    }

    const label = typeof item.label === "string" ? item.label.trim() : "";

    if (!label) {
      return "";
    }

    const extraClassName =
      typeof item.className === "string" && item.className.trim() ?
        " " + item.className.trim() :
        "";

    if (typeof item.href === "string" && item.href.trim()) {
      const downloadName =
        typeof item.downloadName === "string" && item.downloadName.trim() ? item.downloadName.trim() : "";

      return (
        '<a href="' +
        escapeHtml(item.href.trim()) +
        '" class="post-menu-item block' +
        escapeHtml(extraClassName) +
        '" data-post-menu-link="true" data-post-id="' +
        escapeHtml(postId) +
        '" role="menuitem"' +
        (downloadName ? ' download="' + escapeHtml(downloadName) + '"' : "") +
        ">" +
        escapeHtml(label) +
        "</a>"
      );
    }

    if (item.kind === "delete") {
      return (
        '<button type="button" class="post-menu-item' +
        escapeHtml(extraClassName) +
        '" data-post-delete="true" data-post-id="' +
        escapeHtml(postId) +
        '" role="menuitem">' +
        escapeHtml(label) +
        "</button>"
      );
    }

    if (item.kind === "report") {
      return (
        '<button type="button" class="post-menu-item' +
        escapeHtml(extraClassName) +
        '" data-admin-report-content="true" data-post-id="' +
        escapeHtml(postId) +
        '" role="menuitem">' +
        escapeHtml(label) +
        "</button>"
      );
    }

    if (item.kind === "download-webp") {
      return (
        '<button type="button" class="post-menu-item' +
        escapeHtml(extraClassName) +
        '" data-admin-download-webp="true" data-post-id="' +
        escapeHtml(postId) +
        '" data-media-index="' +
        escapeHtml(String(item.mediaIndex)) +
        '" role="menuitem">' +
        escapeHtml(label) +
        "</button>"
      );
    }

    return "";
  }

  function buildPostMenuMarkup(post, settings, postId) {
    const menuItems = getPostMenuItems(post, settings);

    if (!menuItems.length) {
      return "";
    }

    return [
      '<div class="shrink-0">',
      '<div class="relative" data-post-menu="true">',
      '<button type="button" class="post-menu-trigger btn-soft" data-post-menu-trigger="true" data-post-id="' +
        escapeHtml(postId) +
        '" aria-haspopup="menu" aria-expanded="false" aria-label="Open post actions">...</button>',
      '<div class="post-menu-panel panel rounded-[20px] p-2" data-post-menu-panel="true" data-open="false" role="menu">',
      menuItems.map((item) => buildPostMenuItemMarkup(item, postId)).join(""),
      "</div>",
      "</div>",
      "</div>"
    ].join("");
  }

  function createPostCard(post, options) {
    if (!post) {
      return null;
    }

    const settings = options && typeof options === "object" ? options : {};
    const article = document.createElement("article");
    const displayModel = getDisplayModel(post.model, settings.fallbackModel);
    const safeCaption = escapeHtml(post.caption || "");
    const postId = typeof post.id === "string" ? post.id : "";
    const isContentReported = post.is_content_reported === true;
    const reportedContentMarkup = isContentReported ? buildReportedContentMarkup(post.content_report_text || "") : "";
    const likeCount = formatCount(getPostLikeCount(post));
    const tipsAmount = formatCurrency(getPostTipsAmount(post));
    const earningsAmount = formatCurrency(getPostEarningsAmount(post));
    const isDeleted = post.is_deleted === true;
    const deletedBadgeMarkup = isDeleted ? buildDeletedBadgeMarkup() : "";
    const metaParts = [escapeHtml(getPostTimeLabel(post))];
    const authorMarkup = settings.hideAuthor ? "" : [
      '<div class="flex items-start gap-3 min-w-0">',
      '<div class="w-11 h-11 rounded-full avatar-ring flex items-center justify-center gold font-semibold text-sm shrink-0 overflow-hidden">' +
        buildAvatarMarkup(displayModel) +
        "</div>",
      '<div class="min-w-0">',
      '<div class="flex flex-wrap items-center gap-2">',
      '<div class="font-semibold">' + escapeHtml(displayModel.fullName) + "</div>",
      deletedBadgeMarkup,
      "</div>",
      '<div class="mt-1 text-xs tracking-[0.14em] muted">' + metaParts.join(" | ") + "</div>",
      "</div>",
      "</div>"
    ].join("");
    const anonymousMetaMarkup = settings.hideAuthor ?
      '<div class="flex flex-wrap items-center gap-2">' +
        '<div class="text-xs tracking-[0.14em] muted">' + metaParts.join(" | ") + "</div>" +
        deletedBadgeMarkup +
      "</div>" :
      "";

    article.className = "panel rounded-[28px] overflow-hidden";
    article.dataset.postId = postId;
    article.innerHTML = [
      '<div class="p-4 sm:p-5">',
      '<div class="flex items-start justify-between gap-3">',
      '<div class="min-w-0">',
      authorMarkup,
      anonymousMetaMarkup,
      "</div>",
      buildPostMenuMarkup(post, settings, postId),
      "</div>",
      reportedContentMarkup ||
      (safeCaption ?
        '<p' +
          getTextDisplayAttributes(post.caption || "", "mt-4 text-sm sm:text-[15px] leading-7 soft") +
          ">" +
          safeCaption +
        "</p>" :
        ""),
      isContentReported ? "" : buildPostMediaMarkup(post),
      settings.hideMetrics ? "" : [
        '<div class="mt-4 flex flex-wrap items-center gap-2 text-sm">',
        settings.enableAdminLikes ?
          buildAdminLikeMetricMarkup(postId, likeCount) :
          buildIconMetricMarkup("likes", "Likes", likeCount),
        settings.enableAdminTips ?
          buildAdminTipMetricMarkup(postId, tipsAmount) :
          buildIconMetricMarkup("tips", "Tips", tipsAmount),
        buildEarningsMetricMarkup(earningsAmount),
        "</div>"
      ].join(""),
      "</div>"
    ].join("");

    return article;
  }

  window.__SUFALY_POST_FEED__ = {
    calculatePostEarningsAmount,
    createPostCard,
    escapeHtml,
    getDisplayModel,
    getPostTimeLabel
  };
})();

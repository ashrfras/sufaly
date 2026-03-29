(function() {
  const ARABIC_CHARACTER_PATTERN = /[\u0600-\u06FF\u0750-\u077F\u0870-\u089F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  const body = document.body;
  const listElement = document.querySelector("[data-notifs-list]");
  const statusElement = document.querySelector("[data-notifs-status]");
  const emptyElement = document.querySelector("[data-notifs-empty]");

  if (!body || body.dataset.appPage !== "notifs" || !listElement) {
    return;
  }

  const currencyFormatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
  const relativeDateFormatter = new Intl.RelativeTimeFormat(undefined, {
    numeric: "auto"
  });

  function setStatus(message) {
    if (!statusElement) {
      return;
    }

    statusElement.textContent = message || "";
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    }[character]));
  }

  function trimText(value, maxLength) {
    const normalized = String(value || "").trim();

    if (normalized.length <= maxLength) {
      return normalized;
    }

    return normalized.slice(0, Math.max(0, maxLength - 3)).trimEnd() + "...";
  }

  function hasArabicCharacters(value) {
    return typeof value === "string" && ARABIC_CHARACTER_PATTERN.test(value);
  }

  function getDateValue(rawValue) {
    if (!rawValue) {
      return null;
    }

    const parsedDate = new Date(rawValue);
    return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
  }

  function getRelativeDateLabel(rawValue) {
    const date = getDateValue(rawValue);

    if (!date) {
      return "Unknown date";
    }

    const diffMs = date.getTime() - Date.now();
    const minuteDiff = Math.round(diffMs / (1000 * 60));

    if (Math.abs(minuteDiff) < 60) {
      return relativeDateFormatter.format(minuteDiff, "minute");
    }

    const hourDiff = Math.round(diffMs / (1000 * 60 * 60));

    if (Math.abs(hourDiff) < 24) {
      return relativeDateFormatter.format(hourDiff, "hour");
    }

    const dayDiff = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (Math.abs(dayDiff) < 30) {
      return relativeDateFormatter.format(dayDiff, "day");
    }

    return date.toLocaleString();
  }

  function formatCurrency(value) {
    const amount = typeof value === "number" && Number.isFinite(value) ? value : 0;
    return currencyFormatter.format(amount);
  }

  function buildNotificationDetails(notification) {
    const details = [];

    if (notification.type === "post_tip" && notification.tip_amount > 0) {
      details.push(escapeHtml("Tip: " + formatCurrency(notification.tip_amount)));
    }

    if (notification.type === "post_like" && notification.likes_count > 0) {
      details.push(escapeHtml("Total likes: " + String(notification.likes_count)));
    }

    if (notification.post_caption) {
      const captionPreview = trimText(notification.post_caption, 140);

      details.push(
        hasArabicCharacters(captionPreview) ?
          'Caption: <span class="arabic-copy" dir="rtl" lang="ar">' + escapeHtml(captionPreview) + "</span>" :
          escapeHtml("Caption: " + captionPreview)
      );
    }

    return details;
  }

  function buildNotificationIconMarkup(notification) {
    if (notification.type === "post_tip") {
      return [
        '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
        '  <path d="M12 2v20" />',
        '  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" />',
        "</svg>"
      ].join("");
    }

    if (notification.type === "post_like") {
      return [
        '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
        '  <path d="m12 20-1.4-1.3C5.4 14 2 10.9 2 7.1 2 4.4 4.2 2 7 2c1.6 0 3.1.8 4 2.1C11.9 2.8 13.4 2 15 2c2.8 0 5 2.4 5 5.1 0 3.8-3.4 6.9-8.6 11.6L12 20Z" />',
        "</svg>"
      ].join("");
    }

    return [
      '<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
      '  <path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5" />',
      '  <path d="M9 17a3 3 0 0 0 6 0" />',
      "</svg>"
    ].join("");
  }

  function getNotificationHref(notification) {
    const postId =
      notification && typeof notification.post_id === "string" ?
        notification.post_id.trim() :
        "";

    if (!postId) {
      return "";
    }

    return "/dashboard?post_id=" + encodeURIComponent(postId);
  }

  function renderNotification(notification) {
    const details = buildNotificationDetails(notification);
    const relativeDate = getRelativeDateLabel(notification.created_at);
    const href = getNotificationHref(notification);
    const cardMarkup = [
      '<article class="panel rounded-[26px] p-4 sm:p-5 notification-card">',
      '  <div class="flex items-start gap-4">',
      '    <div class="w-12 h-12 rounded-2xl avatar-ring flex items-center justify-center gold shrink-0">',
      buildNotificationIconMarkup(notification),
      "    </div>",
      '    <div class="min-w-0 flex-1">',
      '      <div class="flex flex-wrap items-center gap-2">',
      notification.is_new ?
        '        <span class="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-[rgba(196,144,73,.14)] text-[color:var(--gold)] border border-[rgba(196,144,73,.26)]">New</span>' :
        "",
      '        <div class="text-xs muted">' + escapeHtml(relativeDate) + "</div>",
      "      </div>",
      '      <div class="mt-3 text-sm sm:text-[15px] leading-7 soft">' +
        escapeHtml(notification.message || "New notification.") +
      "</div>",
      details.length ?
        '      <div class="mt-3 flex flex-wrap gap-2">' +
          details.map((detail) => (
            '<span class="inline-flex items-center px-3 py-1 rounded-full text-xs metric">' +
            detail +
            "</span>"
          )).join("") +
        "</div>" :
        "",
      "    </div>",
      "  </div>",
      "</article>"
    ].join("");

    if (!href) {
      return cardMarkup;
    }

    return [
      '<a href="' + escapeHtml(href) + '" class="notification-link" aria-label="' +
        escapeHtml((notification.message || "Open notification.") + " Open post.") +
        '">',
      cardMarkup,
      "</a>"
    ].join("");
  }

  async function fetchNotifications() {
    const response = await fetch("/api/notifications", {
      credentials: "include",
      headers: {
        "Accept": "application/json"
      }
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(payload.error || "Unable to load notifications right now.");
      error.status = response.status;
      throw error;
    }

    return payload;
  }

  async function markNotificationsOpened() {
    const response = await fetch("/api/notifications/open", {
      method: "POST",
      credentials: "include",
      headers: {
        "Accept": "application/json"
      }
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(payload.error || "Unable to mark notifications as opened.");
    }

    return payload;
  }

  async function initializeNotificationsPage() {
    setStatus("Loading notifications...");

    try {
      const payload = await fetchNotifications();
      const notifications = Array.isArray(payload.notifications) ? payload.notifications : [];

      listElement.innerHTML = notifications.map(renderNotification).join("");
      emptyElement.hidden = notifications.length > 0;
      setStatus("");

      await markNotificationsOpened();

      if (
        window.__SUFALY_MODEL_APP__ &&
        typeof window.__SUFALY_MODEL_APP__.setNotificationCount === "function"
      ) {
        window.__SUFALY_MODEL_APP__.setNotificationCount(0);
      }
    } catch (error) {
      setStatus(error.message || "Unable to load notifications right now.");
      listElement.innerHTML = "";
      emptyElement.hidden = true;
    }
  }

  initializeNotificationsPage();
})();

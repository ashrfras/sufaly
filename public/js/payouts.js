(function() {
  const availableAmountElement = document.querySelector("[data-payout-available-amount]");
  const availableNoteElement = document.querySelector("[data-payout-available-note]");
  const requestButton = document.querySelector("[data-payout-request]");
  const requestStatusElement = document.querySelector("[data-payout-request-status]");
  const totalEarningsElement = document.querySelector("[data-payout-total-earnings]");
  const totalRequestedElement = document.querySelector("[data-payout-total-requested]");
  const requestsCountElement = document.querySelector("[data-payout-requests-count]");
  const processingTitleElement = document.querySelector("[data-payout-processing-title]");
  const processingBadgeElement = document.querySelector("[data-payout-processing-badge]");
  const processingMessageElement = document.querySelector("[data-payout-processing-message]");
  const processingAmountElement = document.querySelector("[data-payout-processing-amount]");
  const processingDateElement = document.querySelector("[data-payout-processing-date]");
  const historyListElement = document.querySelector("[data-payout-history-list]");
  const historyEmptyElement = document.querySelector("[data-payout-history-empty]");
  const requestButtonDefaultText = requestButton ? requestButton.textContent.trim() : "Request Payout";
  const LOGIN_URL = "/login?next=" + encodeURIComponent("/payouts");
  const pageLoader =
    window.__SUFALY_PAGE_LOADER__ &&
    typeof window.__SUFALY_PAGE_LOADER__.complete === "function" ?
      window.__SUFALY_PAGE_LOADER__ :
      null;

  let isLoading = false;
  let isSubmitting = false;
  let latestPayload = null;

  if (
    !availableAmountElement ||
    !availableNoteElement ||
    !requestButton ||
    !requestStatusElement ||
    !totalEarningsElement ||
    !totalRequestedElement ||
    !requestsCountElement ||
    !processingTitleElement ||
    !processingBadgeElement ||
    !processingMessageElement ||
    !processingAmountElement ||
    !processingDateElement ||
    !historyListElement ||
    !historyEmptyElement
  ) {
    return;
  }

  function getCurrentModel() {
    return window.__SUFALY_MODEL__ && typeof window.__SUFALY_MODEL__ === "object" ?
      window.__SUFALY_MODEL__ :
      {};
  }

  function formatCurrency(value) {
    const amount = Number(value);

    if (!Number.isFinite(amount)) {
      return "$0";
    }

    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(amount);
  }

  function formatLongDate(value) {
    if (!value) {
      return "";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return date.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric"
    });
  }

  async function parseJson(response) {
    return response.json().catch(() => ({}));
  }

  async function apiRequest(url, options) {
    const response = await fetch(url, {
      credentials: "include",
      headers: {
        "Accept": "application/json"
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

  function getBadgeClassName(status) {
    if (status === "paid") {
      return "badge-paid";
    }

    if (status === "cancelled") {
      return "badge-cancelled";
    }

    return "badge-processing";
  }

  function applyBadgeState(element, status, label) {
    element.classList.remove("hidden", "badge-processing", "badge-paid", "badge-cancelled");
    element.classList.add(getBadgeClassName(status));
    element.textContent = label;
  }

  function setRequestStatus(message, tone) {
    requestStatusElement.textContent = message || "";
    requestStatusElement.classList.remove("muted", "gold", "text-red-300", "text-emerald-300");

    if (tone === "error") {
      requestStatusElement.classList.add("text-red-300");
      return;
    }

    if (tone === "success") {
      requestStatusElement.classList.add("text-emerald-300");
      return;
    }

    if (tone === "highlight") {
      requestStatusElement.classList.add("gold");
      return;
    }

    requestStatusElement.classList.add("muted");
  }

  function setRequestButtonState() {
    requestButton.disabled = isLoading || isSubmitting;
    requestButton.textContent =
      isSubmitting ? "Requesting..." :
      isLoading ? "Loading..." :
      requestButtonDefaultText;
  }

  function buildAvailabilityMessage(summary) {
    if (!summary || typeof summary !== "object") {
      return "Payout availability will appear here once loaded.";
    }

    const availableAmount = Number(summary.available_for_payout) || 0;
    const minimumAmount = Number(summary.min_payout_amount) || 0;

    if (availableAmount >= minimumAmount) {
      return "Ready to request";
    }

    const missingAmount = Math.max(0, minimumAmount - availableAmount);
    return "Need " + formatCurrency(missingAmount) + " more to reach the minimum payout.";
  }

  function renderSummary(summary) {
    totalEarningsElement.textContent = formatCurrency(summary.total_earnings);
    totalRequestedElement.textContent = formatCurrency(summary.total_payout_requests);
    requestsCountElement.textContent = String(Number(summary.requests_count) || 0);
    availableAmountElement.textContent = formatCurrency(summary.available_for_payout);
    availableNoteElement.textContent = buildAvailabilityMessage(summary);
  }

  function renderProcessingState(activeRequest) {
    if (!activeRequest) {
      processingTitleElement.textContent = "Payout in Processing";
      processingBadgeElement.classList.add("hidden");
      processingMessageElement.textContent = "You do not have any payout request under review right now.";
      processingAmountElement.textContent = formatCurrency(0);
      processingDateElement.textContent = "No active payout request yet.";
      return;
    }

    processingTitleElement.textContent = "Payout in Processing";
    applyBadgeState(processingBadgeElement, activeRequest.status, activeRequest.status_label || "Processing");
    processingMessageElement.textContent = "Your latest payout request is currently under review.";
    processingAmountElement.textContent = formatCurrency(activeRequest.amount);
    processingDateElement.textContent =
      "Requested on " + (formatLongDate(activeRequest.primary_date || activeRequest.created_at) || "Recently");
  }

  function createHistoryCard(payoutRequest) {
    const article = document.createElement("article");
    article.className = "metric rounded-2xl p-4 sm:p-5";

    const wrapper = document.createElement("div");
    wrapper.className = "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4";

    const left = document.createElement("div");
    left.className = "min-w-0";

    const titleRow = document.createElement("div");
    titleRow.className = "flex items-center gap-2 flex-wrap";

    const title = document.createElement("div");
    title.className = "text-sm font-semibold";
    title.textContent = "Payout #" + (payoutRequest.number || payoutRequest.id);

    const badge = document.createElement("span");
    badge.className = "inline-flex items-center px-3 py-1 rounded-full text-xs font-medium";
    applyBadgeState(badge, payoutRequest.status, payoutRequest.status_label || "Processing");

    titleRow.appendChild(title);
    titleRow.appendChild(badge);

    const dateLabel = document.createElement("div");
    dateLabel.className = "mt-2 text-sm muted";
    dateLabel.textContent = formatLongDate(payoutRequest.primary_date || payoutRequest.created_at) || "Recently";

    left.appendChild(titleRow);
    left.appendChild(dateLabel);

    const right = document.createElement("div");
    right.className = "text-left sm:text-right";

    const amount = document.createElement("div");
    amount.className = "text-lg font-semibold";
    amount.textContent = formatCurrency(payoutRequest.amount);

    const summary = document.createElement("div");
    summary.className = "mt-1 text-sm muted";
    summary.textContent = payoutRequest.summary_label || "Payout request";

    right.appendChild(amount);
    right.appendChild(summary);

    wrapper.appendChild(left);
    wrapper.appendChild(right);
    article.appendChild(wrapper);

    return article;
  }

  function renderHistory(previousRequests) {
    historyListElement.innerHTML = "";
    historyEmptyElement.textContent = "No previous payout requests yet.";

    if (!Array.isArray(previousRequests) || !previousRequests.length) {
      historyListElement.classList.add("hidden");
      historyEmptyElement.classList.remove("hidden");
      return;
    }

    historyListElement.classList.remove("hidden");
    historyEmptyElement.classList.add("hidden");

    previousRequests.forEach((payoutRequest) => {
      historyListElement.appendChild(createHistoryCard(payoutRequest));
    });
  }

  function renderPayload(payload) {
    latestPayload = payload;
    renderSummary(payload.summary || {});
    renderProcessingState(payload.active_request || null);
    renderHistory(payload.previous_requests || []);
  }

  async function loadPayouts() {
    if (isLoading) {
      return;
    }

    isLoading = true;
    setRequestButtonState();
    setRequestStatus("Loading payout details...", "muted");

    try {
      const payload = await apiRequest("/api/payouts");
      renderPayload(payload);
      setRequestStatus("", "muted");
    } catch (error) {
      if (error && error.status === 401) {
        window.location.replace(LOGIN_URL);
        return;
      }

      historyListElement.innerHTML = "";
      historyListElement.classList.add("hidden");
      historyEmptyElement.classList.remove("hidden");
      historyEmptyElement.textContent = "Unable to load payout history right now.";
      availableNoteElement.textContent = "Unable to load payout availability.";
      setRequestStatus(error.message || "Unable to load payouts right now.", "error");
    } finally {
      isLoading = false;
      setRequestButtonState();

      if (pageLoader) {
        pageLoader.complete("payouts");
      }
    }
  }

  async function handleRequestPayout() {
    if (isLoading || isSubmitting) {
      return;
    }

    const model = getCurrentModel();

    if (!model || !Object.keys(model).length) {
      setRequestStatus("Account details are still loading. Please try again in a moment.", "error");
      return;
    }

    const walletAddress =
      model && typeof model.crypto_wallet_address === "string" ? model.crypto_wallet_address.trim() : "";

    if (!walletAddress) {
      setRequestStatus(
        "Please add your crypto wallet address in Settings before requesting a payout.",
        "error"
      );
      return;
    }

    if (!latestPayload || !latestPayload.summary) {
      setRequestStatus("Payout information is still loading. Please try again in a moment.", "error");
      return;
    }

    const summary = latestPayload.summary;
    const availableAmount = Number(summary.available_for_payout) || 0;
    const minimumAmount = Number(summary.min_payout_amount) || 0;

    if (availableAmount < minimumAmount) {
      setRequestStatus(
        "The minimum available amount for payout is " + formatCurrency(minimumAmount) + ".",
        "error"
      );
      return;
    }

    isSubmitting = true;
    setRequestButtonState();
    setRequestStatus("Submitting your payout request...", "highlight");

    try {
      const payload = await apiRequest("/api/payouts", {
        method: "POST"
      });
      renderPayload(payload);
      setRequestStatus(
        payload.message || "Your payout request has been submitted successfully.",
        "success"
      );
    } catch (error) {
      if (error && error.status === 401) {
        window.location.replace(LOGIN_URL);
        return;
      }

      setRequestStatus(error.message || "Unable to submit your payout request.", "error");
    } finally {
      isSubmitting = false;
      setRequestButtonState();
    }
  }

  requestButton.addEventListener("click", handleRequestPayout);
  loadPayouts();
})();

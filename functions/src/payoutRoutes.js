const functions = require("firebase-functions/v1");
const {getDb, getFirestoreLib} = require("./firebase");
const {sendJson} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  requireModelAuth,
  setNoStore
} = require("./auth");

const POST_COLLECTION = "post";
const PAYOUT_REQUEST_COLLECTION = "payoutr";
const CONFIG_COLLECTION = "config";
const DEFAULT_CONFIG_DOCUMENT = "default";
const POST_LIKE_EARNING_RATE = 0.1;
const DEFAULT_MIN_PAYOUT_AMOUNT = 150;

function getDateFromTimestamp(value) {
  if (!value) {
    return null;
  }

  if (typeof value.toDate === "function") {
    return value.toDate();
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }

  if (typeof value === "string" || typeof value === "number") {
    const parsedDate = new Date(value);

    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate;
    }
  }

  return null;
}

function toIsoString(value) {
  const date = getDateFromTimestamp(value);
  return date ? date.toISOString() : "";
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

function readMetricValue(sources, keys, options) {
  const settings = options && typeof options === "object" ? options : {};

  for (const source of sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      continue;
    }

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

function normalizeCountMetric(value) {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.round(value);
}

function normalizeAmountMetric(value) {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.round(value * 100) / 100;
}

function calculatePostEarningsAmount(likeCount, tipsAmount) {
  const normalizedLikeCount = normalizeCountMetric(likeCount);
  const normalizedTipsAmount = normalizeAmountMetric(tipsAmount);

  return normalizeAmountMetric(normalizedTipsAmount + (normalizedLikeCount * POST_LIKE_EARNING_RATE));
}

function extractStoredPostMetrics(data) {
  const source = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  const likesCount = normalizeCountMetric(parseMetricNumber(source.likes_count));
  const tipsAmount = normalizeAmountMetric(parseMetricNumber(source.tips_amount));

  return {
    likes_count: likesCount,
    tips_amount: tipsAmount,
    earnings_amount: calculatePostEarningsAmount(likesCount, tipsAmount)
  };
}

function getConfiguredPayoutMinimumAmount(configData) {
  if (!configData || typeof configData !== "object" || Array.isArray(configData)) {
    return DEFAULT_MIN_PAYOUT_AMOUNT;
  }

  const parsedMinimum = normalizeAmountMetric(parseMetricNumber(configData.payout_minimum));

  if (parsedMinimum <= 0) {
    return DEFAULT_MIN_PAYOUT_AMOUNT;
  }

  return parsedMinimum;
}

async function loadPayoutMinimumAmount(db) {
  try {
    const configSnapshot = await db.collection(CONFIG_COLLECTION).doc(DEFAULT_CONFIG_DOCUMENT).get();

    if (!configSnapshot.exists) {
      return DEFAULT_MIN_PAYOUT_AMOUNT;
    }

    return getConfiguredPayoutMinimumAmount(configSnapshot.data() || {});
  } catch (error) {
    console.error("Unable to load payout minimum config", error);
    return DEFAULT_MIN_PAYOUT_AMOUNT;
  }
}

function extractPayoutAmount(data) {
  if (!data || typeof data !== "object") {
    return 0;
  }

  const directAmount = readMetricValue(
    [data],
    ["amount", "payout_amount", "request_amount", "requested_amount", "value", "total"],
    {arrayMode: "sum"}
  );

  return normalizeAmountMetric(directAmount);
}

function normalizePayoutStatus(data) {
  if (!data || typeof data !== "object") {
    return "processing";
  }

  const rawStatus = typeof data.status === "string" ? data.status :
    typeof data.request_status === "string" ? data.request_status :
      typeof data.payout_status === "string" ? data.payout_status :
        "";
  const normalizedStatus = rawStatus.trim().toLowerCase();

  if (
    data.is_paid === true ||
    data.is_completed === true ||
    data.completed === true ||
    data.paid === true ||
    data.paid_at ||
    data.completed_at
  ) {
    return "paid";
  }

  if (
    data.is_cancelled === true ||
    data.is_canceled === true ||
    data.cancelled_at ||
    data.canceled_at ||
    data.rejected_at ||
    data.failed_at
  ) {
    return "cancelled";
  }

  if (
    normalizedStatus === "paid" ||
    normalizedStatus === "completed" ||
    normalizedStatus === "complete" ||
    normalizedStatus === "success" ||
    normalizedStatus === "succeeded" ||
    normalizedStatus === "done"
  ) {
    return "paid";
  }

  if (
    normalizedStatus === "cancelled" ||
    normalizedStatus === "canceled" ||
    normalizedStatus === "rejected" ||
    normalizedStatus === "failed" ||
    normalizedStatus === "void"
  ) {
    return "cancelled";
  }

  return "processing";
}

function getPayoutStatusLabel(status) {
  if (status === "paid") {
    return "Paid";
  }

  if (status === "cancelled") {
    return "Cancelled";
  }

  return "Processing";
}

function getPayoutSummaryLabel(status) {
  if (status === "paid") {
    return "Completed payout";
  }

  if (status === "cancelled") {
    return "Cancelled request";
  }

  return "Payout in processing";
}

function getPayoutPrimaryDate(data, status) {
  if (!data || typeof data !== "object") {
    return null;
  }

  if (status === "paid") {
    return (
      getDateFromTimestamp(data.paid_at) ||
      getDateFromTimestamp(data.completed_at) ||
      getDateFromTimestamp(data.updated_at) ||
      getDateFromTimestamp(data.created_at)
    );
  }

  if (status === "cancelled") {
    return (
      getDateFromTimestamp(data.cancelled_at) ||
      getDateFromTimestamp(data.canceled_at) ||
      getDateFromTimestamp(data.rejected_at) ||
      getDateFromTimestamp(data.updated_at) ||
      getDateFromTimestamp(data.created_at)
    );
  }

  return (
    getDateFromTimestamp(data.requested_at) ||
    getDateFromTimestamp(data.created_at) ||
    getDateFromTimestamp(data.updated_at)
  );
}

function getPayoutDisplayNumber(documentSnapshot, data) {
  const directNumber =
    typeof data.reference_number === "string" ? data.reference_number.trim() :
    typeof data.request_number === "string" ? data.request_number.trim() :
    typeof data.payout_number === "string" ? data.payout_number.trim() :
    typeof data.number === "string" ? data.number.trim() :
    typeof data.reference === "string" ? data.reference.trim() :
    "";

  if (directNumber) {
    return directNumber;
  }

  return documentSnapshot.id.slice(0, 8).toUpperCase();
}

function normalizePayoutDocument(documentSnapshot) {
  const data = documentSnapshot.data() || {};
  const status = normalizePayoutStatus(data);
  const primaryDate = getPayoutPrimaryDate(data, status);

  return {
    id: documentSnapshot.id,
    number: getPayoutDisplayNumber(documentSnapshot, data),
    model_id: typeof data.model_id === "string" ? data.model_id : "",
    amount: extractPayoutAmount(data),
    status,
    status_label: getPayoutStatusLabel(status),
    summary_label: getPayoutSummaryLabel(status),
    is_processing: status === "processing",
    wallet_address:
      typeof data.wallet_address === "string" ? data.wallet_address :
      typeof data.crypto_wallet_address === "string" ? data.crypto_wallet_address :
        "",
    created_at: toIsoString(data.created_at),
    updated_at: toIsoString(data.updated_at),
    primary_date: primaryDate ? primaryDate.toISOString() : ""
  };
}

function sortPayoutRequestsByDate(left, right) {
  const leftTime = left.primary_date ? Date.parse(left.primary_date) : 0;
  const rightTime = right.primary_date ? Date.parse(right.primary_date) : 0;

  return rightTime - leftTime;
}

async function getPayoutsPayload(model) {
  const db = getDb();
  const [postsSnapshot, payoutRequestsSnapshot, minimumPayoutAmount] = await Promise.all([
    db.collection(POST_COLLECTION).where("model_id", "==", model.id).get(),
    db.collection(PAYOUT_REQUEST_COLLECTION).where("model_id", "==", model.id).get(),
    loadPayoutMinimumAmount(db)
  ]);

  const totalEarnings = normalizeAmountMetric(postsSnapshot.docs.reduce((total, documentSnapshot) => {
    const metrics = extractStoredPostMetrics(documentSnapshot.data() || {});
    return total + metrics.earnings_amount;
  }, 0));
  const payoutRequests = payoutRequestsSnapshot.docs
    .map(normalizePayoutDocument)
    .sort(sortPayoutRequestsByDate);
  const totalRequested = normalizeAmountMetric(payoutRequests.reduce((total, payoutRequest) => {
    return total + payoutRequest.amount;
  }, 0));
  const availableForPayout = normalizeAmountMetric(Math.max(0, totalEarnings - totalRequested));
  const activeRequest = payoutRequests.find((payoutRequest) => payoutRequest.is_processing) || null;
  const previousRequests = activeRequest ?
    payoutRequests.filter((payoutRequest) => payoutRequest.id !== activeRequest.id) :
    payoutRequests;

  return {
    summary: {
      total_earnings: totalEarnings,
      total_payout_requests: totalRequested,
      available_for_payout: availableForPayout,
      min_payout_amount: minimumPayoutAmount,
      requests_count: payoutRequests.length
    },
    active_request: activeRequest,
    previous_requests: previousRequests,
    payout_requests: payoutRequests
  };
}

function sendError(res, req, error) {
  const statusCode = error instanceof HttpError ? error.statusCode : 500;
  const message = error instanceof HttpError ? error.message : "Unexpected server error.";

  if (statusCode === 401) {
    clearSessionCookie(res, req);
  }

  setNoStore(res);
  sendJson(res, statusCode, {error: message});
}

async function createPayoutRequest(req, res) {
  const authenticated = await requireModelAuth(req);
  const walletAddress =
    authenticated.model && typeof authenticated.model.crypto_wallet_address === "string" ?
      authenticated.model.crypto_wallet_address.trim() :
      "";

  if (!walletAddress) {
    throw new HttpError(
      400,
      "Please add your crypto wallet address in Settings before requesting a payout."
    );
  }

  const payload = await getPayoutsPayload(authenticated.model);
  const availableAmount = payload.summary.available_for_payout;
  const minimumPayoutAmount = payload.summary.min_payout_amount;

  if (availableAmount < minimumPayoutAmount) {
    throw new HttpError(
      400,
      "The minimum available amount for payout is $" + minimumPayoutAmount + "."
    );
  }

  const {FieldValue} = getFirestoreLib();

  await getDb().collection(PAYOUT_REQUEST_COLLECTION).add({
    model_id: authenticated.model.id,
    amount: availableAmount,
    status: "processing",
    wallet_address: walletAddress,
    created_at: FieldValue.serverTimestamp(),
    updated_at: FieldValue.serverTimestamp()
  });

  const refreshedPayload = await getPayoutsPayload(authenticated.model);

  setNoStore(res);
  sendJson(res, 200, {
    ok: true,
    message: "Your payout request has been submitted successfully.",
    ...refreshedPayload
  });
}

const handlePayouts = functions.region("us-central1").https.onRequest(async (req, res) => {
  if (req.method === "OPTIONS") {
    setNoStore(res);
    sendJson(res, 204);
    return;
  }

  try {
    if (req.method === "GET") {
      const authenticated = await requireModelAuth(req);
      const payload = await getPayoutsPayload(authenticated.model);

      setNoStore(res);
      sendJson(res, 200, {
        ok: true,
        ...payload
      });
      return;
    }

    if (req.method === "POST") {
      await createPayoutRequest(req, res);
      return;
    }

    setNoStore(res);
    sendJson(res, 405, {error: "Method not allowed."});
  } catch (error) {
    console.error("Payout request failed", error);
    sendError(res, req, error);
  }
});

module.exports = {
  handlePayouts
};

const functions = require("firebase-functions/v1");
const {getDb, getFirestoreLib} = require("./firebase");
const {sendJson} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  requireModelAuth,
  setNoStore
} = require("./auth");

const MODEL_COLLECTION = "model";
const NOTIFICATION_COLLECTION = "notification";

function parseSummaryFlag(req) {
  const rawValue = req.query && req.query.summary;

  return rawValue === true || rawValue === "true" || rawValue === "1";
}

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
    const parsed = new Date(value);

    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  return null;
}

function toIsoString(value) {
  const date = getDateFromTimestamp(value);
  return date ? date.toISOString() : "";
}

function getNotificationMessage(data) {
  const eventType = typeof data.event_type === "string" ? data.event_type : "";

  if (eventType === "post_tip") {
    return "Someone sent a tip on your post.";
  }

  if (eventType === "post_like") {
    return "Someone liked your post.";
  }

  return "Someone sent a new notification.";
}

function normalizeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isNewNotification(createdAt, lastOpenedAt) {
  if (!createdAt) {
    return false;
  }

  if (!lastOpenedAt) {
    return true;
  }

  return createdAt.getTime() > lastOpenedAt.getTime();
}

function normalizeNotificationDocument(documentSnapshot, lastOpenedAt) {
  const data = documentSnapshot.data() || {};
  const createdAt = getDateFromTimestamp(data.created_at);

  return {
    id: documentSnapshot.id,
    type: typeof data.type === "string" ? data.type : "",
    event_type: typeof data.event_type === "string" ? data.event_type : "",
    model_id: typeof data.model_id === "string" ? data.model_id : "",
    target_model_id: typeof data.target_model_id === "string" ? data.target_model_id : "",
    post_id: typeof data.post_id === "string" ? data.post_id : "",
    post_type: typeof data.post_type === "string" ? data.post_type : "",
    post_caption: typeof data.post_caption === "string" ? data.post_caption : "",
    like_count: normalizeNumber(data.like_count) || normalizeNumber(data.likes_count),
    likes_count: normalizeNumber(data.likes_count) || normalizeNumber(data.like_count),
    tip_amount: normalizeNumber(data.tip_amount),
    tips_amount: normalizeNumber(data.tips_amount),
    is_read: data.is_read === true,
    is_new: isNewNotification(createdAt, lastOpenedAt),
    message: getNotificationMessage(data),
    created_at: createdAt ? createdAt.toISOString() : ""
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

async function getNotificationsPayload(modelId, summaryOnly) {
  const db = getDb();
  const notificationQuery = db
    .collection(NOTIFICATION_COLLECTION)
    .where("model_id", "==", modelId)
    .orderBy("created_at", "desc");

  const [modelSnapshot, notificationsSnapshot] = await Promise.all([
    db.collection(MODEL_COLLECTION).doc(modelId).get(),
    notificationQuery.get()
  ]);
  const modelData = modelSnapshot.data() || {};
  const lastOpenedAt = getDateFromTimestamp(modelData.notifications_last_opened_at);

  if (summaryOnly) {
    let newCount = 0;

    notificationsSnapshot.docs.forEach((documentSnapshot) => {
      const data = documentSnapshot.data() || {};
      const createdAt = getDateFromTimestamp(data.created_at);

      if (isNewNotification(createdAt, lastOpenedAt)) {
        newCount += 1;
      }
    });

    return {
      total_count: notificationsSnapshot.size,
      new_count: newCount,
      last_opened_at: toIsoString(lastOpenedAt)
    };
  }

  const notifications = notificationsSnapshot.docs.map((documentSnapshot) => (
    normalizeNotificationDocument(documentSnapshot, lastOpenedAt)
  ));
  const newCount = notifications.reduce((count, notification) => (
    notification.is_new ? count + 1 : count
  ), 0);

  return {
    notifications,
    total_count: notifications.length,
    new_count: newCount,
    last_opened_at: toIsoString(lastOpenedAt)
  };
}

const listNotifications = functions.region("us-central1").https.onRequest(async (req, res) => {
  if (req.method === "OPTIONS") {
    setNoStore(res);
    sendJson(res, 204);
    return;
  }

  if (req.method !== "GET") {
    setNoStore(res);
    sendJson(res, 405, {error: "Method not allowed."});
    return;
  }

  try {
    const authenticated = await requireModelAuth(req);
    const payload = await getNotificationsPayload(authenticated.model.id, parseSummaryFlag(req));

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      ...payload
    });
  } catch (error) {
    console.error("Failed to list notifications", error);
    sendError(res, req, error);
  }
});

const markNotificationsOpened = functions.region("us-central1").https.onRequest(async (req, res) => {
  if (req.method === "OPTIONS") {
    setNoStore(res);
    sendJson(res, 204);
    return;
  }

  if (req.method !== "POST") {
    setNoStore(res);
    sendJson(res, 405, {error: "Method not allowed."});
    return;
  }

  try {
    const authenticated = await requireModelAuth(req);
    const {Timestamp} = getFirestoreLib();
    const openedAt = Timestamp.now();

    await getDb().collection(MODEL_COLLECTION).doc(authenticated.model.id).set({
      notifications_last_opened_at: openedAt
    }, {merge: true});

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      opened_at: openedAt.toDate().toISOString()
    });
  } catch (error) {
    console.error("Failed to mark notifications as opened", error);
    sendError(res, req, error);
  }
});

module.exports = {
  listNotifications,
  markNotificationsOpened
};

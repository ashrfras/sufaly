const crypto = require("crypto");
const {getDb, getFirestoreLib} = require("./firebase");

const MODEL_COLLECTION = "model";
const SESSION_COLLECTION = "model_sessions";
const SESSION_COOKIE_NAME = "__session";
const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 12;
const REMEMBER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const ALLOWED_REDIRECT_PATHS = new Set([
  "/dashboard",
  "/admin",
  "/notifs",
  "/payouts",
  "/settings"
]);

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

function parseCookies(cookieHeader) {
  if (typeof cookieHeader !== "string" || !cookieHeader.trim()) {
    return {};
  }

  return cookieHeader.split(";").reduce((cookies, chunk) => {
    const separatorIndex = chunk.indexOf("=");

    if (separatorIndex === -1) {
      return cookies;
    }

    const key = chunk.slice(0, separatorIndex).trim();
    const value = chunk.slice(separatorIndex + 1).trim();

    if (!key) {
      return cookies;
    }

    try {
      cookies[key] = decodeURIComponent(value);
    } catch (error) {
      cookies[key] = value;
    }

    return cookies;
  }, {});
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function appendSetCookieHeader(res, serializedCookie) {
  const currentValue = res.getHeader("Set-Cookie");

  if (!currentValue) {
    res.setHeader("Set-Cookie", serializedCookie);
    return;
  }

  if (Array.isArray(currentValue)) {
    res.setHeader("Set-Cookie", [...currentValue, serializedCookie]);
    return;
  }

  res.setHeader("Set-Cookie", [String(currentValue), serializedCookie]);
}

function getRequestHostname(req) {
  const directHostname =
    typeof req.hostname === "string" && req.hostname ?
      req.hostname :
      typeof req.get === "function" ? req.get("host") || "" : "";

  return directHostname.split(":")[0].trim().toLowerCase();
}

function isLocalHost(hostname) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "0.0.0.0" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function isSecureRequest(req) {
  const hostname = getRequestHostname(req);

  if (isLocalHost(hostname)) {
    return false;
  }

  const forwardedProtoHeader = typeof req.get === "function" ? req.get("x-forwarded-proto") || "" : "";
  const forwardedProto = forwardedProtoHeader.split(",")[0].trim().toLowerCase();

  return req.secure || forwardedProto === "https";
}

function appendSessionCookie(res, req, token, expiresAt) {
  const maxAgeSeconds = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const attributes = [
    SESSION_COOKIE_NAME + "=" + encodeURIComponent(token),
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Expires=" + expiresAt.toUTCString(),
    "Max-Age=" + String(maxAgeSeconds)
  ];

  if (isSecureRequest(req)) {
    attributes.push("Secure");
  }

  appendSetCookieHeader(res, attributes.join("; "));
}

function clearSessionCookie(res, req) {
  const attributes = [
    SESSION_COOKIE_NAME + "=",
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0"
  ];

  if (isSecureRequest(req)) {
    attributes.push("Secure");
  }

  appendSetCookieHeader(res, attributes.join("; "));
}

function setNoStore(res) {
  res.set("Cache-Control", "private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
}

function safeEqualString(left, right) {
  if (typeof left !== "string" || typeof right !== "string") {
    return false;
  }

  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function normalizeHandleCandidate(value) {
  if (typeof value !== "string" || !value.trim()) {
    return "";
  }

  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
}

function buildHandle(modelData) {
  const preferredHandle = normalizeHandleCandidate(modelData.stage_name);

  if (preferredHandle) {
    return "@" + preferredHandle;
  }

  const fallbackHandle = normalizeHandleCandidate(
    typeof modelData.email === "string" ? modelData.email.split("@")[0] : ""
  );

  return fallbackHandle ? "@" + fallbackHandle : "@creator";
}

function buildInitials(modelData) {
  const source =
    typeof modelData.full_legal_name === "string" && modelData.full_legal_name.trim() ?
      modelData.full_legal_name :
      typeof modelData.stage_name === "string" && modelData.stage_name.trim() ?
        modelData.stage_name :
        typeof modelData.email === "string" ? modelData.email : "S";

  const parts = source.trim().split(/\s+/).filter(Boolean);

  if (!parts.length) {
    return "S";
  }

  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function normalizeModelDocument(documentSnapshot) {
  const data = documentSnapshot.data() || {};
  const fullLegalName =
    typeof data.full_legal_name === "string" && data.full_legal_name.trim() ?
      data.full_legal_name.trim() :
      typeof data.stage_name === "string" && data.stage_name.trim() ?
        data.stage_name.trim() :
        typeof data.email === "string" ? data.email.trim() : "";

  return {
    id: documentSnapshot.id,
    email: typeof data.email === "string" ? data.email.trim().toLowerCase() : "",
    full_legal_name: fullLegalName,
    stage_name: typeof data.stage_name === "string" ? data.stage_name.trim() : "",
    country: typeof data.country === "string" ? data.country.trim() : "",
    social_link: typeof data.social_link === "string" ? data.social_link.trim() : "",
    about: typeof data.about === "string" ? data.about.trim() : "",
    crypto_wallet_address:
      typeof data.crypto_wallet_address === "string" ? data.crypto_wallet_address.trim() : "",
    profile_image_url:
      typeof data.profile_image_url === "string" ? data.profile_image_url.trim() : "",
    is_approved: data.is_approved === true,
    is_admin: data.is_admin === true,
    handle: buildHandle(data),
    initials: buildInitials(data)
  };
}

function getSessionTokenFromRequest(req) {
  const cookies = parseCookies(req.get("cookie"));
  return cookies[SESSION_COOKIE_NAME] || "";
}

async function findApprovedModelByCredentials(email, password) {
  const snapshot = await getDb()
    .collection(MODEL_COLLECTION)
    .where("email", "==", email)
    .limit(10)
    .get();

  if (snapshot.empty) {
    throw new HttpError(401, "Invalid email or password.");
  }

  const matchingDocuments = snapshot.docs.filter((documentSnapshot) => {
    const data = documentSnapshot.data() || {};
    return safeEqualString(data.password, password);
  });

  if (!matchingDocuments.length) {
    throw new HttpError(401, "Invalid email or password.");
  }

  const approvedDocuments = matchingDocuments.filter((documentSnapshot) => {
    const data = documentSnapshot.data() || {};
    return data.is_approved === true;
  });

  if (!approvedDocuments.length) {
    throw new HttpError(403, "Your account is not approved yet.");
  }

  if (approvedDocuments.length > 1) {
    throw new HttpError(409, "Multiple approved accounts share the same credentials.");
  }

  return normalizeModelDocument(approvedDocuments[0]);
}

async function createModelSession(req, res, model, rememberSession) {
  const db = getDb();
  const {FieldValue, Timestamp} = getFirestoreLib();
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const sessionId = hashSessionToken(sessionToken);
  const ttlMs = rememberSession ? REMEMBER_SESSION_TTL_MS : DEFAULT_SESSION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttlMs);

  await db.collection(SESSION_COLLECTION).doc(sessionId).set({
    model_id: model.id,
    email: model.email,
    created_at: FieldValue.serverTimestamp(),
    expires_at: Timestamp.fromDate(expiresAt),
    remember_session: rememberSession,
    user_agent: req.get("user-agent") || ""
  });

  appendSessionCookie(res, req, sessionToken, expiresAt);

  return {
    sessionId,
    expiresAt
  };
}

async function revokeCurrentSession(req, res) {
  const sessionToken = getSessionTokenFromRequest(req);
  const db = getDb();

  if (sessionToken) {
    const sessionId = hashSessionToken(sessionToken);
    await db.collection(SESSION_COLLECTION).doc(sessionId).delete().catch(() => {});
  }

  clearSessionCookie(res, req);
}

async function getAuthenticatedModel(req) {
  const sessionToken = getSessionTokenFromRequest(req);

  if (!sessionToken) {
    return null;
  }

  const db = getDb();
  const sessionId = hashSessionToken(sessionToken);
  const sessionSnapshot = await db.collection(SESSION_COLLECTION).doc(sessionId).get();

  if (!sessionSnapshot.exists) {
    return null;
  }

  const sessionData = sessionSnapshot.data() || {};
  const expiresAtTimestamp = sessionData.expires_at;
  const expiresAt =
    expiresAtTimestamp && typeof expiresAtTimestamp.toDate === "function" ?
      expiresAtTimestamp.toDate() :
      null;

  if (!expiresAt || expiresAt.getTime() <= Date.now()) {
    await db.collection(SESSION_COLLECTION).doc(sessionId).delete().catch(() => {});
    return null;
  }

  const modelId = typeof sessionData.model_id === "string" ? sessionData.model_id : "";

  if (!modelId) {
    await db.collection(SESSION_COLLECTION).doc(sessionId).delete().catch(() => {});
    return null;
  }

  const modelSnapshot = await db.collection(MODEL_COLLECTION).doc(modelId).get();

  if (!modelSnapshot.exists) {
    await db.collection(SESSION_COLLECTION).doc(sessionId).delete().catch(() => {});
    return null;
  }

  const model = normalizeModelDocument(modelSnapshot);

  if (!model.is_approved) {
    await db.collection(SESSION_COLLECTION).doc(sessionId).delete().catch(() => {});
    return null;
  }

  return {
    sessionId,
    expiresAt,
    model
  };
}

async function requireModelAuth(req) {
  const authenticated = await getAuthenticatedModel(req);

  if (!authenticated) {
    throw new HttpError(401, "Authentication is required.");
  }

  return authenticated;
}

async function requireAdminModelAuth(req) {
  const authenticated = await requireModelAuth(req);

  if (!authenticated.model || authenticated.model.is_admin !== true) {
    throw new HttpError(403, "Admin access is required.");
  }

  return authenticated;
}

function resolvePostLoginPath(rawValue) {
  if (typeof rawValue !== "string") {
    return "/dashboard";
  }

  const trimmed = rawValue.trim();

  if (!ALLOWED_REDIRECT_PATHS.has(trimmed)) {
    return "/dashboard";
  }

  return trimmed;
}

module.exports = {
  HttpError,
  clearSessionCookie,
  createModelSession,
  findApprovedModelByCredentials,
  getAuthenticatedModel,
  normalizeModelDocument,
  requireAdminModelAuth,
  requireModelAuth,
  resolvePostLoginPath,
  revokeCurrentSession,
  setNoStore
};

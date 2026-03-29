const crypto = require("crypto");
const functions = require("firebase-functions/v1");
const {getDb, getFirestoreLib, getStorageBucket} = require("./firebase");
const {
  PROFILE_IMAGE_DERIVATIVE_OPTIONS,
  assertSupportedImageContentType,
  createDisplayImageDerivative,
  validateStoredImageMetadata
} = require("./imageDerivatives");
const {
  sanitizeMultiline,
  sanitizeSingleLine,
  sendJson,
  validateEmail,
  validateSocialLink
} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  normalizeModelDocument,
  requireModelAuth,
  setNoStore
} = require("./auth");

const MODEL_COLLECTION = "model";
const POST_COLLECTION = "post";
const DOWNLOAD_URL_BASE = "https://firebasestorage.googleapis.com/v0/b/";
const PROFILE_IMAGE_UPLOAD_TTL_MS = 1000 * 60 * 15;
const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MODEL_UPDATE_KEYS = new Set([
  "full_legal_name",
  "stage_name",
  "country",
  "email",
  "social_link",
  "about",
  "crypto_wallet_address",
  "profile_image_storage_path"
]);
const ALLOWED_PROFILE_IMAGE_UPLOAD_KEYS = new Set(["name", "type", "size"]);
const PROFILE_IMAGE_EXTENSION_MAP = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/avif": ".avif"
};

function ensureJsonRequest(req) {
  if (!req.is("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json.");
  }
}

function ensureObjectPayload(req) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  return req.body;
}

function rejectUnknownKeys(payload, allowedKeys) {
  const unknownKeys = Object.keys(payload).filter((key) => !allowedKeys.has(key));

  if (unknownKeys.length) {
    throw new HttpError(400, "Unexpected fields were submitted.");
  }
}

function hasOwn(payload, key) {
  return Object.prototype.hasOwnProperty.call(payload, key);
}

function normalizePositiveInteger(value, label) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsedNumber = Math.round(value);

    if (parsedNumber <= 0) {
      throw new HttpError(400, label + " must be greater than zero.");
    }

    return parsedNumber;
  }

  if (typeof value === "string" && value.trim()) {
    const parsedNumber = Number.parseInt(value, 10);

    if (!Number.isFinite(parsedNumber) || parsedNumber <= 0) {
      throw new HttpError(400, label + " must be greater than zero.");
    }

    return parsedNumber;
  }

  throw new HttpError(400, label + " is required.");
}

function getFileExtension(fileName, contentType) {
  const normalizedName = typeof fileName === "string" ? fileName.normalize("NFKD") : "";
  const extensionMatch = normalizedName.match(/\.([a-zA-Z0-9]{1,10})$/);

  if (extensionMatch) {
    return "." + extensionMatch[1].toLowerCase();
  }

  return PROFILE_IMAGE_EXTENSION_MAP[contentType] || "";
}

function buildProfileImageStoragePath(modelId, fileName, contentType) {
  return "profile/" + modelId + "/original/" + crypto.randomUUID() + getFileExtension(fileName, contentType);
}

function buildDownloadUrl(bucketName, storagePath, token) {
  return (
    DOWNLOAD_URL_BASE +
    encodeURIComponent(bucketName) +
    "/o/" +
    encodeURIComponent(storagePath) +
    "?alt=media&token=" +
    encodeURIComponent(token)
  );
}

function getErrorMessage(error) {
  return error && typeof error.message === "string" ? error.message : "";
}

function shouldFallbackToResumableUpload(error) {
  const message = getErrorMessage(error);

  if (!message) {
    return false;
  }

  return (
    /signblob/i.test(message) ||
    /cannot sign data/i.test(message) ||
    /private[_ ]key/i.test(message) ||
    /client_email/i.test(message) ||
    /service account token creator/i.test(message) ||
    /failed to sign/i.test(message)
  );
}

async function createUploadUrl(bucket, storagePath, contentType, expiresAt, req) {
  const fileRef = bucket.file(storagePath);

  try {
    const [uploadUrl] = await fileRef.getSignedUrl({
      version: "v4",
      action: "write",
      expires: expiresAt,
      contentType
    });

    return uploadUrl;
  } catch (error) {
    if (!shouldFallbackToResumableUpload(error)) {
      throw error;
    }

    const origin = typeof req.get === "function" ? req.get("origin") || "" : "";
    const options = {
      metadata: {
        contentType
      }
    };

    if (origin) {
      options.origin = origin;
    }

    console.warn("Signed profile image upload URL failed; falling back to resumable upload.", {
      storagePath,
      message: getErrorMessage(error)
    });

    const [uploadUrl] = await fileRef.createResumableUpload(options);
    return uploadUrl;
  }
}

async function ensureDownloadToken(fileRef, metadata) {
  const currentMetadata = metadata && metadata.metadata && typeof metadata.metadata === "object" ?
    metadata.metadata :
    {};
  const existingTokenValue =
    typeof currentMetadata.firebaseStorageDownloadTokens === "string" ?
      currentMetadata.firebaseStorageDownloadTokens.split(",")[0].trim() :
      "";

  if (existingTokenValue) {
    return {
      token: existingTokenValue,
      metadata
    };
  }

  const newToken = crypto.randomUUID();

  await fileRef.setMetadata({
    cacheControl: "public,max-age=31536000,immutable",
    metadata: {
      ...currentMetadata,
      firebaseStorageDownloadTokens: newToken
    }
  });

  const [updatedMetadata] = await fileRef.getMetadata();

  return {
    token: newToken,
    metadata: updatedMetadata
  };
}

function validateStoredProfileImage(metadata) {
  return validateStoredImageMetadata(metadata, {
    label: "Profile image",
    maxBytes: MAX_PROFILE_IMAGE_BYTES
  });
}

function parseProfileImageUploadPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_PROFILE_IMAGE_UPLOAD_KEYS);

  const name = sanitizeSingleLine(payload.name, {
    label: "Profile Image Name",
    required: true,
    minLength: 1,
    maxLength: 240
  });
  const contentType = sanitizeSingleLine(payload.type, {
    label: "Profile Image Content Type",
    required: true,
    minLength: 3,
    maxLength: 160
  }).toLowerCase();
  const sizeBytes = normalizePositiveInteger(payload.size, "Profile Image Size");

  if (!contentType.startsWith("image/")) {
    throw new HttpError(400, "Profile image must be an image file.");
  }

  assertSupportedImageContentType(contentType, "Profile image");

  if (sizeBytes > MAX_PROFILE_IMAGE_BYTES) {
    throw new HttpError(400, "Profile image exceeds the 10 MB size limit.");
  }

  return {
    name,
    contentType,
    sizeBytes
  };
}

function parseModelUpdatePayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_MODEL_UPDATE_KEYS);

  return {
    fullLegalName: hasOwn(payload, "full_legal_name") ?
      sanitizeSingleLine(payload.full_legal_name, {
        label: "Legal Name",
        required: false,
        maxLength: 160
      }) :
      undefined,
    stageName: hasOwn(payload, "stage_name") ?
      sanitizeSingleLine(payload.stage_name, {
        label: "Stage Name",
        required: false,
        maxLength: 160
      }) :
      undefined,
    country: hasOwn(payload, "country") ?
      sanitizeSingleLine(payload.country, {
        label: "Country",
        required: false,
        maxLength: 120
      }) :
      undefined,
    email: hasOwn(payload, "email") ? validateEmail(payload.email) : undefined,
    socialLink: hasOwn(payload, "social_link") ? validateSocialLink(payload.social_link) || "" : undefined,
    about: hasOwn(payload, "about") ?
      sanitizeMultiline(payload.about, {
        label: "About",
        required: false,
        maxLength: 2000
      }) :
      undefined,
    cryptoWalletAddress: hasOwn(payload, "crypto_wallet_address") ?
      sanitizeSingleLine(payload.crypto_wallet_address, {
        label: "Crypto Wallet Address",
        required: false,
        maxLength: 240
      }) :
      undefined,
    profileImageStoragePath: hasOwn(payload, "profile_image_storage_path") ?
      sanitizeSingleLine(payload.profile_image_storage_path, {
        label: "Profile Image Storage Path",
        required: false,
        minLength: 3,
        maxLength: 500
      }) :
      undefined
  };
}

async function resolveStoredProfileImage(bucket, modelId, storagePath) {
  if (!storagePath) {
    throw new HttpError(400, "Profile image path is required.");
  }

  const expectedPrefix = "profile/" + modelId + "/original/";

  if (!storagePath.startsWith(expectedPrefix)) {
    throw new HttpError(403, "Profile image does not belong to the current account.");
  }

  const fileRef = bucket.file(storagePath);
  const [exists] = await fileRef.exists();

  if (!exists) {
    throw new HttpError(400, "Uploaded profile image could not be found.");
  }

  const [metadata] = await fileRef.getMetadata();
  validateStoredProfileImage(metadata);
  const displayImage = await createDisplayImageDerivative(
    bucket,
    storagePath,
    PROFILE_IMAGE_DERIVATIVE_OPTIONS
  );
  const displayFileRef = bucket.file(displayImage.storagePath);
  const [displayMetadata] = await displayFileRef.getMetadata();
  const {token} = await ensureDownloadToken(displayFileRef, displayMetadata);

  return {
    originalStoragePath: storagePath,
    storagePath: displayImage.storagePath,
    downloadUrl: buildDownloadUrl(bucket.name, displayImage.storagePath, token)
  };
}

async function deletePreviousProfileImageAssets(bucket, previousPaths, nextPaths) {
  const nextPathSet = new Set((Array.isArray(nextPaths) ? nextPaths : []).filter(Boolean));
  const uniquePreviousPaths = Array.from(new Set((Array.isArray(previousPaths) ? previousPaths : []).filter(Boolean)));

  await Promise.all(uniquePreviousPaths.map(async (storagePath) => {
    if (nextPathSet.has(storagePath)) {
      return;
    }

    await bucket.file(storagePath).delete({ignoreNotFound: true}).catch(() => {});
  }));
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

async function getModelPostCount(modelId) {
  if (!modelId) {
    return 0;
  }

  const snapshot = await getDb()
    .collection(POST_COLLECTION)
    .where("model_id", "==", modelId)
    .select("is_deleted")
    .get();

  let postCount = 0;

  snapshot.forEach((documentSnapshot) => {
    const data = documentSnapshot.data() || {};

    if (data.is_deleted !== true) {
      postCount += 1;
    }
  });

  return postCount;
}

async function buildCurrentModelResponse(model) {
  return {
    ...model,
    post_count: await getModelPostCount(model && model.id ? model.id : "")
  };
}

async function updateCurrentModel(req, res) {
  const authenticated = await requireModelAuth(req);
  const payload = parseModelUpdatePayload(req);
  const modelRef = getDb().collection(MODEL_COLLECTION).doc(authenticated.model.id);
  const [bucket, currentSnapshot] = await Promise.all([
    getStorageBucket(),
    modelRef.get()
  ]);

  if (!currentSnapshot.exists) {
    throw new HttpError(404, "Model account could not be found.");
  }

  const currentData = currentSnapshot.data() || {};
  const {FieldValue} = getFirestoreLib();
  const updates = {
    updated_at: FieldValue.serverTimestamp()
  };
  let nextProfileImageOriginalPath =
    typeof currentData.profile_image_original_path === "string" ? currentData.profile_image_original_path : "";
  let nextProfileImagePath =
    typeof currentData.profile_image_path === "string" ? currentData.profile_image_path : "";
  let nextProfileImageUrl =
    typeof currentData.profile_image_url === "string" ? currentData.profile_image_url : "";

  if (payload.fullLegalName !== undefined) {
    updates.full_legal_name = payload.fullLegalName;
  }

  if (payload.stageName !== undefined) {
    updates.stage_name = payload.stageName;
  }

  if (payload.country !== undefined) {
    updates.country = payload.country;
  }

  if (payload.email !== undefined) {
    updates.email = payload.email;
  }

  if (payload.socialLink !== undefined) {
    updates.social_link = payload.socialLink;
  }

  if (payload.about !== undefined) {
    updates.about = payload.about;
  }

  if (payload.cryptoWalletAddress !== undefined) {
    updates.crypto_wallet_address = payload.cryptoWalletAddress;
  }

  if (payload.profileImageStoragePath !== undefined) {
    const profileImage = await resolveStoredProfileImage(
      bucket,
      authenticated.model.id,
      payload.profileImageStoragePath
    );
    nextProfileImageOriginalPath = profileImage.originalStoragePath;
    nextProfileImagePath = profileImage.storagePath;
    nextProfileImageUrl = profileImage.downloadUrl;
    updates.profile_image_original_path = nextProfileImageOriginalPath;
    updates.profile_image_path = nextProfileImagePath;
    updates.profile_image_url = nextProfileImageUrl;
  }

  await modelRef.set(updates, {merge: true});
  await deletePreviousProfileImageAssets(
    bucket,
    [
      typeof currentData.profile_image_path === "string" ? currentData.profile_image_path : "",
      typeof currentData.profile_image_original_path === "string" ? currentData.profile_image_original_path : ""
    ],
    [nextProfileImagePath, nextProfileImageOriginalPath]
  );

  const updatedSnapshot = await modelRef.get();

  setNoStore(res);
  sendJson(res, 200, {
    ok: true,
    message: "Settings saved successfully.",
    model: await buildCurrentModelResponse(normalizeModelDocument(updatedSnapshot))
  });
}

const getCurrentModel = functions.region("us-central1").https.onRequest(async (req, res) => {
  if (req.method === "OPTIONS") {
    setNoStore(res);
    sendJson(res, 204);
    return;
  }

  try {
    if (req.method === "GET") {
      const authenticated = await requireModelAuth(req);

      setNoStore(res);
      sendJson(res, 200, {
        ok: true,
        model: await buildCurrentModelResponse(authenticated.model)
      });
      return;
    }

    if (req.method === "POST") {
      await updateCurrentModel(req, res);
      return;
    }

    setNoStore(res);
    sendJson(res, 405, {error: "Method not allowed."});
  } catch (error) {
    console.error("Model request failed", error);
    sendError(res, req, error);
  }
});

const prepareProfileImageUpload = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const payload = parseProfileImageUploadPayload(req);
    const bucket = await getStorageBucket();
    const expiresAt = Date.now() + PROFILE_IMAGE_UPLOAD_TTL_MS;
    const storagePath = buildProfileImageStoragePath(
      authenticated.model.id,
      payload.name,
      payload.contentType
    );
    const uploadUrl = await createUploadUrl(
      bucket,
      storagePath,
      payload.contentType,
      expiresAt,
      req
    );

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      expires_at: new Date(expiresAt).toISOString(),
      upload: {
        name: payload.name,
        content_type: payload.contentType,
        size: payload.sizeBytes,
        storage_path: storagePath,
        upload_url: uploadUrl
      }
    });
  } catch (error) {
    console.error("Failed to prepare profile image upload", error);
    sendError(res, req, error);
  }
});

module.exports = {
  getCurrentModel,
  prepareProfileImageUpload
};

const crypto = require("crypto");
const functions = require("firebase-functions/v1");
const {getDb, getFirestoreLib, getStorageBucket} = require("./firebase");
const {sanitizeMultiline, sanitizeSingleLine, sendJson} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  requireModelAuth,
  setNoStore
} = require("./auth");

const POST_COLLECTION = "post";
const POST_TYPES = new Set(["photo", "video", "carousel"]);
const ALLOWED_PREPARE_KEYS = new Set(["type", "files"]);
const ALLOWED_CREATE_KEYS = new Set(["draft_id", "type", "caption", "media"]);
const MAX_CAPTION_LENGTH = 2000;
const MAX_CAROUSEL_ITEMS = 10;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const SIGNED_UPLOAD_TTL_MS = 1000 * 60 * 15;
const DOWNLOAD_URL_BASE = "https://firebasestorage.googleapis.com/v0/b/";

const MIME_EXTENSION_MAP = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "video/ogg": ".ogv"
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

function resolvePostType(rawValue) {
  const type = sanitizeSingleLine(rawValue, {
    label: "Post Type",
    required: true,
    minLength: 3,
    maxLength: 32
  }).toLowerCase();

  if (!POST_TYPES.has(type)) {
    throw new HttpError(400, "Post type must be photo, video, or carousel.");
  }

  return type;
}

function getPostTypeConfig(type) {
  if (type === "video") {
    return {
      minFiles: 1,
      maxFiles: 1,
      mediaPrefix: "video/",
      maxBytes: MAX_VIDEO_BYTES
    };
  }

  if (type === "carousel") {
    return {
      minFiles: 2,
      maxFiles: MAX_CAROUSEL_ITEMS,
      mediaPrefix: "image/",
      maxBytes: MAX_IMAGE_BYTES
    };
  }

  return {
    minFiles: 1,
    maxFiles: 1,
    mediaPrefix: "image/",
    maxBytes: MAX_IMAGE_BYTES
  };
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

function normalizeClientFile(file, index) {
  if (!file || typeof file !== "object" || Array.isArray(file)) {
    throw new HttpError(400, "Each media item must be an object.");
  }

  return {
    index,
    name: sanitizeSingleLine(file.name, {
      label: "Media File Name",
      required: true,
      minLength: 1,
      maxLength: 240
    }),
    contentType: sanitizeSingleLine(file.type || file.content_type, {
      label: "Media Content Type",
      required: true,
      minLength: 3,
      maxLength: 160
    }).toLowerCase(),
    sizeBytes: normalizePositiveInteger(file.size, "Media Size"),
    storagePath:
      typeof file.storage_path === "string" && file.storage_path.trim() ?
        sanitizeSingleLine(file.storage_path, {
          label: "Storage Path",
          required: true,
          minLength: 3,
          maxLength: 500
        }) :
        ""
  };
}

function validateFilesForType(type, files) {
  const config = getPostTypeConfig(type);

  if (files.length < config.minFiles) {
    throw new HttpError(400, "This post type needs more media files.");
  }

  if (files.length > config.maxFiles) {
    throw new HttpError(400, "Too many files were selected for this post type.");
  }

  files.forEach((file) => {
    if (!file.contentType.startsWith(config.mediaPrefix)) {
      throw new HttpError(400, "One or more files do not match the selected post type.");
    }

    if (file.sizeBytes > config.maxBytes) {
      throw new HttpError(400, "One or more files exceed the allowed upload size.");
    }
  });
}

function parsePrepareUploadsPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_PREPARE_KEYS);

  if (!Array.isArray(payload.files)) {
    throw new HttpError(400, "Files must be submitted as an array.");
  }

  const type = resolvePostType(payload.type);
  const files = payload.files.map(normalizeClientFile);
  validateFilesForType(type, files);

  return {
    type,
    files
  };
}

function parseCreatePostPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_CREATE_KEYS);

  if (!Array.isArray(payload.media)) {
    throw new HttpError(400, "Media must be submitted as an array.");
  }

  const type = resolvePostType(payload.type);
  const media = payload.media.map(normalizeClientFile);
  validateFilesForType(type, media);

  return {
    draftId: sanitizeSingleLine(payload.draft_id, {
      label: "Draft ID",
      required: true,
      minLength: 6,
      maxLength: 120
    }),
    type,
    caption: sanitizeMultiline(payload.caption, {
      label: "Caption",
      required: false,
      maxLength: MAX_CAPTION_LENGTH
    }),
    media
  };
}

function getFileExtension(fileName, contentType) {
  const normalizedName = typeof fileName === "string" ? fileName.normalize("NFKD") : "";
  const extensionMatch = normalizedName.match(/\.([a-zA-Z0-9]{1,10})$/);

  if (extensionMatch) {
    return "." + extensionMatch[1].toLowerCase();
  }

  return MIME_EXTENSION_MAP[contentType] || "";
}

function buildStorageFileName(fileName, contentType, index) {
  const normalizedBase = typeof fileName === "string" ? fileName.normalize("NFKD") : "";
  const baseName = normalizedBase.replace(/\.[^.]+$/, "");
  const safeBase = baseName
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const extension = getFileExtension(fileName, contentType);

  return String(index + 1).padStart(2, "0") + "-" + (safeBase || "asset") + extension;
}

function buildStoragePath(modelId, draftId, fileName, contentType, index) {
  return "post/" + modelId + "/" + draftId + "/" + buildStorageFileName(fileName, contentType, index);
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

function validateStoredObject(type, mediaItem, metadata) {
  const config = getPostTypeConfig(type);
  const storedSize = Number.parseInt(metadata.size, 10);
  const storedContentType =
    typeof metadata.contentType === "string" ? metadata.contentType.toLowerCase() : "";

  if (!storedContentType.startsWith(config.mediaPrefix)) {
    throw new HttpError(400, "Uploaded media does not match the selected post type.");
  }

  if (!Number.isFinite(storedSize) || storedSize <= 0) {
    throw new HttpError(400, "Uploaded media is empty or unavailable.");
  }

  if (storedSize > config.maxBytes) {
    throw new HttpError(400, "Uploaded media exceeds the allowed size limit.");
  }

  if (mediaItem.contentType !== storedContentType) {
    throw new HttpError(400, "Uploaded media content type does not match the prepared upload.");
  }

  return {
    storedSize,
    storedContentType
  };
}

function buildModelSnapshot(model) {
  return {
    id: model.id,
    email: model.email,
    full_legal_name: model.full_legal_name,
    stage_name: model.stage_name,
    handle: model.handle,
    initials: model.initials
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

const preparePostUploads = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const payload = parsePrepareUploadsPayload(req);
    const bucket = getStorageBucket();
    const draftId = getDb().collection(POST_COLLECTION).doc().id;
    const expiresAt = Date.now() + SIGNED_UPLOAD_TTL_MS;

    const uploads = await Promise.all(payload.files.map(async (file) => {
      const storagePath = buildStoragePath(
        authenticated.model.id,
        draftId,
        file.name,
        file.contentType,
        file.index
      );
      const [uploadUrl] = await bucket.file(storagePath).getSignedUrl({
        version: "v4",
        action: "write",
        expires: expiresAt,
        contentType: file.contentType
      });

      return {
        name: file.name,
        content_type: file.contentType,
        size: file.sizeBytes,
        storage_path: storagePath,
        upload_url: uploadUrl
      };
    }));

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      draft_id: draftId,
      expires_at: new Date(expiresAt).toISOString(),
      uploads
    });
  } catch (error) {
    console.error("Failed to prepare post uploads", error);
    sendError(res, req, error);
  }
});

const createPost = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const payload = parseCreatePostPayload(req);
    const bucket = getStorageBucket();
    const expectedPrefix = "post/" + authenticated.model.id + "/" + payload.draftId + "/";
    const postReference = getDb().collection(POST_COLLECTION).doc(payload.draftId);
    const existingSnapshot = await postReference.get();

    if (existingSnapshot.exists) {
      throw new HttpError(409, "This upload draft has already been submitted.");
    }

    const media = await Promise.all(payload.media.map(async (item, index) => {
      if (!item.storagePath.startsWith(expectedPrefix)) {
        throw new HttpError(400, "Uploaded media does not belong to the current model.");
      }

      const fileRef = bucket.file(item.storagePath);
      let metadata;

      try {
        [metadata] = await fileRef.getMetadata();
      } catch (error) {
        if (error && (error.code === 404 || error.code === 412)) {
          throw new HttpError(400, "One or more uploaded files could not be found.");
        }

        throw error;
      }

      const {storedSize, storedContentType} = validateStoredObject(payload.type, item, metadata);
      const downloadToken = await ensureDownloadToken(fileRef, metadata);

      return {
        index,
        original_name: item.name,
        storage_path: item.storagePath,
        bucket: bucket.name,
        content_type: storedContentType,
        size_bytes: storedSize,
        download_url: buildDownloadUrl(bucket.name, item.storagePath, downloadToken.token)
      };
    }));

    const {FieldValue} = getFirestoreLib();
    const modelSnapshot = buildModelSnapshot(authenticated.model);

    await postReference.set({
      model_id: authenticated.model.id,
      model_snapshot: modelSnapshot,
      post_type: payload.type,
      caption: payload.caption,
      media_count: media.length,
      media,
      review_status: "pending",
      is_approved: false,
      is_appoved: false,
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
      submitted_at: FieldValue.serverTimestamp()
    });

    setNoStore(res);
    sendJson(res, 201, {
      ok: true,
      id: payload.draftId,
      message: "Your post has been sent for review.",
      post: {
        id: payload.draftId,
        post_type: payload.type,
        caption: payload.caption,
        media_count: media.length,
        media,
        review_status: "pending",
        model: modelSnapshot
      }
    });
  } catch (error) {
    console.error("Failed to create post", error);
    sendError(res, req, error);
  }
});

module.exports = {
  createPost,
  preparePostUploads
};

const crypto = require("crypto");
const functions = require("firebase-functions/v1");
const sharp = require("sharp");
const {getDb, getFirestoreLib, getStorageBucket} = require("./firebase");
const {
  POST_IMAGE_DERIVATIVE_OPTIONS,
  assertSupportedImageContentType,
  createDisplayImageDerivative
} = require("./imageDerivatives");
const {sanitizeMultiline, sanitizeSingleLine, sendJson} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  requireAdminModelAuth,
  requireModelAuth,
  setNoStore
} = require("./auth");

const POST_COLLECTION = "post";
const NOTIFICATION_COLLECTION = "notification";
const PAYOUT_REQUEST_COLLECTION = "payoutr";
const POST_TYPES = new Set(["photo", "video", "carousel"]);
const ALLOWED_PREPARE_KEYS = new Set(["type", "files"]);
const ALLOWED_CREATE_KEYS = new Set(["draft_id", "type", "caption", "media"]);
const ALLOWED_DELETE_KEYS = new Set(["post_id"]);
const ALLOWED_ADMIN_LIKE_KEYS = new Set(["post_id"]);
const ALLOWED_ADMIN_TIP_KEYS = new Set(["post_id", "amount"]);
const ALLOWED_ADMIN_REPORT_CONTENT_KEYS = new Set(["post_id", "message"]);
const ALLOWED_ADMIN_DOWNLOAD_QUERY_KEYS = new Set(["post_id", "media_index"]);
const ALLOWED_ADMIN_WEBP_KEYS = new Set(["post_id", "media_index", "watermark_url"]);
const ALLOWED_FEED_MEDIA_QUERY_KEYS = new Set(["post_id", "media_index"]);
const MAX_CAPTION_LENGTH = 2000;
const MAX_REPORT_CONTENT_MESSAGE_LENGTH = 1200;
const MAX_CAROUSEL_ITEMS = 10;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const DEFAULT_POST_PAGE_SIZE = 6;
const MAX_POST_PAGE_SIZE = 12;
const SIGNED_UPLOAD_TTL_MS = 1000 * 60 * 15;
const DOWNLOAD_URL_BASE = "https://firebasestorage.googleapis.com/v0/b/";
const POST_LIKE_EARNING_RATE = 0.1;
const SOCIAL_IMAGE_MAX_DIMENSION = 1400;
const SOCIAL_IMAGE_MAX_BYTES = 200 * 1024;

const MIME_EXTENSION_MAP = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/avif": ".avif",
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

function normalizeCurrencyAmount(value, label) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const normalizedAmount = Math.round(value * 100) / 100;

    if (normalizedAmount <= 0) {
      throw new HttpError(400, label + " must be greater than zero.");
    }

    return normalizedAmount;
  }

  if (typeof value === "string") {
    const normalizedValue = sanitizeSingleLine(value, {
      label,
      required: true,
      minLength: 1,
      maxLength: 32
    }).replace(/,/g, "");

    if (!/^\d+(\.\d{1,2})?$/.test(normalizedValue)) {
      throw new HttpError(400, label + " must be a valid amount with up to 2 decimals.");
    }

    const parsedValue = Number(normalizedValue);

    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      throw new HttpError(400, label + " must be greater than zero.");
    }

    return Math.round(parsedValue * 100) / 100;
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

    if (config.mediaPrefix === "image/") {
      assertSupportedImageContentType(file.contentType, "post image");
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

function parseDeletePostPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_DELETE_KEYS);

  return {
    postId: sanitizeSingleLine(payload.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    })
  };
}

function parseAdminLikePostPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_ADMIN_LIKE_KEYS);

  return {
    postId: sanitizeSingleLine(payload.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    })
  };
}

function parseAdminTipPostPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_ADMIN_TIP_KEYS);

  return {
    postId: sanitizeSingleLine(payload.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    }),
    amount: normalizeCurrencyAmount(payload.amount, "Tip Amount")
  };
}

function parseAdminReportContentPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_ADMIN_REPORT_CONTENT_KEYS);

  return {
    postId: sanitizeSingleLine(payload.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    }),
    message: sanitizeMultiline(payload.message, {
      label: "Report Message",
      required: true,
      minLength: 6,
      maxLength: MAX_REPORT_CONTENT_MESSAGE_LENGTH
    })
  };
}

function normalizeMediaIndex(value) {
  if (value === undefined || value === null || value === "") {
    throw new HttpError(400, "Media index is required.");
  }

  const normalizedValue = String(value).trim();

  if (!/^\d+$/.test(normalizedValue)) {
    throw new HttpError(400, "Media index must be a non-negative integer.");
  }

  return Number.parseInt(normalizedValue, 10);
}

function normalizePageSize(value) {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_POST_PAGE_SIZE;
  }

  const parsed = Number.parseInt(String(value), 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new HttpError(400, "Page size must be a positive integer.");
  }

  return Math.min(parsed, MAX_POST_PAGE_SIZE);
}

function normalizeCursor(value) {
  if (value === undefined || value === null || value === "") {
    return "";
  }

  if (typeof value !== "string") {
    throw new HttpError(400, "Cursor must be a string.");
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return "";
  }

  if (trimmed.length < 6 || trimmed.length > 160) {
    throw new HttpError(400, "Cursor is invalid.");
  }

  return trimmed;
}

function parseListPostsQuery(req) {
  return {
    limit: normalizePageSize(req.query && req.query.limit),
    cursor: normalizeCursor(req.query && req.query.cursor)
  };
}

function parseAdminDownloadOriginalQuery(req) {
  const query = req.query && typeof req.query === "object" ? req.query : {};
  const unknownKeys = Object.keys(query).filter((key) => !ALLOWED_ADMIN_DOWNLOAD_QUERY_KEYS.has(key));

  if (unknownKeys.length) {
    throw new HttpError(400, "Unexpected query parameters were submitted.");
  }

  return {
    postId: sanitizeSingleLine(query.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    }),
    mediaIndex: normalizeMediaIndex(query.media_index)
  };
}

function parseFeedMediaQuery(req) {
  const query = req.query && typeof req.query === "object" ? req.query : {};
  const unknownKeys = Object.keys(query).filter((key) => !ALLOWED_FEED_MEDIA_QUERY_KEYS.has(key));

  if (unknownKeys.length) {
    throw new HttpError(400, "Unexpected query parameters were submitted.");
  }

  return {
    postId: sanitizeSingleLine(query.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    }),
    mediaIndex: normalizeMediaIndex(query.media_index)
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
  return "post/" + modelId + "/" + draftId + "/original/" + buildStorageFileName(fileName, contentType, index);
}

function sanitizeDownloadFileName(fileName, fallbackName) {
  const fallback = typeof fallbackName === "string" && fallbackName.trim() ? fallbackName.trim() : "download";
  const normalizedValue =
    typeof fileName === "string" && fileName.trim() ?
      fileName.normalize("NFKC").trim() :
      "";
  const safeValue = normalizedValue
    .replace(/[\/\\?%*:|"<>]/g, "-")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim();

  return safeValue || fallback;
}

function buildContentDispositionHeader(fileName) {
  const safeFileName = sanitizeDownloadFileName(fileName, "download");
  const asciiFallback = safeFileName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "-")
    .replace(/["\\]/g, "-")
    .trim() || "download";

  return (
    'attachment; filename="' +
    asciiFallback +
    '"; filename*=UTF-8\'\'' +
    encodeURIComponent(safeFileName)
  );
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

function parseAdminWebpPayload(req) {
  ensureJsonRequest(req);
  const payload = ensureObjectPayload(req);
  rejectUnknownKeys(payload, ALLOWED_ADMIN_WEBP_KEYS);
  const watermarkUrl = sanitizeSingleLine(payload.watermark_url, {
    label: "Watermark URL",
    required: true,
    minLength: 4,
    maxLength: 300
  });

  return {
    postId: sanitizeSingleLine(payload.post_id, {
      label: "Post ID",
      required: true,
      minLength: 6,
      maxLength: 160
    }),
    mediaIndex: normalizeMediaIndex(payload.media_index),
    watermarkUrl
  };
}

function escapeSvgText(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function createSocialWebp(sourceBuffer, watermarkUrl) {
  const sourceMetadata = await sharp(sourceBuffer, {failOn: "error"}).metadata();

  if (!sourceMetadata.width || !sourceMetadata.height) {
    throw new HttpError(400, "Image dimensions could not be read.");
  }

  const autoOrientedWidth = sourceMetadata.autoOrient && sourceMetadata.autoOrient.width ?
    sourceMetadata.autoOrient.width :
    sourceMetadata.width;
  const autoOrientedHeight = sourceMetadata.autoOrient && sourceMetadata.autoOrient.height ?
    sourceMetadata.autoOrient.height :
    sourceMetadata.height;
  const initialScale = Math.min(
    1,
    SOCIAL_IMAGE_MAX_DIMENSION / autoOrientedWidth,
    SOCIAL_IMAGE_MAX_DIMENSION / autoOrientedHeight
  );
  let width = Math.max(1, Math.round(autoOrientedWidth * initialScale));
  let height = Math.max(1, Math.round(autoOrientedHeight * initialScale));

  for (let resizeAttempt = 0; resizeAttempt < 12; resizeAttempt += 1) {
    const resizedBuffer = await sharp(sourceBuffer, {failOn: "error"})
      .rotate()
      .resize(width, height, {fit: "inside", withoutEnlargement: true})
      .toBuffer();
    const resizedMetadata = await sharp(resizedBuffer).metadata();
    const outputWidth = resizedMetadata.width;
    const outputHeight = resizedMetadata.height;
    const fontSize = Math.max(12, Math.min(24, Math.round(Math.min(outputWidth, outputHeight) * 0.025)));
    const watermarkSvg = Buffer.from(
      '<svg width="' + outputWidth + '" height="' + outputHeight + '" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><filter id="watermark-shadow" x="-30%" y="-30%" width="160%" height="160%">' +
      '<feGaussianBlur in="SourceAlpha" stdDeviation="2" result="blur"/>' +
      '<feOffset in="blur" dx="1.5" dy="2" result="offsetBlur"/>' +
      '<feComponentTransfer in="offsetBlur"><feFuncA type="linear" slope="0.8"/></feComponentTransfer>' +
      '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>' +
      '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" ' +
      'font-family="Arial, sans-serif" font-size="' + fontSize + '" font-weight="500" ' +
      'fill="white" fill-opacity="0.78" stroke="black" stroke-opacity="0.48" stroke-width="1" ' +
      'paint-order="stroke fill" filter="url(#watermark-shadow)">' +
      escapeSvgText(watermarkUrl) + '</text></svg>'
    );
    const preparedImage = sharp(resizedBuffer)
      .composite([{input: watermarkSvg, gravity: "southeast"}]);

    let low = 10;
    let high = 95;
    let bestForSize = null;

    while (low <= high) {
      const quality = Math.floor((low + high) / 2);
      const candidate = await preparedImage.clone().webp({quality, effort: 6, smartSubsample: true}).toBuffer();

      if (candidate.length <= SOCIAL_IMAGE_MAX_BYTES) {
        bestForSize = candidate;
        low = quality + 1;
      } else {
        high = quality - 1;
      }
    }

    if (bestForSize) {
      return bestForSize;
    }

    width = Math.max(1, Math.round(width * 0.85));
    height = Math.max(1, Math.round(height * 0.85));
  }

  throw new HttpError(422, "The image could not be compressed below 200 KB.");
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

  if (config.mediaPrefix === "image/") {
    assertSupportedImageContentType(storedContentType, "post image");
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
    profile_image_url: model.profile_image_url,
    handle: model.handle,
    initials: model.initials
  };
}

function toIsoString(timestampValue) {
  if (!timestampValue || typeof timestampValue.toDate !== "function") {
    return "";
  }

  return timestampValue.toDate().toISOString();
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
    const parsedDate = new Date(value);

    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate;
    }
  }

  return null;
}

function getPayoutRequestDate(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }

  return (
    getDateFromTimestamp(data.requested_at) ||
    getDateFromTimestamp(data.created_at) ||
    getDateFromTimestamp(data.updated_at) ||
    getDateFromTimestamp(data.paid_at) ||
    getDateFromTimestamp(data.completed_at)
  );
}

function normalizeStoredMediaItem(item, index) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return null;
  }

  return {
    index,
    original_name: typeof item.original_name === "string" ? item.original_name : "",
    storage_path: typeof item.storage_path === "string" ? item.storage_path : "",
    bucket: typeof item.bucket === "string" ? item.bucket : "",
    content_type: typeof item.content_type === "string" ? item.content_type : "",
    size_bytes: Number.isFinite(item.size_bytes) ? item.size_bytes : 0,
    original_available:
      typeof item.original_storage_path === "string" && item.original_storage_path.trim().length > 0,
    download_url: typeof item.download_url === "string" ? item.download_url : ""
  };
}

function resolveOriginalPostMediaDownload(postData, mediaIndex) {
  const media = Array.isArray(postData.media) ? postData.media : [];

  if (mediaIndex < 0 || mediaIndex >= media.length) {
    throw new HttpError(404, "Original media could not be found.");
  }

  const mediaItem = media[mediaIndex];

  if (!mediaItem || typeof mediaItem !== "object" || Array.isArray(mediaItem)) {
    throw new HttpError(404, "Original media could not be found.");
  }

  const storagePath =
    typeof mediaItem.original_storage_path === "string" ? mediaItem.original_storage_path.trim() : "";

  if (!storagePath) {
    throw new HttpError(404, "Original media is unavailable for this post.");
  }

  const contentType =
    typeof mediaItem.original_content_type === "string" && mediaItem.original_content_type.trim() ?
      mediaItem.original_content_type.trim() :
      "application/octet-stream";
  const fallbackFileName = "original-" + String(mediaIndex + 1) + (getFileExtension("", contentType) || "");

  return {
    storagePath,
    contentType,
    fileName: sanitizeDownloadFileName(mediaItem.original_name, fallbackFileName)
  };
}

function resolveFeedPostMediaDownload(postData, mediaIndex) {
  const media = Array.isArray(postData.media) ? postData.media : [];

  if (mediaIndex < 0 || mediaIndex >= media.length) {
    throw new HttpError(404, "Post media could not be found.");
  }

  const mediaItem = media[mediaIndex];

  if (!mediaItem || typeof mediaItem !== "object" || Array.isArray(mediaItem)) {
    throw new HttpError(404, "Post media could not be found.");
  }

  const storagePath = typeof mediaItem.storage_path === "string" ? mediaItem.storage_path.trim() : "";

  if (!storagePath) {
    throw new HttpError(404, "Post media is unavailable.");
  }

  return {
    storagePath,
    contentType:
      typeof mediaItem.content_type === "string" && mediaItem.content_type.trim() ?
        mediaItem.content_type.trim() :
        "application/octet-stream"
  };
}

function pipeStorageStream(stream, res) {
  stream.on("error", (error) => {
    console.error("Post media stream failed", error);

    if (!res.headersSent) {
      res.status(500).end();
      return;
    }

    res.destroy(error);
  });
  stream.pipe(res);
}

async function streamStorageMedia(req, res, fileRef, contentType) {
  let metadata;

  try {
    [metadata] = await fileRef.getMetadata();
  } catch (error) {
    if (error && (error.code === 404 || error.code === 412)) {
      throw new HttpError(404, "Post media could not be found.");
    }

    throw error;
  }

  const sizeBytes = Number.parseInt(metadata.size, 10);
  const rangeHeader = typeof req.get === "function" ? req.get("range") || "" : "";

  setNoStore(res);
  res.set("Accept-Ranges", "bytes");
  res.set("Content-Type", contentType);

  if (rangeHeader && Number.isFinite(sizeBytes) && sizeBytes > 0) {
    const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);

    if (!rangeMatch) {
      res.set("Content-Range", "bytes */" + String(sizeBytes));
      res.status(416).end();
      return;
    }

    const requestedStart = rangeMatch[1] ? Number.parseInt(rangeMatch[1], 10) : 0;
    const requestedEnd = rangeMatch[2] ? Number.parseInt(rangeMatch[2], 10) : sizeBytes - 1;
    const start = Number.isFinite(requestedStart) ? requestedStart : 0;
    const end = Number.isFinite(requestedEnd) ? Math.min(requestedEnd, sizeBytes - 1) : sizeBytes - 1;

    if (start < 0 || end < start || start >= sizeBytes) {
      res.set("Content-Range", "bytes */" + String(sizeBytes));
      res.status(416).end();
      return;
    }

    res.status(206);
    res.set("Content-Range", "bytes " + start + "-" + end + "/" + String(sizeBytes));
    res.set("Content-Length", String(end - start + 1));
    pipeStorageStream(fileRef.createReadStream({start, end}), res);
    return;
  }

  if (Number.isFinite(sizeBytes) && sizeBytes > 0) {
    res.set("Content-Length", String(sizeBytes));
  }

  res.status(200);
  pipeStorageStream(fileRef.createReadStream(), res);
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

function normalizeStoredPost(documentSnapshot) {
  const data = documentSnapshot.data() || {};
  const media = Array.isArray(data.media) ?
    data.media.map(normalizeStoredMediaItem).filter(Boolean) :
    [];
  const metrics = extractStoredPostMetrics(data);

  return {
    id: documentSnapshot.id,
    model_id: typeof data.model_id === "string" ? data.model_id : "",
    model: data.model_snapshot && typeof data.model_snapshot === "object" ? data.model_snapshot : null,
    post_type: typeof data.post_type === "string" ? data.post_type : "",
    caption: typeof data.caption === "string" ? data.caption : "",
    media_count: Number.isFinite(data.media_count) ? data.media_count : media.length,
    media,
    likes_count: metrics.likes_count,
    tips_amount: metrics.tips_amount,
    earnings_amount: metrics.earnings_amount,
    review_status: typeof data.review_status === "string" ? data.review_status : "",
    is_content_reported: data.is_content_reported === true,
    content_report_text: typeof data.content_report_text === "string" ? data.content_report_text : "",
    content_reported_at: toIsoString(data.content_reported_at),
    is_approved: data.is_approved === true,
    is_deleted: data.is_deleted === true,
    created_at: toIsoString(data.created_at),
    updated_at: toIsoString(data.updated_at),
    submitted_at: toIsoString(data.submitted_at),
    deleted_at: toIsoString(data.deleted_at)
  };
}

function normalizeFeedPost(documentSnapshot) {
  const post = normalizeStoredPost(documentSnapshot);

  delete post.model_id;
  delete post.model;
  delete post.likes_count;
  delete post.tips_amount;
  delete post.earnings_amount;
  delete post.review_status;
  delete post.is_approved;

  post.media = Array.isArray(post.media) ?
    post.media.map((item, index) => ({
      index,
      content_type: typeof item.content_type === "string" ? item.content_type : "",
      size_bytes: Number.isFinite(item.size_bytes) ? item.size_bytes : 0,
      download_url:
        "/api/posts/feed-media?post_id=" +
        encodeURIComponent(post.id) +
        "&media_index=" +
        encodeURIComponent(String(index))
    })) :
    [];

  return post;
}

function isStoredPostDeleted(data) {
  return data && data.is_deleted === true;
}

async function getPostDashboardStats(postCollection, modelId) {
  const db = getDb();
  const [statsSnapshot, payoutRequestsSnapshot] = await Promise.all([
    postCollection
      .where("model_id", "==", modelId)
      .select(
        "is_deleted",
        "likes_count",
        "tips_amount"
      )
      .get(),
    db.collection(PAYOUT_REQUEST_COLLECTION)
      .where("model_id", "==", modelId)
      .get()
  ]);
  const latestPayoutRequestDate = payoutRequestsSnapshot.docs.reduce((latestDate, documentSnapshot) => {
    const requestDate = getPayoutRequestDate(documentSnapshot.data() || {});

    if (!requestDate) {
      return latestDate;
    }

    if (!latestDate || requestDate.getTime() > latestDate.getTime()) {
      return requestDate;
    }

    return latestDate;
  }, null);

  let earningEventsSnapshot = null;

  if (latestPayoutRequestDate) {
    earningEventsSnapshot = await db.collection(NOTIFICATION_COLLECTION)
      .where("model_id", "==", modelId)
      .orderBy("created_at", "desc")
      .get();
  }

  const stats = {
    active_posts: 0,
    review_posts: 0,
    total_earnings: 0,
    likes: 0,
    tips: 0,
    earnings_since: latestPayoutRequestDate ? latestPayoutRequestDate.toISOString() : ""
  };

  statsSnapshot.forEach((documentSnapshot) => {
    const data = documentSnapshot.data() || {};

    if (latestPayoutRequestDate) {
      if (!isStoredPostDeleted(data)) {
        stats.active_posts += 1;
      }

      return;
    }

    const metrics = extractStoredPostMetrics(data);

    stats.total_earnings += metrics.earnings_amount;
    stats.likes += metrics.likes_count * POST_LIKE_EARNING_RATE;
    stats.tips += metrics.tips_amount;

    if (isStoredPostDeleted(data)) {
      return;
    }

    stats.active_posts += 1;
  });

  if (earningEventsSnapshot) {
    earningEventsSnapshot.forEach((documentSnapshot) => {
      const data = documentSnapshot.data() || {};
      const createdAt = getDateFromTimestamp(data.created_at);

      if (!createdAt || createdAt.getTime() <= latestPayoutRequestDate.getTime()) {
        return;
      }

      const eventType =
        typeof data.event_type === "string" ? data.event_type :
          typeof data.type === "string" ? data.type :
            "";

      if (eventType === "post_like") {
        stats.likes += POST_LIKE_EARNING_RATE;
      }

      if (eventType === "post_tip") {
        stats.tips += normalizeAmountMetric(parseMetricNumber(data.tip_amount));
      }
    });

    stats.total_earnings = stats.likes + stats.tips;
  }

  stats.total_earnings = normalizeAmountMetric(stats.total_earnings);
  stats.likes = normalizeAmountMetric(stats.likes);
  stats.tips = normalizeAmountMetric(stats.tips);

  return stats;
}

async function resolvePostsCursorSnapshot(postCollection, cursor, modelId, allowedModelIds) {
  if (!cursor) {
    return null;
  }

  const cursorSnapshot = await postCollection.doc(cursor).get();

  if (!cursorSnapshot.exists) {
    throw new HttpError(400, "Cursor could not be found.");
  }

  const cursorData = cursorSnapshot.data() || {};

  if (modelId && cursorData.model_id !== modelId) {
    throw new HttpError(403, "Cursor does not belong to the current model.");
  }

  if (
    Array.isArray(allowedModelIds) &&
    allowedModelIds.length &&
    !allowedModelIds.includes(cursorData.model_id)
  ) {
    throw new HttpError(403, "Cursor does not belong to this feed.");
  }

  return cursorSnapshot;
}

async function listVisiblePostsPage(postCollection, limit, cursorSnapshot, options) {
  const modelId = options && typeof options.modelId === "string" ? options.modelId : "";
  const includeDeleted = options && options.includeDeleted === true;
  const modelIds =
    options && Array.isArray(options.modelIds) ?
      options.modelIds.filter((value) => typeof value === "string" && value) :
      [];
  const visibleDocuments = [];
  let pageCursorSnapshot = cursorSnapshot || null;

  while (visibleDocuments.length < limit + 1) {
    let query = postCollection;

    if (modelId) {
      query = query.where("model_id", "==", modelId);
    }

    if (!modelId && modelIds.length) {
      query = modelIds.length === 1 ?
        query.where("model_id", "==", modelIds[0]) :
        query.where("model_id", "in", modelIds.slice(0, 30));
    }

    query = query.orderBy("created_at", "desc").limit(limit + 1);

    if (pageCursorSnapshot) {
      query = query.startAfter(pageCursorSnapshot);
    }

    const snapshot = await query.get();

    if (snapshot.empty) {
      break;
    }

    snapshot.docs.forEach((documentSnapshot) => {
      if (visibleDocuments.length >= limit + 1) {
        return;
      }

      const data = documentSnapshot.data() || {};

      if (includeDeleted || !isStoredPostDeleted(data)) {
        visibleDocuments.push(documentSnapshot);
      }
    });

    if (visibleDocuments.length >= limit + 1 || snapshot.docs.length < limit + 1) {
      break;
    }

    pageCursorSnapshot = snapshot.docs[snapshot.docs.length - 1];
  }

  return visibleDocuments;
}

async function getAdminModelIds() {
  const snapshot = await getDb()
    .collection("model")
    .where("is_admin", "==", true)
    .limit(30)
    .get();

  return snapshot.docs.map((documentSnapshot) => documentSnapshot.id);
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

    console.warn("Signed upload URL failed; falling back to resumable upload session.", {
      storagePath,
      message: getErrorMessage(error)
    });

    const [uploadUrl] = await fileRef.createResumableUpload(options);
    return uploadUrl;
  }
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
    const bucket = await getStorageBucket();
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
      const uploadUrl = await createUploadUrl(
        bucket,
        storagePath,
        file.contentType,
        expiresAt,
        req
      );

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

const listPosts = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const {limit, cursor} = parseListPostsQuery(req);
    const postCollection = getDb().collection(POST_COLLECTION);
    const cursorSnapshot = await resolvePostsCursorSnapshot(postCollection, cursor, authenticated.model.id);

    const [pageDocuments, stats] = await Promise.all([
      listVisiblePostsPage(postCollection, limit, cursorSnapshot, {
        modelId: authenticated.model.id
      }),
      getPostDashboardStats(postCollection, authenticated.model.id)
    ]);
    const hasMore = pageDocuments.length > limit;
    const visiblePageDocuments = hasMore ? pageDocuments.slice(0, limit) : pageDocuments;
    const posts = visiblePageDocuments.map(normalizeStoredPost);

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      posts,
      stats,
      pagination: {
        limit,
        has_more: hasMore,
        next_cursor:
          hasMore && visiblePageDocuments.length ?
            visiblePageDocuments[visiblePageDocuments.length - 1].id :
            ""
      }
    });
  } catch (error) {
    console.error("Failed to list posts", error);
    sendError(res, req, error);
  }
});

const listAdminPosts = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    await requireAdminModelAuth(req);
    const {limit, cursor} = parseListPostsQuery(req);
    const postCollection = getDb().collection(POST_COLLECTION);
    const cursorSnapshot = await resolvePostsCursorSnapshot(postCollection, cursor, "");
    const pageDocuments = await listVisiblePostsPage(postCollection, limit, cursorSnapshot, {
      includeDeleted: true
    });
    const hasMore = pageDocuments.length > limit;
    const visiblePageDocuments = hasMore ? pageDocuments.slice(0, limit) : pageDocuments;
    const posts = visiblePageDocuments.map(normalizeStoredPost);

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      posts,
      pagination: {
        limit,
        has_more: hasMore,
        next_cursor:
          hasMore && visiblePageDocuments.length ?
            visiblePageDocuments[visiblePageDocuments.length - 1].id :
            ""
      }
    });
  } catch (error) {
    console.error("Failed to list admin posts", error);
    sendError(res, req, error);
  }
});

const listFeedPosts = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    await requireModelAuth(req);
    const {limit, cursor} = parseListPostsQuery(req);
    const postCollection = getDb().collection(POST_COLLECTION);
    const adminModelIds = await getAdminModelIds();

    if (!adminModelIds.length) {
      setNoStore(res);
      sendJson(res, 200, {
        ok: true,
        posts: [],
        pagination: {
          limit,
          has_more: false,
          next_cursor: ""
        }
      });
      return;
    }

    const cursorSnapshot = await resolvePostsCursorSnapshot(
      postCollection,
      cursor,
      "",
      adminModelIds
    );
    const pageDocuments = await listVisiblePostsPage(postCollection, limit, cursorSnapshot, {
      modelIds: adminModelIds
    });
    const hasMore = pageDocuments.length > limit;
    const visiblePageDocuments = hasMore ? pageDocuments.slice(0, limit) : pageDocuments;
    const posts = visiblePageDocuments.map(normalizeFeedPost);

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      posts,
      pagination: {
        limit,
        has_more: hasMore,
        next_cursor:
          hasMore && visiblePageDocuments.length ?
            visiblePageDocuments[visiblePageDocuments.length - 1].id :
            ""
      }
    });
  } catch (error) {
    console.error("Failed to list feed posts", error);
    sendError(res, req, error);
  }
});

const getFeedPostMedia = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    await requireModelAuth(req);
    const {postId, mediaIndex} = parseFeedMediaQuery(req);
    const [adminModelIds, postSnapshot] = await Promise.all([
      getAdminModelIds(),
      getDb().collection(POST_COLLECTION).doc(postId).get()
    ]);

    if (!postSnapshot.exists) {
      throw new HttpError(404, "Post media could not be found.");
    }

    const postData = postSnapshot.data() || {};

    if (
      isStoredPostDeleted(postData) ||
      postData.is_content_reported === true ||
      !adminModelIds.includes(postData.model_id)
    ) {
      throw new HttpError(404, "Post media could not be found.");
    }

    const media = resolveFeedPostMediaDownload(postData, mediaIndex);
    const bucket = await getStorageBucket();
    const fileRef = bucket.file(media.storagePath);

    await streamStorageMedia(req, res, fileRef, media.contentType);
  } catch (error) {
    console.error("Failed to load feed post media", error);
    sendError(res, req, error);
  }
});

const adminDownloadOriginalPostMedia = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    await requireAdminModelAuth(req);
    const {postId, mediaIndex} = parseAdminDownloadOriginalQuery(req);
    const postReference = getDb().collection(POST_COLLECTION).doc(postId);
    const postSnapshot = await postReference.get();

    if (!postSnapshot.exists) {
      throw new HttpError(404, "Post could not be found.");
    }

    const postData = postSnapshot.data() || {};

    if (isStoredPostDeleted(postData)) {
      throw new HttpError(404, "Post could not be found.");
    }

    const originalMedia = resolveOriginalPostMediaDownload(postData, mediaIndex);
    const bucket = await getStorageBucket();
    const fileRef = bucket.file(originalMedia.storagePath);
    let fileBuffer;

    try {
      [fileBuffer] = await fileRef.download();
    } catch (error) {
      if (error && (error.code === 404 || error.code === 412)) {
        throw new HttpError(404, "Original media could not be found.");
      }

      throw error;
    }

    setNoStore(res);
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.set("Content-Type", originalMedia.contentType);
    res.set("Content-Disposition", buildContentDispositionHeader(originalMedia.fileName));
    res.set("Content-Length", String(fileBuffer.length));
    res.status(200).send(fileBuffer);
  } catch (error) {
    console.error("Failed to download original post media from admin", error);
    sendError(res, req, error);
  }
});

const adminDownloadWebpPostMedia = functions
  .region("us-central1")
  .runWith({memory: "1GB", timeoutSeconds: 120})
  .https.onRequest(async (req, res) => {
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
      await requireAdminModelAuth(req);
      const {postId, mediaIndex, watermarkUrl} = parseAdminWebpPayload(req);
      const postSnapshot = await getDb().collection(POST_COLLECTION).doc(postId).get();

      if (!postSnapshot.exists || isStoredPostDeleted(postSnapshot.data() || {})) {
        throw new HttpError(404, "Post could not be found.");
      }

      const originalMedia = resolveOriginalPostMediaDownload(postSnapshot.data() || {}, mediaIndex);

      if (!originalMedia.contentType.startsWith("image/")) {
        throw new HttpError(400, "Download webp is available for images only.");
      }

      const bucket = await getStorageBucket();
      let sourceBuffer;

      try {
        [sourceBuffer] = await bucket.file(originalMedia.storagePath).download();
      } catch (error) {
        if (error && (error.code === 404 || error.code === 412)) {
          throw new HttpError(404, "Original image could not be found.");
        }
        throw error;
      }

      const webpBuffer = await createSocialWebp(sourceBuffer, watermarkUrl);
      const baseName = originalMedia.fileName.replace(/\.[^.]+$/, "") || "social-image";

      setNoStore(res);
      res.set("Content-Type", "image/webp");
      res.set("Content-Disposition", buildContentDispositionHeader(baseName + ".webp"));
      res.set("Content-Length", String(webpBuffer.length));
      res.status(200).send(webpBuffer);
    } catch (error) {
      console.error("Failed to create admin webp download", error);
      sendError(res, req, error);
    }
  });

const adminLikePost = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const authenticated = await requireAdminModelAuth(req);
    const {postId} = parseAdminLikePostPayload(req);
    const db = getDb();
    const {FieldValue} = getFirestoreLib();
    const postReference = db.collection(POST_COLLECTION).doc(postId);
    const notificationReference = db.collection(NOTIFICATION_COLLECTION).doc();
    const actorSnapshot = buildModelSnapshot(authenticated.model);
    const actorLabel =
      actorSnapshot.stage_name ||
      actorSnapshot.full_legal_name ||
      actorSnapshot.email ||
      "Admin";

    const transactionResult = await db.runTransaction(async (transaction) => {
      const postSnapshot = await transaction.get(postReference);

      if (!postSnapshot.exists) {
        throw new HttpError(404, "Post could not be found.");
      }

      const postData = postSnapshot.data() || {};

      if (isStoredPostDeleted(postData)) {
        throw new HttpError(404, "Post could not be found.");
      }

      const targetModelId = typeof postData.model_id === "string" ? postData.model_id : "";

      if (!targetModelId) {
        throw new HttpError(409, "Post owner could not be determined.");
      }

      const currentMetrics = extractStoredPostMetrics(postData);
      const nextLikeCount = currentMetrics.likes_count + 1;
      const nextEarningsAmount = calculatePostEarningsAmount(nextLikeCount, currentMetrics.tips_amount);

      transaction.set(postReference, {
        likes_count: nextLikeCount,
        updated_at: FieldValue.serverTimestamp()
      }, {merge: true});

      transaction.set(notificationReference, {
        type: "post_like",
        event_type: "post_like",
        model_id: targetModelId,
        target_model_id: targetModelId,
        actor_model_id: authenticated.model.id,
        actor_model_snapshot: actorSnapshot,
        post_id: postId,
        post_type: typeof postData.post_type === "string" ? postData.post_type : "",
        post_caption: typeof postData.caption === "string" ? postData.caption : "",
        likes_count: nextLikeCount,
        is_read: false,
        message: actorLabel + " liked your post.",
        created_at: FieldValue.serverTimestamp()
      });

      return {
        nextEarningsAmount,
        nextLikeCount
      };
    });

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      id: postId,
      likes_count: transactionResult.nextLikeCount,
      earnings_amount: transactionResult.nextEarningsAmount,
      notification_id: notificationReference.id,
      message: "Post liked."
    });
  } catch (error) {
    console.error("Failed to like post from admin", error);
    sendError(res, req, error);
  }
});

const adminTipPost = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const authenticated = await requireAdminModelAuth(req);
    const {postId, amount} = parseAdminTipPostPayload(req);
    const db = getDb();
    const {FieldValue} = getFirestoreLib();
    const postReference = db.collection(POST_COLLECTION).doc(postId);
    const notificationReference = db.collection(NOTIFICATION_COLLECTION).doc();
    const actorSnapshot = buildModelSnapshot(authenticated.model);
    const actorLabel =
      actorSnapshot.stage_name ||
      actorSnapshot.full_legal_name ||
      actorSnapshot.email ||
      "Admin";

    const transactionResult = await db.runTransaction(async (transaction) => {
      const postSnapshot = await transaction.get(postReference);

      if (!postSnapshot.exists) {
        throw new HttpError(404, "Post could not be found.");
      }

      const postData = postSnapshot.data() || {};

      if (isStoredPostDeleted(postData)) {
        throw new HttpError(404, "Post could not be found.");
      }

      const targetModelId = typeof postData.model_id === "string" ? postData.model_id : "";

      if (!targetModelId) {
        throw new HttpError(409, "Post owner could not be determined.");
      }

      const currentMetrics = extractStoredPostMetrics(postData);
      const nextTipsAmount = Math.round((currentMetrics.tips_amount + amount) * 100) / 100;
      const nextEarningsAmount = calculatePostEarningsAmount(currentMetrics.likes_count, nextTipsAmount);

      transaction.set(postReference, {
        tips_amount: nextTipsAmount,
        updated_at: FieldValue.serverTimestamp()
      }, {merge: true});

      transaction.set(notificationReference, {
        type: "post_tip",
        event_type: "post_tip",
        model_id: targetModelId,
        target_model_id: targetModelId,
        actor_model_id: authenticated.model.id,
        actor_model_snapshot: actorSnapshot,
        post_id: postId,
        post_type: typeof postData.post_type === "string" ? postData.post_type : "",
        post_caption: typeof postData.caption === "string" ? postData.caption : "",
        tip_amount: amount,
        tips_amount: nextTipsAmount,
        is_read: false,
        message: actorLabel + " sent a tip on your post.",
        created_at: FieldValue.serverTimestamp()
      });

      return {
        amount,
        nextEarningsAmount,
        nextTipsAmount
      };
    });

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      id: postId,
      tip_amount: transactionResult.amount,
      tips_amount: transactionResult.nextTipsAmount,
      earnings_amount: transactionResult.nextEarningsAmount,
      notification_id: notificationReference.id,
      message: "Tip saved."
    });
  } catch (error) {
    console.error("Failed to tip post from admin", error);
    sendError(res, req, error);
  }
});

const adminReportPostContent = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const authenticated = await requireAdminModelAuth(req);
    const {postId, message} = parseAdminReportContentPayload(req);
    const db = getDb();
    const {FieldValue} = getFirestoreLib();
    const postReference = db.collection(POST_COLLECTION).doc(postId);
    const notificationReference = db.collection(NOTIFICATION_COLLECTION).doc();
    const actorSnapshot = buildModelSnapshot(authenticated.model);
    const actorLabel =
      actorSnapshot.stage_name ||
      actorSnapshot.full_legal_name ||
      actorSnapshot.email ||
      "Admin";

    const transactionResult = await db.runTransaction(async (transaction) => {
      const postSnapshot = await transaction.get(postReference);

      if (!postSnapshot.exists) {
        throw new HttpError(404, "Post could not be found.");
      }

      const postData = postSnapshot.data() || {};

      if (isStoredPostDeleted(postData)) {
        throw new HttpError(404, "Post could not be found.");
      }

      const targetModelId = typeof postData.model_id === "string" ? postData.model_id : "";

      if (!targetModelId) {
        throw new HttpError(409, "Post owner could not be determined.");
      }

      const currentMetrics = extractStoredPostMetrics(postData);

      transaction.set(postReference, {
        is_content_reported: true,
        content_report_text: message,
        content_reported_at: FieldValue.serverTimestamp(),
        content_reported_by_model_id: authenticated.model.id,
        likes_count: 0,
        tips_amount: 0,
        updated_at: FieldValue.serverTimestamp()
      }, {merge: true});

      transaction.set(notificationReference, {
        type: "post_content_report",
        event_type: "post_content_report",
        model_id: targetModelId,
        target_model_id: targetModelId,
        actor_model_id: authenticated.model.id,
        actor_model_snapshot: actorSnapshot,
        post_id: postId,
        post_type: typeof postData.post_type === "string" ? postData.post_type : "",
        post_caption: typeof postData.caption === "string" ? postData.caption : "",
        report_message: message,
        deducted_likes_count: currentMetrics.likes_count,
        deducted_tips_amount: currentMetrics.tips_amount,
        deducted_earnings_amount: currentMetrics.earnings_amount,
        is_read: false,
        message: actorLabel + " reported your post content.",
        created_at: FieldValue.serverTimestamp()
      });

      return {
        deductedEarningsAmount: currentMetrics.earnings_amount,
        message
      };
    });

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      id: postId,
      is_content_reported: true,
      content_report_text: transactionResult.message,
      likes_count: 0,
      tips_amount: 0,
      earnings_amount: 0,
      deducted_earnings_amount: transactionResult.deductedEarningsAmount,
      notification_id: notificationReference.id,
      message: "Content reported."
    });
  } catch (error) {
    console.error("Failed to report post content from admin", error);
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
    const bucket = await getStorageBucket();
    const expectedPrefix = "post/" + authenticated.model.id + "/" + payload.draftId + "/original/";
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

      if (payload.type === "video") {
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
      }

      const displayImage = await createDisplayImageDerivative(
        bucket,
        item.storagePath,
        POST_IMAGE_DERIVATIVE_OPTIONS
      );
      const displayFileRef = bucket.file(displayImage.storagePath);
      const [displayMetadata] = await displayFileRef.getMetadata();
      const downloadToken = await ensureDownloadToken(displayFileRef, displayMetadata);

      return {
        index,
        original_name: item.name,
        original_storage_path: item.storagePath,
        original_content_type: storedContentType,
        original_size_bytes: storedSize,
        storage_path: displayImage.storagePath,
        bucket: bucket.name,
        content_type: displayImage.contentType,
        size_bytes: displayImage.sizeBytes,
        download_url: buildDownloadUrl(bucket.name, displayImage.storagePath, downloadToken.token)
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
      likes_count: 0,
      tips_amount: 0,
      review_status: "published",
      is_approved: true,
      is_deleted: false,
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
      submitted_at: FieldValue.serverTimestamp()
    });

    setNoStore(res);
    sendJson(res, 201, {
      ok: true,
      id: payload.draftId,
      message: "Your post has been published.",
      post: {
        id: payload.draftId,
        post_type: payload.type,
        caption: payload.caption,
        media_count: media.length,
        media,
        likes_count: 0,
        tips_amount: 0,
        earnings_amount: calculatePostEarningsAmount(0, 0),
        review_status: "published",
        is_approved: true,
        model: modelSnapshot
      }
    });
  } catch (error) {
    console.error("Failed to create post", error);
    sendError(res, req, error);
  }
});

const deletePost = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const {postId} = parseDeletePostPayload(req);
    const postReference = getDb().collection(POST_COLLECTION).doc(postId);
    const postSnapshot = await postReference.get();

    if (!postSnapshot.exists) {
      throw new HttpError(404, "Post could not be found.");
    }

    const postData = postSnapshot.data() || {};

    if (postData.model_id !== authenticated.model.id) {
      throw new HttpError(403, "Post does not belong to the current model.");
    }

    if (isStoredPostDeleted(postData)) {
      setNoStore(res);
      sendJson(res, 200, {
        ok: true,
        id: postId,
        message: "Post deleted."
      });
      return;
    }

    const {FieldValue} = getFirestoreLib();

    await postReference.set({
      is_deleted: true,
      deleted_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp()
    }, {merge: true});

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      id: postId,
      message: "Post deleted."
    });
  } catch (error) {
    console.error("Failed to delete post", error);
    sendError(res, req, error);
  }
});

module.exports = {
  adminDownloadWebpPostMedia,
  adminDownloadOriginalPostMedia,
  adminLikePost,
  adminReportPostContent,
  adminTipPost,
  createPost,
  deletePost,
  getFeedPostMedia,
  listAdminPosts,
  listFeedPosts,
  listPosts,
  preparePostUploads
};

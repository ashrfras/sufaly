const sharp = require("sharp");
const {HttpError} = require("./auth");

const DISPLAY_IMAGE_CONTENT_TYPE = "image/webp";
const DISPLAY_IMAGE_CACHE_CONTROL = "public,max-age=31536000,immutable";
const DEFAULT_WEBP_QUALITY = 80;
const DEFAULT_WEBP_EFFORT = 5;
const SUPPORTED_IMAGE_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif"
]);
const SUPPORTED_IMAGE_TYPES_LABEL = "JPG, PNG, WEBP, HEIC, HEIF, or AVIF";

const PROFILE_IMAGE_DERIVATIVE_OPTIONS = Object.freeze({
  label: "Profile image",
  maxWidth: 1600,
  maxHeight: 1600,
  quality: DEFAULT_WEBP_QUALITY,
  effort: DEFAULT_WEBP_EFFORT
});

const POST_IMAGE_DERIVATIVE_OPTIONS = Object.freeze({
  label: "Post image",
  maxWidth: 2200,
  maxHeight: 2200,
  quality: DEFAULT_WEBP_QUALITY,
  effort: DEFAULT_WEBP_EFFORT
});

function normalizeContentType(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function assertSupportedImageContentType(contentType, label) {
  const normalizedContentType = normalizeContentType(contentType);
  const resolvedLabel = label || "Image";

  if (!normalizedContentType.startsWith("image/")) {
    throw new HttpError(400, resolvedLabel + " must be an image file.");
  }

  if (normalizedContentType === "image/gif") {
    throw new HttpError(400, "GIF images are not supported for " + resolvedLabel.toLowerCase() + ".");
  }

  if (!SUPPORTED_IMAGE_CONTENT_TYPES.has(normalizedContentType)) {
    throw new HttpError(400, resolvedLabel + " must be " + SUPPORTED_IMAGE_TYPES_LABEL + ".");
  }

  return normalizedContentType;
}

function validateStoredImageMetadata(metadata, options) {
  const settings = options && typeof options === "object" ? options : {};
  const resolvedLabel = settings.label || "Uploaded image";
  const maxBytes = Number.isFinite(settings.maxBytes) ? settings.maxBytes : 0;
  const storedSize = Number.parseInt(metadata && metadata.size, 10);
  const storedContentType = assertSupportedImageContentType(
    metadata && metadata.contentType,
    resolvedLabel
  );

  if (!Number.isFinite(storedSize) || storedSize <= 0) {
    throw new HttpError(400, resolvedLabel + " is empty or unavailable.");
  }

  if (maxBytes > 0 && storedSize > maxBytes) {
    throw new HttpError(400, resolvedLabel + " exceeds the allowed size limit.");
  }

  return {
    storedSize,
    storedContentType
  };
}

function buildDisplayImagePath(originalStoragePath) {
  const normalizedPath =
    typeof originalStoragePath === "string" ? originalStoragePath.trim() : "";
  const lastSlashIndex = normalizedPath.lastIndexOf("/");
  const directory =
    lastSlashIndex >= 0 ? normalizedPath.slice(0, lastSlashIndex + 1) : "";
  const fileName =
    lastSlashIndex >= 0 ? normalizedPath.slice(lastSlashIndex + 1) : normalizedPath;
  const baseName = fileName.replace(/\.[^.]+$/, "") || "asset";
  const displayDirectory = directory.includes("/original/") ?
    directory.replace("/original/", "/display/") :
    directory;

  return displayDirectory + baseName + ".webp";
}

async function createDisplayImageDerivative(bucket, originalStoragePath, options) {
  const settings = options && typeof options === "object" ? options : {};
  const label = settings.label || "Image";
  const outputFileRef = bucket.file(buildDisplayImagePath(originalStoragePath));
  let sourceBuffer;

  try {
    [sourceBuffer] = await bucket.file(originalStoragePath).download();
  } catch (error) {
    if (error && (error.code === 404 || error.code === 412)) {
      throw new HttpError(400, label + " could not be found.");
    }

    throw error;
  }

  let transformed;

  try {
    transformed = await sharp(sourceBuffer)
      .rotate()
      .resize({
        width: Number.isFinite(settings.maxWidth) ? settings.maxWidth : undefined,
        height: Number.isFinite(settings.maxHeight) ? settings.maxHeight : undefined,
        fit: "inside",
        withoutEnlargement: true
      })
      .webp({
        quality: Number.isFinite(settings.quality) ? settings.quality : DEFAULT_WEBP_QUALITY,
        alphaQuality:
          Number.isFinite(settings.alphaQuality) ? settings.alphaQuality :
          Number.isFinite(settings.quality) ? settings.quality :
          DEFAULT_WEBP_QUALITY,
        effort: Number.isFinite(settings.effort) ? settings.effort : DEFAULT_WEBP_EFFORT,
        smartSubsample: true
      })
      .toBuffer({resolveWithObject: true});
  } catch (error) {
    console.error("Failed to transform image to WebP", {
      label,
      originalStoragePath,
      message: error && error.message ? error.message : String(error)
    });
    throw new HttpError(
      400,
      label + " could not be processed. Use " + SUPPORTED_IMAGE_TYPES_LABEL + "."
    );
  }

  await outputFileRef.save(transformed.data, {
    resumable: false,
    metadata: {
      contentType: DISPLAY_IMAGE_CONTENT_TYPE,
      cacheControl: DISPLAY_IMAGE_CACHE_CONTROL,
      metadata: {
        source_storage_path: originalStoragePath,
        derivative_format: "webp"
      }
    }
  });

  return {
    storagePath: outputFileRef.name,
    contentType: DISPLAY_IMAGE_CONTENT_TYPE,
    sizeBytes:
      transformed.info && Number.isFinite(transformed.info.size) ?
        transformed.info.size :
        transformed.data.length
  };
}

module.exports = {
  DISPLAY_IMAGE_CONTENT_TYPE,
  POST_IMAGE_DERIVATIVE_OPTIONS,
  PROFILE_IMAGE_DERIVATIVE_OPTIONS,
  SUPPORTED_IMAGE_TYPES_LABEL,
  assertSupportedImageContentType,
  createDisplayImageDerivative,
  validateStoredImageMetadata
};

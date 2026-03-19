function sendJson(res, statusCode, body) {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (statusCode === 204) {
    res.status(statusCode).send("");
    return;
  }

  res.status(statusCode).json(body);
}

function collapseWhitespace(value) {
  return value.replace(/\s+/g, " ").trim();
}

function sanitizeSingleLine(value, options) {
  const input = typeof value === "string" ? value : "";
  const normalized = collapseWhitespace(
    input.normalize("NFKC").replace(/[\u0000-\u001F\u007F]/g, " ")
  );

  if (!normalized) {
    if (options.required) {
      throw new Error(options.label + " is required.");
    }
    return "";
  }

  if (normalized.length < (options.minLength || 0)) {
    throw new Error(options.label + " is too short.");
  }

  if (normalized.length > options.maxLength) {
    throw new Error(options.label + " is too long.");
  }

  return normalized;
}

function sanitizeMultiline(value, options) {
  const input = typeof value === "string" ? value : "";
  const normalized = input
    .normalize("NFKC")
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .trim();

  if (!normalized) {
    if (options.required) {
      throw new Error(options.label + " is required.");
    }
    return "";
  }

  if (normalized.length < (options.minLength || 0)) {
    throw new Error(options.label + " is too short.");
  }

  if (normalized.length > options.maxLength) {
    throw new Error(options.label + " is too long.");
  }

  return normalized;
}

function validateEmail(value) {
  const email = sanitizeSingleLine(value, {
    label: "Email",
    required: true,
    minLength: 6,
    maxLength: 160
  }).toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Email is invalid.");
  }

  return email;
}

function validateSocialLink(value) {
  const link = sanitizeSingleLine(value, {
    label: "Social Link",
    required: false,
    maxLength: 300
  });

  if (!link) {
    return null;
  }

  let url;

  try {
    url = new URL(link);
  } catch (error) {
    throw new Error("Social Link must be a valid URL.");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Social Link must start with http:// or https://.");
  }

  return url.toString();
}

function calculateAgeFromDate(dateString) {
  if (typeof dateString !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw new Error("Date of Birth must use the YYYY-MM-DD format.");
  }

  const [year, month, day] = dateString.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error("Date of Birth is invalid.");
  }

  const today = new Date();
  let age = today.getUTCFullYear() - year;
  const hasHadBirthday =
    today.getUTCMonth() + 1 > month ||
    (today.getUTCMonth() + 1 === month && today.getUTCDate() >= day);

  if (!hasHadBirthday) {
    age -= 1;
  }

  return age;
}

function validateShoeSize(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    throw new Error("Shoe Size must be a valid number.");
  }

  if (parsed < 20 || parsed > 55) {
    throw new Error("Shoe Size must be between 20 and 55.");
  }

  if (Math.abs(parsed * 2 - Math.round(parsed * 2)) > 1e-9) {
    throw new Error("Shoe Size must use whole or half sizes.");
  }

  return parsed;
}

function validateConfirmation(value) {
  const isConfirmed =
    value === true ||
    value === "true" ||
    value === "1" ||
    value === "on";

  if (!isConfirmed) {
    throw new Error("Age confirmation is required.");
  }

  return true;
}

module.exports = {
  calculateAgeFromDate,
  sanitizeMultiline,
  sanitizeSingleLine,
  sendJson,
  validateConfirmation,
  validateEmail,
  validateShoeSize,
  validateSocialLink
};

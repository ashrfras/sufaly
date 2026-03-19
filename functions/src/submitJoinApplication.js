const functions = require("firebase-functions/v1");
const {getDb, getFirestoreLib} = require("./firebase");
const {
  calculateAgeFromDate,
  sanitizeMultiline,
  sanitizeSingleLine,
  sendJson,
  validateConfirmation,
  validateEmail,
  validateShoeSize,
  validateSocialLink
} = require("./utils");

const COLLECTION_NAME = "model";
const ALLOWED_KEYS = new Set([
  "full_legal_name",
  "stage_name",
  "email",
  "country",
  "date_of_birth",
  "shoe_size",
  "social_link",
  "about",
  "age_confirmation"
]);

function parsePayload(req) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new Error("Request body must be a JSON object.");
  }

  const incomingKeys = Object.keys(req.body);
  const unknownKeys = incomingKeys.filter((key) => !ALLOWED_KEYS.has(key));

  if (unknownKeys.length) {
    throw new Error("Unexpected fields were submitted.");
  }

  const age = calculateAgeFromDate(req.body.date_of_birth);

  if (age < 18) {
    throw new Error("Applicants must be at least 18 years old.");
  }

  return {
    full_legal_name: sanitizeSingleLine(req.body.full_legal_name, {
      label: "Full Legal Name",
      required: true,
      minLength: 2,
      maxLength: 120
    }),
    stage_name: sanitizeSingleLine(req.body.stage_name, {
      label: "Stage Name",
      required: true,
      minLength: 2,
      maxLength: 80
    }),
    email: validateEmail(req.body.email),
    country: sanitizeSingleLine(req.body.country, {
      label: "Country",
      required: true,
      minLength: 2,
      maxLength: 80
    }),
    date_of_birth: req.body.date_of_birth,
    age_at_submission: age,
    shoe_size: validateShoeSize(req.body.shoe_size),
    social_link: validateSocialLink(req.body.social_link),
    about: sanitizeMultiline(req.body.about, {
      label: "About",
      required: true,
      minLength: 10,
      maxLength: 2000
    }),
    age_confirmation: validateConfirmation(req.body.age_confirmation)
  };
}

const submitJoinApplication = functions.region("us-central1").https.onRequest(async (req, res) => {
  if (req.method === "OPTIONS") {
    sendJson(res, 204);
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, {error: "Method not allowed."});
    return;
  }

  if (!req.is("application/json")) {
    sendJson(res, 415, {error: "Content-Type must be application/json."});
    return;
  }

  let application;

  try {
    application = parsePayload(req);
  } catch (error) {
    sendJson(res, 400, {error: error.message});
    return;
  }

  try {
    const {FieldValue} = getFirestoreLib();
    const documentReference = await getDb().collection(COLLECTION_NAME).add({
      ...application,
      is_approved: false,
      created_at: FieldValue.serverTimestamp()
    });

    sendJson(res, 201, {
      ok: true,
      id: documentReference.id,
      message: "Application submitted successfully."
    });
  } catch (error) {
    console.error("Failed to store join application", error);
    sendJson(res, 500, {error: "Unable to save the application right now."});
  }
});

module.exports = {
  submitJoinApplication
};

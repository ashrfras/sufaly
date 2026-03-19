const functions = require("firebase-functions/v1");
const {sendJson} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  requireModelAuth,
  setNoStore
} = require("./auth");

const getCurrentModel = functions.region("us-central1").https.onRequest(async (req, res) => {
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

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      model: authenticated.model
    });
  } catch (error) {
    const statusCode = error instanceof HttpError ? error.statusCode : 500;
    const message = error instanceof HttpError ? error.message : "Unexpected server error.";

    if (statusCode === 401) {
      clearSessionCookie(res, req);
    }

    setNoStore(res);
    sendJson(res, statusCode, {error: message});
  }
});

module.exports = {
  getCurrentModel
};

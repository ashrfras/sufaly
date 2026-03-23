const functions = require("firebase-functions/v1");
const {sanitizeSingleLine, sendJson, validateEmail} = require("./utils");
const {
  HttpError,
  clearSessionCookie,
  createModelSession,
  findApprovedModelByCredentials,
  getAuthenticatedModel,
  resolvePostLoginPath,
  revokeCurrentSession,
  setNoStore
} = require("./auth");

function ensureJsonRequest(req) {
  if (!req.is("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json.");
  }
}

function parseLoginPayload(req) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  return {
    email: validateEmail(req.body.email),
    password: sanitizeSingleLine(req.body.password, {
      label: "Password",
      required: true,
      minLength: 1,
      maxLength: 300
    }),
    rememberSession:
      req.body.remember === true ||
      req.body.remember === "true" ||
      req.body.remember === "1" ||
      req.body.remember === "on",
    nextPath: resolvePostLoginPath(req.body.next)
  };
}

function isAdminRedirectPath(pathname) {
  return pathname === "/admin";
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

const loginModel = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    ensureJsonRequest(req);
    const payload = parseLoginPayload(req);
    const model = await findApprovedModelByCredentials(payload.email, payload.password);

    if (isAdminRedirectPath(payload.nextPath) && model.is_admin !== true) {
      throw new HttpError(403, "Admin access is required for this page.");
    }

    const session = await createModelSession(req, res, model, payload.rememberSession);

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      expires_at: session.expiresAt.toISOString(),
      redirect_to: payload.nextPath,
      model: {
        id: model.id,
        email: model.email,
        full_legal_name: model.full_legal_name,
        stage_name: model.stage_name,
        is_admin: model.is_admin === true,
        handle: model.handle,
        initials: model.initials
      }
    });
  } catch (error) {
    console.error("Login failed", error);
    sendError(res, req, error);
  }
});

const getModelSession = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    const authenticated = await getAuthenticatedModel(req);

    if (!authenticated) {
      clearSessionCookie(res, req);
      setNoStore(res);
      sendJson(res, 401, {error: "Authentication is required."});
      return;
    }

    setNoStore(res);
    sendJson(res, 200, {
      ok: true,
      expires_at: authenticated.expiresAt.toISOString(),
      model: authenticated.model
    });
  } catch (error) {
    console.error("Session fetch failed", error);
    sendError(res, req, error);
  }
});

const logoutModel = functions.region("us-central1").https.onRequest(async (req, res) => {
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
    await revokeCurrentSession(req, res);
    setNoStore(res);
    sendJson(res, 200, {ok: true});
  } catch (error) {
    console.error("Logout failed", error);
    sendError(res, req, error);
  }
});

module.exports = {
  getModelSession,
  loginModel,
  logoutModel
};

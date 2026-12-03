(function() {
  const form = document.querySelector("[data-login-form]");

  if (!form) {
    return;
  }

  const errorBox = document.querySelector("[data-login-error]");
  const submitButton = document.querySelector("[data-login-submit]");
  const allowedNextPaths = new Set(["/dashboard", "/feed", "/admin", "/notifs", "/payouts", "/settings"]);

  function getNextPath() {
    const searchParams = new URLSearchParams(window.location.search);
    const next = searchParams.get("next");

    if (!next || !allowedNextPaths.has(next)) {
      return "/dashboard";
    }

    return next;
  }

  function setError(message) {
    if (!errorBox) {
      return;
    }

    if (!message) {
      errorBox.hidden = true;
      errorBox.textContent = "";
      return;
    }

    errorBox.hidden = false;
    errorBox.textContent = message;
  }

  function requiresAdmin(pathname) {
    return pathname === "/admin";
  }

  async function redirectIfAuthenticated() {
    try {
      const response = await fetch("/api/auth/session", {
        credentials: "same-origin",
        headers: {
          "Accept": "application/json"
        }
      });

      if (response.ok) {
        const payload = await response.json().catch(() => ({}));

        if (requiresAdmin(getNextPath()) && (!payload.model || payload.model.is_admin !== true)) {
          setError("This account does not have admin access.");
          return;
        }

        window.location.replace(getNextPath());
      }
    } catch (error) {
      console.error("Failed to check current session", error);
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setError("");

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Signing In...";
    }

    const formData = new FormData(form);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          email: formData.get("email"),
          password: formData.get("password"),
          remember: formData.get("remember") === "on",
          next: getNextPath()
        })
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(payload.error || "Unable to sign in right now.");
      }

      const sessionResponse = await fetch("/api/auth/session", {
        credentials: "include",
        headers: {
          "Accept": "application/json"
        }
      });

      if (!sessionResponse.ok) {
        throw new Error("Sign-in succeeded, but the browser did not keep the session.");
      }

      const sessionPayload = await sessionResponse.json().catch(() => ({}));

      if (requiresAdmin(getNextPath()) && (!sessionPayload.model || sessionPayload.model.is_admin !== true)) {
        throw new Error("This account does not have admin access.");
      }

      window.location.assign(payload.redirect_to || "/dashboard");
    } catch (error) {
      setError(error.message || "Unable to sign in right now.");
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = "Sign In";
      }
    }
  });

  redirectIfAuthenticated();
})();

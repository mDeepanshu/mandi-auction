import * as Sentry from "@sentry/react";

// Set in .env, which is committed, so local runs and the Vercel builds all get
// it. A DSN is public by design: it only lets a browser send events to this one
// Sentry project. Without it, Sentry stays off.
const SENTRY_DSN = process.env.REACT_APP_SENTRY_DSN;

const MAX_RESPONSE_CHARS = 2000;

const readDeviceId = () => {
  try {
    const id = localStorage.getItem("deviceId");
    return id && id !== "null" && id !== "undefined" ? id : undefined;
  } catch {
    return undefined;
  }
};

// Also on during local development (environment "localhost"), so test runs on a
// dev machine show up too.
if (SENTRY_DSN) {
  const deviceId = readDeviceId();

  Sentry.init({
    dsn: SENTRY_DSN,
    // mandi2auction.vercel.app (HMB), mandiauction.make73.com (HIS), localhost:
    // every deployment reports into one project and can be filtered apart by this
    environment: window.location.hostname || undefined,
    // the commit Vercel built, which Vercel passes to CRA builds; unset locally
    release: process.env.REACT_APP_VERCEL_GIT_COMMIT_SHA || undefined,
    // the gateway functions catch most failures and only console.error them,
    // so send warn/error output to Sentry's Logs
    integrations: [Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] })],
    initialScope: deviceId ? { user: { id: deviceId } } : undefined,
    beforeSend(event) {
      // re-read: the device may have registered after the page loaded
      const id = readDeviceId();
      if (id) event.user = { ...event.user, id };
      return event;
    },
  });
}

// "device/42/status?status=REQUESTED" -> "/device/:id/status", so one endpoint is one issue
const apiPath = (url = "") =>
  `/${url.split("?")[0].replace(/^\/+/, "")}`
    .split("/")
    .map((segment) => (/\d/.test(segment) ? ":id" : segment))
    .join("/");

const responsePreview = (data) => {
  if (data === undefined || data === null || data === "") return undefined;
  let text;
  try {
    text = typeof data === "string" ? data : JSON.stringify(data);
  } catch {
    return "[unserializable]";
  }
  return text.length > MAX_RESPONSE_CHARS ? `${text.slice(0, MAX_RESPONSE_CHARS)}…` : text;
};

// Called by the axios interceptor, the last place that still has the status and
// URL: it rejects with the bare string "error", so callers never see them.
export const reportApiError = (error) => {
  try {
    if (error?.code === "ERR_CANCELED") return;
    const response = error?.response;
    // Being offline is expected: entries are kept on the device and synced later.
    if (!response && navigator.onLine === false) return;

    const request = error?.config || {};
    const method = (request.method || "get").toUpperCase();
    const path = apiPath(request.url);
    const status = response ? String(response.status) : "network";

    const apiError = new Error(`${method} ${path} failed (${response ? status : "network error"})`);
    apiError.name = "ApiError";

    Sentry.captureException(apiError, {
      fingerprint: ["api", method, path, status],
      tags: { "api.path": path, "api.status": status },
      contexts: {
        api: {
          method,
          baseURL: request.baseURL,
          url: request.url,
          status,
          code: error?.code,
          message: error?.message,
          response: responsePreview(response?.data),
        },
      },
    });
  } catch {
    // reporting must never change what the caller gets back
  }
};

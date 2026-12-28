import { randomUUID } from "node:crypto";

/**
 * One line per request: method, path, status, duration, and request id.
 * The body is left out on purpose. A chat message and an API key do not
 * belong in the server log.
 */

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

export function resolveRequestId(value) {
  if (typeof value !== "string") return randomUUID();
  const trimmed = value.trim();
  if (!SAFE_REQUEST_ID.test(trimmed)) return randomUUID();
  return trimmed;
}

export function attachRequestId() {
  return (req, res, next) => {
    const requestId = resolveRequestId(req.get("x-request-id"));
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    next();
  };
}

export function formatRequestLog({ method, path, status, durationMs, requestId }) {
  return `${method} ${path} ${status} ${durationMs}ms req=${requestId}`;
}

export function requestLogger({ log = () => {}, now = Date.now } = {}) {
  return (req, res, next) => {
    const started = now();
    res.on("finish", () => {
      const durationMs = Math.max(0, Math.round(now() - started));
      log(formatRequestLog({
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs,
        requestId: req.requestId,
      }));
    });
    next();
  };
}

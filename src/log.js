/**
 * One line per request: method, path, status, and how long it took.
 * The body is left out on purpose. A chat message and an API key do not
 * belong in the server log.
 */

export function formatRequestLog({ method, path, status, durationMs }) {
  return `${method} ${path} ${status} ${durationMs}ms`;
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
      }));
    });
    next();
  };
}

/**
 * Fixed-window rate limit, kept in memory for one running server.
 * Each IP may send `max` chat requests in `windowMs`. The next one waits.
 * Health checks and session resets do not use this limiter.
 */

export const RATE_LIMIT_ERROR =
  "Too many requests. Please wait a moment before sending another message.";

export function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export function createRateLimiter({
  max = 10,
  windowMs = 60_000,
  now = () => Date.now(),
  key = clientIp,
} = {}) {
  const hits = new Map();

  function prune(current) {
    for (const [id, entry] of hits) {
      if (current - entry.windowStart >= windowMs) hits.delete(id);
    }
  }

  return function rateLimit(req, res, next) {
    const current = now();
    prune(current);

    const id = key(req);
    let entry = hits.get(id);
    if (!entry || current - entry.windowStart >= windowMs) {
      entry = { count: 0, windowStart: current };
      hits.set(id, entry);
    }

    if (entry.count >= max) {
      const remainingMs = entry.windowStart + windowMs - current;
      const retryAfter = Math.max(1, Math.ceil(remainingMs / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429).json({ error: RATE_LIMIT_ERROR });
      return;
    }

    entry.count += 1;
    next();
  };
}

/**
 * Retry a model call when Groq says we are sending too fast.
 * A 429 is a pause, not a failed answer. Other errors are not retried.
 */

export const MAX_RATE_LIMIT_RETRIES = 2;
export const DEFAULT_RETRY_DELAY_MS = 400;
export const MAX_RETRY_DELAY_MS = 2000;

function headerValue(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === "function") return headers.get(name);
  return headers[name] ?? headers[name.toLowerCase()];
}

export function retryDelayMs(error, attempt) {
  const raw = headerValue(error?.headers, "retry-after");
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.round(seconds * 1000), MAX_RETRY_DELAY_MS);
  }
  return Math.min(DEFAULT_RETRY_DELAY_MS * (attempt + 1), MAX_RETRY_DELAY_MS);
}

export function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRateLimitRetry(task, {
  retries = MAX_RATE_LIMIT_RETRIES,
  sleep = defaultSleep,
} = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await task();
    } catch (error) {
      if (error?.status !== 429 || attempt >= retries) throw error;
      await sleep(retryDelayMs(error, attempt));
      attempt += 1;
    }
  }
}

/**
 * Stop waiting when a model call hangs.
 * AbortController cancels the in-flight request. The timer is always cleared
 * so a finished call does not leave Node holding an open timeout.
 */

export const DEFAULT_TIMEOUT_MS = 15_000;
export const MODEL_TIMEOUT_CODE = "MODEL_TIMEOUT";
export const MODEL_TIMEOUT_MESSAGE = "The assistant took too long to reply. Please try again.";

export function readTimeoutMs(value, fallback = DEFAULT_TIMEOUT_MS) {
  if (value == null || value === "") return fallback;
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms <= 0) return fallback;
  return ms;
}

export function createTimeoutError() {
  const error = new Error(MODEL_TIMEOUT_MESSAGE);
  error.status = 504;
  error.code = MODEL_TIMEOUT_CODE;
  error.expose = true;
  return error;
}

export function isTimeoutError(error) {
  return error?.code === MODEL_TIMEOUT_CODE || error?.status === 504;
}

export async function withTimeout(task, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeoutFn(() => {
      controller.abort();
      reject(createTimeoutError());
    }, timeoutMs);
  });

  const work = Promise.resolve().then(() => task(controller.signal));
  // If the timeout wins, a later abort rejection must not become unhandled.
  work.catch(() => {});

  try {
    return await Promise.race([work, timeout]);
  } catch (error) {
    if (controller.signal.aborted && !isTimeoutError(error)) {
      throw createTimeoutError();
    }
    throw error;
  } finally {
    clearTimeoutFn(timer);
  }
}

/**
 * Close the HTTP server when the process is asked to stop.
 * SIGINT is Ctrl+C. SIGTERM is what a host sends on restart.
 * server.close waits for current requests, then stops accepting new ones.
 */

export function createGracefulShutdown({
  server,
  timeoutMs = 10_000,
  log = console.log,
  exit = (code) => process.exit(code),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  let closing = false;

  return function shutdown(signal) {
    if (closing) return;
    closing = true;
    log(`Received ${signal}. Closing the server so current requests can finish.`);

    let settled = false;
    const timer = setTimeoutFn(() => {
      if (settled) return;
      settled = true;
      log(`Shutdown timed out after ${timeoutMs} ms.`);
      exit(1);
    }, timeoutMs);
    timer.unref?.();

    server.close((error) => {
      clearTimeoutFn(timer);
      if (settled) return;
      settled = true;
      if (error) {
        log(`The server could not close: ${error.message || error}`);
        exit(1);
        return;
      }
      exit(0);
    });
  };
}

export function attachGracefulShutdown(options) {
  const shutdown = createGracefulShutdown(options);
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  return shutdown;
}

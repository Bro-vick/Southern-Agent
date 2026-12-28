import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createGracefulShutdown } from "../src/shutdown.js";

function fakeServer({ hang = false, error = null } = {}) {
  const calls = [];
  return {
    calls,
    close(callback) {
      calls.push(callback);
      if (hang) return;
      callback(error);
    },
  };
}

describe("createGracefulShutdown", () => {
  it("exits 0 when the server closes before the timeout", () => {
    const logs = [];
    const codes = [];
    const server = fakeServer();
    const shutdown = createGracefulShutdown({
      server,
      timeoutMs: 25,
      log: (line) => logs.push(line),
      exit: (code) => codes.push(code),
    });

    shutdown("SIGINT");

    assert.equal(server.calls.length, 1);
    assert.deepEqual(codes, [0]);
    assert.equal(logs.some((line) => line.includes("SIGINT")), true);
  });

  it("calls server.close only once when the signal arrives twice", () => {
    const codes = [];
    const server = fakeServer();
    const shutdown = createGracefulShutdown({
      server,
      timeoutMs: 25,
      log: () => {},
      exit: (code) => codes.push(code),
    });

    shutdown("SIGTERM");
    shutdown("SIGTERM");

    assert.equal(server.calls.length, 1);
    assert.deepEqual(codes, [0]);
  });

  it("exits 1 when close does not finish before the timeout", async () => {
    const logs = [];
    const codes = [];
    const server = fakeServer({ hang: true });
    const shutdown = createGracefulShutdown({
      server,
      timeoutMs: 25,
      log: (line) => logs.push(line),
      exit: (code) => codes.push(code),
    });

    shutdown("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 40));

    assert.equal(server.calls.length, 1);
    assert.deepEqual(codes, [1]);
    assert.equal(logs.some((line) => /timed out/i.test(line)), true);
  });

  it("exits 1 when server.close reports an error", () => {
    const logs = [];
    const codes = [];
    const server = fakeServer({ error: new Error("socket still open") });
    const shutdown = createGracefulShutdown({
      server,
      timeoutMs: 25,
      log: (line) => logs.push(line),
      exit: (code) => codes.push(code),
    });

    shutdown("SIGINT");

    assert.deepEqual(codes, [1]);
    assert.equal(logs.some((line) => line.includes("socket still open")), true);
  });
});

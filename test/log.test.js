import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import { formatRequestLog, resolveRequestId } from "../src/log.js";
import { createApp } from "../src/server.js";

async function withServer(app, run) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await run(server.address().port);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("formatRequestLog", () => {
  it("prints method, path, status, and duration", () => {
    assert.equal(
      formatRequestLog({
        method: "POST",
        path: "/api/chat",
        status: 200,
        durationMs: 12,
        requestId: "req-1",
      }),
      "POST /api/chat 200 12ms req=req-1",
    );
  });
});

describe("health and request logs", () => {
  it("reports uptime from the clock the app was given", async () => {
    let clock = 1_000_000;
    const app = createApp({ now: () => clock });

    await withServer(app, async (port) => {
      const first = await fetch(`http://127.0.0.1:${port}/api/health`);
      const firstBody = await first.json();
      assert.equal(firstBody.status, "ok");
      assert.equal(firstBody.uptime_seconds, 0);

      clock += 2500;
      const later = await fetch(`http://127.0.0.1:${port}/api/health`);
      const laterBody = await later.json();
      assert.equal(laterBody.uptime_seconds, 2);
    });
  });

  it("logs the method, path, status, and duration, and not the chat message", async () => {
    const lines = [];
    let clock = 5_000;
    const app = createApp({
      now: () => clock,
      log: (line) => lines.push(line),
      runChat: async () => {
        clock += 15;
        return { reply: "Noted.", iterations: 1, stop: "completed", tools: [] };
      },
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "The room is 5 by 4 by 3." }),
      });
      assert.equal(response.status, 200);
      await response.json();
    });

    assert.equal(lines.length, 1);
    assert.match(lines[0], /^POST \/api\/chat 200 \d+ms req=[A-Za-z0-9._-]+$/);
    assert.equal(lines[0].includes("5 by 4"), false);
    assert.equal(lines[0].includes("GROQ"), false);
  });

  it("logs a rejected chat as 400 and still leaves the message out", async () => {
    const lines = [];
    const app = createApp({
      log: (line) => lines.push(line),
      runChat: async () => {
        throw new Error("should not run");
      },
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "   " }),
      });
      assert.equal(response.status, 400);
    });

    assert.equal(lines.length, 1);
    assert.match(lines[0], /^POST \/api\/chat 400 \d+ms req=[A-Za-z0-9._-]+$/);
  });
});

describe("request ids", () => {
  it("generates an id, echoes it, and writes the same id in the log", async () => {
    const lines = [];
    const app = createApp({ log: (line) => lines.push(line) });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      const requestId = response.headers.get("x-request-id");
      assert.equal(response.status, 200);
      assert.match(requestId, /^[0-9a-f-]{36}$/);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].includes(`req=${requestId}`), true);
    });
  });

  it("reuses a safe incoming X-Request-Id", async () => {
    const lines = [];
    const app = createApp({ log: (line) => lines.push(line) });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/products`, {
        headers: { "X-Request-Id": "counter-42" },
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-request-id"), "counter-42");
      assert.equal(lines[0].includes("req=counter-42"), true);
    });
  });

  it("ignores an unsafe X-Request-Id and generates a fresh one", async () => {
    assert.notEqual(resolveRequestId("bad id"), "bad id");
    assert.notEqual(resolveRequestId("line\nbreak"), "line\nbreak");
    assert.notEqual(resolveRequestId("a".repeat(65)), "a".repeat(65));
    assert.match(resolveRequestId("bad id"), /^[0-9a-f-]{36}$/);

    const lines = [];
    const app = createApp({ log: (line) => lines.push(line) });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { "X-Request-Id": "bad id" },
      });
      const requestId = response.headers.get("x-request-id");
      assert.notEqual(requestId, "bad id");
      assert.match(requestId, /^[0-9a-f-]{36}$/);
      assert.equal(lines[0].includes("bad id"), false);
      assert.equal(lines[0].includes(`req=${requestId}`), true);
    });
  });

  it("still leaves the chat message and secrets out of the log", async () => {
    const lines = [];
    const app = createApp({
      log: (line) => lines.push(line),
      runChat: async () => ({ reply: "Noted.", iterations: 1, stop: "completed", tools: [] }),
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": "chat-7",
        },
        body: JSON.stringify({ message: "The room is 5 by 4 by 3." }),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-request-id"), "chat-7");
    });

    assert.equal(lines.length, 1);
    assert.equal(lines[0].includes("req=chat-7"), true);
    assert.equal(lines[0].includes("5 by 4"), false);
    assert.equal(lines[0].includes("GROQ"), false);
  });
});

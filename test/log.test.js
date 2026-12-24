import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import { formatRequestLog } from "../src/log.js";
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
      formatRequestLog({ method: "POST", path: "/api/chat", status: 200, durationMs: 12 }),
      "POST /api/chat 200 12ms",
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
    assert.match(lines[0], /^POST \/api\/chat 200 \d+ms$/);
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
    assert.match(lines[0], /^POST \/api\/chat 400 \d+ms$/);
  });
});

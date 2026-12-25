import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import { RATE_LIMIT_ERROR } from "../src/rateLimit.js";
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

function chat(port, { ip = "203.0.113.10", message = "Hello" } = {}) {
  return fetch(`http://127.0.0.1:${port}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-client-ip": ip,
    },
    body: JSON.stringify({ message }),
  });
}

function limiterApp({ clock, max = 2, windowMs = 60_000, onChat }) {
  let calls = 0;
  const app = createApp({
    rateLimit: {
      max,
      windowMs,
      now: () => clock.value,
      key: (req) => req.get("x-client-ip") || "unknown",
    },
    runChat: async () => {
      calls += 1;
      if (onChat) onChat(calls);
      return { reply: "Noted.", iterations: 1, stop: "completed", tools: [] };
    },
  });
  return { app, calls: () => calls };
}

describe("POST /api/chat rate limit", () => {
  it("lets requests through up to max, then returns 429 with Retry-After", async () => {
    const clock = { value: 1_000_000 };
    const { app, calls } = limiterApp({ clock, max: 2 });

    await withServer(app, async (port) => {
      const first = await chat(port);
      const second = await chat(port);
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);

      const limited = await chat(port);
      const body = await limited.json();
      assert.equal(limited.status, 429);
      assert.equal(body.error, RATE_LIMIT_ERROR);
      const retryAfter = Number(limited.headers.get("retry-after"));
      assert.equal(Number.isInteger(retryAfter), true);
      assert.equal(retryAfter >= 1, true);
      assert.equal(calls(), 2);
    });
  });

  it("still allows a different IP in the same window", async () => {
    const clock = { value: 2_000_000 };
    const { app, calls } = limiterApp({ clock, max: 1 });

    await withServer(app, async (port) => {
      assert.equal((await chat(port, { ip: "203.0.113.10" })).status, 200);
      assert.equal((await chat(port, { ip: "203.0.113.10" })).status, 429);
      assert.equal((await chat(port, { ip: "203.0.113.20" })).status, 200);
      assert.equal(calls(), 2);
    });
  });

  it("allows the original IP again after the window", async () => {
    const clock = { value: 3_000_000 };
    const { app } = limiterApp({ clock, max: 1, windowMs: 60_000 });

    await withServer(app, async (port) => {
      assert.equal((await chat(port)).status, 200);
      assert.equal((await chat(port)).status, 429);

      clock.value += 60_000;
      const again = await chat(port);
      assert.equal(again.status, 200);
    });
  });

  it("leaves GET /api/health open when chat is rate-limited", async () => {
    const clock = { value: 4_000_000 };
    const { app } = limiterApp({ clock, max: 1 });

    await withServer(app, async (port) => {
      assert.equal((await chat(port)).status, 200);
      assert.equal((await chat(port)).status, 429);

      const health = await fetch(`http://127.0.0.1:${port}/api/health`);
      const body = await health.json();
      assert.equal(health.status, 200);
      assert.equal(body.ok, true);
    });
  });
});

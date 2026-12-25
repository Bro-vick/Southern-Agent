import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import {
  createMemoryStore,
  estimateTokens,
  parseSessionId,
  parseUserMessage,
  trimToTokenBudget,
} from "../src/memory.js";
import { createApp } from "../src/server.js";

describe("trimToTokenBudget", () => {
  it("estimates tokens as about four characters each", () => {
    assert.equal(estimateTokens(""), 0);
    assert.equal(estimateTokens("abcd"), 1);
    assert.equal(estimateTokens("abcde"), 2);
  });

  it("drops the oldest turns when the token budget is full", () => {
    const messages = [
      { role: "user", content: "a".repeat(40) },
      { role: "assistant", content: "b".repeat(40) },
      { role: "user", content: "c".repeat(40) },
    ];
    // 40 characters is 10 tokens, plus 4 of overhead, so 14 each.
    // A budget of 30 fits the two newest turns and not the first.
    const kept = trimToTokenBudget(messages, { budget: 30, overhead: 4 });

    assert.deepEqual(
      kept.map((message) => message.content[0]),
      ["b", "c"],
    );
  });
});

describe("session store", () => {
  it("remembers turns for one session and not another", () => {
    const memory = createMemoryStore();
    const first = memory.createId();
    const second = memory.createId();

    memory.add(first, { role: "user", content: "The room is 5 by 4 by 3." });
    memory.add(first, { role: "assistant", content: "Noted." });
    memory.add(second, { role: "user", content: "Do you have silk?" });

    assert.deepEqual(
      memory.read(first).map((message) => message.content),
      ["The room is 5 by 4 by 3.", "Noted."],
    );
    assert.deepEqual(memory.read(second).map((message) => message.role), ["user"]);
  });

  it("rejects a bad session id and an oversized message", () => {
    assert.equal(parseSessionId("not-a-uuid").ok, false);
    assert.equal(parseSessionId("").ok, true);
    const long = parseUserMessage("a".repeat(501));
    assert.equal(long.ok, false);
    assert.match(long.error, /500/);
    assert.equal(parseUserMessage("  hello  ").text, "hello");
  });

  it("keeps a session alive when activity refreshes the expiry window", () => {
    const clock = { value: 1_000 };
    const memory = createMemoryStore({ ttlMs: 1_000, now: () => clock.value });
    const id = memory.createId();
    memory.add(id, { role: "user", content: "The room is 5 by 4 by 3." });

    clock.value = 1_800;
    assert.deepEqual(memory.read(id).map((message) => message.content), ["The room is 5 by 4 by 3."]);

    clock.value = 2_600;
    assert.deepEqual(memory.read(id).map((message) => message.content), ["The room is 5 by 4 by 3."]);
    assert.equal(memory.has(id), true);
  });

  it("forgets a session after ttlMs of inactivity", () => {
    const clock = { value: 5_000 };
    const memory = createMemoryStore({ ttlMs: 1_000, now: () => clock.value });
    const id = memory.createId();
    memory.add(id, { role: "user", content: "The room is 5 by 4 by 3." });

    clock.value = 6_000;
    assert.deepEqual(memory.read(id), []);
    assert.equal(memory.has(id), false);
    assert.deepEqual(memory.ids(), []);

    memory.add(id, { role: "user", content: "How much paint for a different room?" });
    assert.deepEqual(
      memory.read(id).map((message) => message.content),
      ["How much paint for a different room?"],
    );
  });

  it("evicts the least recently active session when the store is full", () => {
    const clock = { value: 10_000 };
    const memory = createMemoryStore({ maxSessions: 2, ttlMs: 60_000, now: () => clock.value });
    const first = memory.createId();
    const second = memory.createId();
    const third = memory.createId();

    memory.add(first, { role: "user", content: "First room." });
    clock.value = 10_100;
    memory.add(second, { role: "user", content: "Second room." });
    clock.value = 10_200;
    memory.read(first);
    clock.value = 10_300;
    memory.add(third, { role: "user", content: "Third room." });

    assert.equal(memory.read(second), null);
    assert.deepEqual(memory.read(first).map((message) => message.content), ["First room."]);
    assert.deepEqual(memory.read(third).map((message) => message.content), ["Third room."]);
  });

  it("clears one session and leaves the other", () => {
    const memory = createMemoryStore();
    const first = memory.createId();
    const second = memory.createId();
    memory.add(first, { role: "user", content: "The room is 5 by 4 by 3." });
    memory.add(second, { role: "user", content: "Do you have silk?" });

    memory.clear(first);

    assert.equal(memory.read(first), null);
    assert.deepEqual(memory.read(second).map((message) => message.content), ["Do you have silk?"]);
  });
});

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

describe("chat sessions over HTTP", () => {
  it("sends the earlier turns back to the model on the next message", async () => {
    const seen = [];
    const memory = createMemoryStore();
    const app = createApp({
      memory,
      runChat: async (messages) => {
        seen.push(messages);
        const last = messages.at(-1).content;
        return { reply: `Reply to ${last}`, iterations: 1, stop: "completed", tools: [] };
      },
    });

    await withServer(app, async (port) => {
      const first = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "The room is 5 by 4 by 3." }),
      });
      const firstBody = await first.json();
      assert.equal(first.status, 200);
      assert.equal(parseSessionId(firstBody.session_id).ok, true);

      const second = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Use silk.", session_id: firstBody.session_id }),
      });
      const secondBody = await second.json();
      assert.equal(second.status, 200);
      assert.equal(secondBody.session_id, firstBody.session_id);

      assert.deepEqual(
        seen[1].map((message) => message.content),
        ["The room is 5 by 4 by 3.", "Reply to The room is 5 by 4 by 3.", "Use silk."],
      );

      const saved = await fetch(`http://127.0.0.1:${port}/api/sessions/${firstBody.session_id}`);
      const savedBody = await saved.json();
      assert.equal(saved.status, 200);
      assert.equal(savedBody.messages.length, 4);
      assert.equal(savedBody.messages[2].content, "Use silk.");
    });
  });

  it("does not keep a turn when the model call fails", async () => {
    const memory = createMemoryStore();
    const app = createApp({
      memory,
      runChat: async () => {
        const error = new Error("GROQ_API_KEY is not set.");
        error.status = 503;
        error.expose = true;
        throw error;
      },
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      });
      const body = await response.json();
      assert.equal(response.status, 503);
      assert.equal(body.session_id, undefined);
      assert.deepEqual(memory.ids(), []);
    });
  });

  it("deletes a session so the next message does not see the old room", async () => {
    const seen = [];
    const memory = createMemoryStore();
    const app = createApp({
      memory,
      runChat: async (messages) => {
        seen.push(messages.map((message) => message.content));
        return { reply: "Noted.", iterations: 1, stop: "completed", tools: [] };
      },
    });

    await withServer(app, async (port) => {
      const first = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "The room is 5 by 4 by 3." }),
      });
      const firstBody = await first.json();
      assert.equal(first.status, 200);

      const removed = await fetch(`http://127.0.0.1:${port}/api/sessions/${firstBody.session_id}`, {
        method: "DELETE",
      });
      assert.equal(removed.status, 204);
      assert.equal(await removed.text(), "");

      const missing = await fetch(`http://127.0.0.1:${port}/api/sessions/${firstBody.session_id}`);
      assert.equal(missing.status, 404);

      const again = await fetch(`http://127.0.0.1:${port}/api/sessions/${firstBody.session_id}`, {
        method: "DELETE",
      });
      assert.equal(again.status, 204);

      const next = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "How much paint for a different room?",
          session_id: firstBody.session_id,
        }),
      });
      assert.equal(next.status, 200);
      assert.deepEqual(seen[1], ["How much paint for a different room?"]);
    });
  });

  it("rejects a delete for a session id that is not a uuid", async () => {
    const app = createApp({
      runChat: async () => {
        throw new Error("should not run");
      },
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/sessions/nope`, {
        method: "DELETE",
      });
      const body = await response.json();
      assert.equal(response.status, 400);
      assert.match(body.error, /session_id/);
    });
  });

  it("returns an empty history after the session expires", async () => {
    const clock = { value: 20_000 };
    const seen = [];
    const app = createApp({
      memoryOptions: { ttlMs: 1_000, now: () => clock.value },
      runChat: async (messages) => {
        seen.push(messages.map((message) => message.content));
        return { reply: "Noted.", iterations: 1, stop: "completed", tools: [] };
      },
    });

    await withServer(app, async (port) => {
      const first = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "The room is 5 by 4 by 3." }),
      });
      const firstBody = await first.json();
      assert.equal(first.status, 200);

      clock.value = 21_000;
      const expired = await fetch(`http://127.0.0.1:${port}/api/sessions/${firstBody.session_id}`);
      const expiredBody = await expired.json();
      assert.equal(expired.status, 200);
      assert.deepEqual(expiredBody.messages, []);

      const next = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "How much paint for a different room?",
          session_id: firstBody.session_id,
        }),
      });
      assert.equal(next.status, 200);
      assert.deepEqual(seen[1], ["How much paint for a different room?"]);
    });
  });

  it("rejects a session id that we did not issue", async () => {
    const app = createApp({
      runChat: async () => {
        throw new Error("should not run");
      },
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello", session_id: "nope" }),
      });
      const body = await response.json();
      assert.equal(response.status, 400);
      assert.match(body.error, /session_id/);
    });
  });
});

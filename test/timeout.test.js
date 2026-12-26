import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import { runAgent } from "../src/agent.js";
import { withRateLimitRetry } from "../src/retry.js";
import { createApp } from "../src/server.js";
import {
  createTimeoutError,
  MODEL_TIMEOUT_CODE,
  MODEL_TIMEOUT_MESSAGE,
  withTimeout,
} from "../src/timeout.js";

const tools = {
  definitions: [],
  async execute() {
    throw new Error("no tool should run");
  },
};

function hangingClient(seen) {
  return {
    chat: {
      completions: {
        create(_params, options) {
          seen.signal = options?.signal;
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
              const error = new Error("aborted");
              error.name = "AbortError";
              reject(error);
            });
          });
        },
      },
    },
  };
}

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

describe("withTimeout", () => {
  it("aborts a hanging call and clears the timer", async () => {
    const cleared = [];
    let signal;
    await assert.rejects(
      () => withTimeout((nextSignal) => {
        signal = nextSignal;
        return new Promise(() => {});
      }, {
        timeoutMs: 25,
        clearTimeoutFn: (timer) => {
          cleared.push(timer);
          clearTimeout(timer);
        },
      }),
      (error) => error.code === MODEL_TIMEOUT_CODE && error.status === 504,
    );
    assert.equal(signal.aborted, true);
    assert.equal(cleared.length, 1);
  });

  it("returns a fast result and still clears the timer", async () => {
    const cleared = [];
    const result = await withTimeout(async () => "ok", {
      timeoutMs: 25,
      clearTimeoutFn: (timer) => {
        cleared.push(timer);
        clearTimeout(timer);
      },
    });
    assert.equal(result, "ok");
    assert.equal(cleared.length, 1);
  });
});

describe("runAgent timeout", () => {
  it("times out a hanging model and passes the aborted signal", async () => {
    const seen = {};
    await assert.rejects(
      () => runAgent({
        client: hangingClient(seen),
        model: "test-model",
        messages: [{ role: "user", content: "Hello" }],
        tools,
        timeoutMs: 25,
      }),
      (error) => error.code === MODEL_TIMEOUT_CODE && error.status === 504,
    );
    assert.equal(seen.signal.aborted, true);
  });

  it("lets a fast model finish", async () => {
    const client = {
      chat: {
        completions: {
          async create() {
            return { choices: [{ message: { role: "assistant", content: "Ready." } }] };
          },
        },
      },
    };
    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Hello" }],
      tools,
      timeoutMs: 25,
    });
    assert.equal(result.reply, "Ready.");
  });
});

describe("withRateLimitRetry", () => {
  it("does not retry a model timeout", async () => {
    let calls = 0;
    await assert.rejects(
      () => withRateLimitRetry(async () => {
        calls += 1;
        throw createTimeoutError();
      }, { sleep: async () => {} }),
      (error) => error.code === MODEL_TIMEOUT_CODE,
    );
    assert.equal(calls, 1);
  });
});

describe("POST /api/chat timeout", () => {
  it("returns 504 when the model hangs", async () => {
    const app = createApp({
      runChat: (history) => runAgent({
        client: hangingClient({}),
        model: "test-model",
        messages: history,
        tools,
        timeoutMs: 25,
      }),
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      });
      const body = await response.json();
      assert.equal(response.status, 504);
      assert.equal(body.error, MODEL_TIMEOUT_MESSAGE);
    });
  });
});

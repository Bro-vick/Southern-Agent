import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runAgent } from "../src/agent.js";
import {
  MAX_RATE_LIMIT_RETRIES,
  retryDelayMs,
  withRateLimitRetry,
} from "../src/retry.js";

function rateLimitError(retryAfter) {
  const error = new Error("rate limited");
  error.status = 429;
  if (retryAfter != null) error.headers = { "retry-after": String(retryAfter) };
  return error;
}

function textResponse(text) {
  return { choices: [{ message: { role: "assistant", content: text } }] };
}

describe("retryDelayMs", () => {
  it("uses Retry-After seconds, and never waits longer than 2 seconds", () => {
    assert.equal(retryDelayMs(rateLimitError(1), 0), 1000);
    assert.equal(retryDelayMs(rateLimitError(9), 0), 2000);
  });

  it("waits a little longer on each retry when Groq sends no header", () => {
    assert.equal(retryDelayMs(rateLimitError(), 0), 400);
    assert.equal(retryDelayMs(rateLimitError(), 1), 800);
  });
});

describe("withRateLimitRetry", () => {
  it("waits once and then returns the later success", async () => {
    const delays = [];
    let calls = 0;
    const result = await withRateLimitRetry(async () => {
      calls += 1;
      if (calls === 1) throw rateLimitError();
      return "ok";
    }, {
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    assert.equal(result, "ok");
    assert.equal(calls, 2);
    assert.deepEqual(delays, [400]);
  });

  it("does not retry an error that is not a rate limit", async () => {
    let calls = 0;
    await assert.rejects(
      () => withRateLimitRetry(async () => {
        calls += 1;
        const error = new Error("bad key");
        error.status = 401;
        throw error;
      }, { sleep: async () => {} }),
      /bad key/,
    );
    assert.equal(calls, 1);
  });
});

describe("runAgent rate limits", () => {
  it("retries the model call and returns the answer", async () => {
    let calls = 0;
    const delays = [];
    const client = {
      chat: {
        completions: {
          async create() {
            calls += 1;
            if (calls === 1) throw rateLimitError();
            return textResponse("Hello after the pause.");
          },
        },
      },
    };

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Hello" }],
      tools: {
        definitions: [],
        async execute() {
          throw new Error("no tool should run");
        },
      },
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    assert.equal(result.reply, "Hello after the pause.");
    assert.equal(calls, 2);
    assert.deepEqual(delays, [400]);
  });

  it("gives up after the retry limit", async () => {
    let calls = 0;
    const client = {
      chat: {
        completions: {
          async create() {
            calls += 1;
            throw rateLimitError();
          },
        },
      },
    };

    await assert.rejects(
      () => runAgent({
        client,
        model: "test-model",
        messages: [{ role: "user", content: "Hello" }],
        tools: { definitions: [], async execute() { return {}; } },
        sleep: async () => {},
      }),
      (error) => error.status === 429,
    );
    assert.equal(calls, MAX_RATE_LIMIT_RETRIES + 1);
  });
});

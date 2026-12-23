import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import { collectStream, runAgent } from "../src/agent.js";
import { createApp } from "../src/server.js";

async function* chunks(list) {
  for (const chunk of list) yield chunk;
}

function textChunk(text) {
  return { choices: [{ delta: { content: text } }] };
}

describe("collectStream", () => {
  it("reports the reply in the order the chunks arrive", async () => {
    const seen = [];
    const response = await collectStream(
      chunks([textChunk("You "), textChunk("need one tin.")]),
      (event) => seen.push(event),
    );

    assert.deepEqual(seen, [
      { type: "text", text: "You " },
      { type: "text", text: "need one tin." },
    ]);
    assert.equal(response.choices[0].message.content, "You need one tin.");
  });

  it("assembles a tool call from pieces and does not show those pieces as the reply", async () => {
    const seen = [];
    const response = await collectStream(
      chunks([
        {
          choices: [{
            delta: {
              tool_calls: [{ index: 0, id: "call_1", function: { name: "calculate_paint", arguments: "" } }],
            },
          }],
        },
        {
          choices: [{
            delta: {
              tool_calls: [{ index: 0, function: { arguments: "{\"length_m\":5}" } }],
            },
          }],
        },
      ]),
      (event) => seen.push(event),
    );

    assert.deepEqual(seen, []);
    const call = response.choices[0].message.tool_calls[0];
    assert.equal(call.id, "call_1");
    assert.equal(call.function.name, "calculate_paint");
    assert.equal(call.function.arguments, "{\"length_m\":5}");
  });

  it("clears text that arrived before a tool call", async () => {
    const seen = [];
    await collectStream(
      chunks([
        textChunk("Let me check. "),
        {
          choices: [{
            delta: {
              tool_calls: [{ index: 0, id: "call_2", function: { name: "check_stock", arguments: "{}" } }],
            },
          }],
        },
      ]),
      (event) => seen.push(event),
    );

    assert.deepEqual(seen, [
      { type: "text", text: "Let me check. " },
      { type: "clear" },
    ]);
  });
});

describe("runAgent streaming", () => {
  it("streams the final answer and still runs the tool from the first stream", async () => {
    const events = [];
    let step = 0;
    const client = {
      chat: {
        completions: {
          async create(params) {
            step += 1;
            assert.equal(params.stream, true);
            if (step === 1) {
              return chunks([
                {
                  choices: [{
                    delta: {
                      tool_calls: [{
                        index: 0,
                        id: "call_paint",
                        function: { name: "calculate_paint", arguments: "{\"length_m\":5}" },
                      }],
                    },
                  }],
                },
              ]);
            }
            return chunks([textChunk("One "), textChunk("tin.")]);
          },
        },
      },
    };

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "How much paint?" }],
      tools: {
        definitions: [{ type: "function", function: { name: "calculate_paint", parameters: { type: "object" } } }],
        async execute(name, args) {
          assert.equal(name, "calculate_paint");
          assert.equal(args.length_m, 5);
          return { tins_needed: 1 };
        },
      },
      onEvent: (event) => events.push(event),
    });

    assert.equal(result.reply, "One tin.");
    assert.equal(result.tools[0].name, "calculate_paint");
    assert.deepEqual(
      events.filter((event) => event.type === "text").map((event) => event.text),
      ["One ", "tin."],
    );
    assert.equal(events.some((event) => event.type === "tool" && event.tool.name === "calculate_paint"), true);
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

describe("POST /api/chat stream", () => {
  it("writes the reply as server-sent events and does not call a real model", async () => {
    const app = createApp({
      runChat: async (_messages, hooks = {}) => {
        hooks.onEvent?.({ type: "text", text: "You " });
        hooks.onEvent?.({ type: "text", text: "need one tin." });
        return { reply: "You need one tin.", iterations: 1, stop: "completed", tools: [] };
      },
    });

    await withServer(app, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hello", stream: true }),
      });
      const body = await response.text();
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /text\/event-stream/);
      assert.match(body, /event: text/);
      assert.match(body, /You /);
      assert.match(body, /need one tin\./);
      assert.match(body, /event: done/);
      assert.match(body, /"reply":"You need one tin\."/);
    });
  });
});

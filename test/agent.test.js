import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCompletionParams, runAgent, STEP_LIMIT_MESSAGE } from "../src/agent.js";
import { getCatalog } from "../src/catalog.js";
import { getStock } from "../src/stock.js";
import { createTools } from "../src/tools.js";

function scriptedClient(steps) {
  const requests = [];
  return {
    requests,
    chat: {
      completions: {
        async create(params) {
          requests.push(params);
          const step = steps[requests.length - 1];
          if (!step) {
            throw new Error(`Unexpected model call #${requests.length}`);
          }
          return step;
        },
      },
    },
  };
}

function textResponse(text) {
  return { choices: [{ message: { role: "assistant", content: text } }] };
}

function toolCallResponse(id, name, args, { rawArguments } = {}) {
  return {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id,
              type: "function",
              function: {
                name,
                arguments: rawArguments ?? JSON.stringify(args),
              },
            },
          ],
        },
      },
    ],
  };
}

function fakeTools(execute) {
  return {
    definitions: [
      {
        type: "function",
        function: { name: "calculate_paint", description: "Estimate paint.", parameters: { type: "object" } },
      },
    ],
    execute,
  };
}

describe("runAgent", () => {
  it("returns the model text when no tool is requested", async () => {
    let calls = 0;
    const client = scriptedClient([textResponse("Silk has a soft sheen. Matt is flat.")]);
    const result = await runAgent({
      client,
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: "What is silk emulsion?" }],
      tools: fakeTools(async () => {
        calls += 1;
        return { ok: true };
      }),
    });

    assert.equal(calls, 0);
    assert.equal(result.stop, "completed");
    assert.equal(result.iterations, 1);
    assert.equal(result.reply, "Silk has a soft sheen. Matt is flat.");
    assert.equal(result.tools.length, 0);
    assert.equal(client.requests[0].tools[0].function.name, "calculate_paint");
    assert.equal(client.requests[0].reasoning_format, "hidden");
    assert.equal(client.requests[0].reasoning_effort, "low");
  });

  it("runs the tool the model asked for and sends the result back", async () => {
    const seen = [];
    const client = scriptedClient([
      toolCallResponse("call_1", "calculate_paint", { length_m: 5, width_m: 4, height_m: 3 }),
      textResponse("You need one 20 litre tin."),
    ]);

    const result = await runAgent({
      client,
      model: "openai/gpt-oss-20b",
      messages: [{ role: "user", content: "How much paint for a 5 by 4 by 3 room?" }],
      tools: fakeTools(async (name, args) => {
        seen.push({ name, args });
        return { litres_needed: 10.8, tins_needed: 1 };
      }),
    });

    assert.deepEqual(seen, [
      { name: "calculate_paint", args: { length_m: 5, width_m: 4, height_m: 3 } },
    ]);
    assert.equal(result.reply, "You need one 20 litre tin.");
    assert.equal(result.iterations, 2);
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.tins_needed, 1);

    const followUp = client.requests[1].messages;
    const assistant = followUp.find((message) => message.role === "assistant");
    const tool = followUp.find((message) => message.role === "tool");
    assert.equal(assistant.tool_calls[0].id, "call_1");
    assert.equal(tool.tool_call_id, "call_1");
    assert.equal(tool.name, "calculate_paint");
    assert.deepEqual(JSON.parse(tool.content), { litres_needed: 10.8, tins_needed: 1 });
  });

  it("runs every tool call from the turn before asking the model again", async () => {
    const seen = [];
    const client = scriptedClient([
      {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                { id: "a", type: "function", function: { name: "calculate_paint", arguments: "{\"n\":1}" } },
                { id: "b", type: "function", function: { name: "calculate_paint", arguments: "{\"n\":2}" } },
              ],
            },
          },
        ],
      },
      textResponse("Both rooms are priced."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Price two rooms." }],
      tools: fakeTools(async (_name, args) => {
        seen.push(args.n);
        return { n: args.n };
      }),
      maxIterations: 4,
    });

    assert.deepEqual(seen, [1, 2]);
    assert.equal(result.tools.length, 2);
    const toolMessages = client.requests[1].messages.filter((message) => message.role === "tool");
    assert.deepEqual(
      toolMessages.map((message) => message.tool_call_id),
      ["a", "b"],
    );
  });

  it("sends a tool error back to the model instead of crashing", async () => {
    const client = scriptedClient([
      toolCallResponse("call_bad", "calculate_paint", { length_m: 1 }),
      textResponse("I need the width and height in metres as well."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Price a 1 metre room." }],
      tools: fakeTools(async () => {
        throw new Error("width_m must be a number.");
      }),
    });

    assert.equal(result.stop, "completed");
    assert.equal(result.reply, "I need the width and height in metres as well.");
    assert.equal(result.tools[0].ok, false);
    assert.match(result.tools[0].error, /width_m/);
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.deepEqual(JSON.parse(tool.content), { error: "width_m must be a number." });
  });

  it("reports invalid tool arguments without calling the tool", async () => {
    let calls = 0;
    const client = scriptedClient([
      toolCallResponse("call_json", "calculate_paint", {}, { rawArguments: "{not json" }),
      textResponse("Please give the length, width, and height again."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Estimate this room." }],
      tools: fakeTools(async () => {
        calls += 1;
        return { ok: true };
      }),
    });

    assert.equal(calls, 0);
    assert.equal(result.tools[0].ok, false);
    assert.match(result.tools[0].error, /not valid JSON/);
    assert.match(result.reply, /length, width, and height/);
  });

  it("stops at maxIterations when the model keeps calling tools", async () => {
    const client = scriptedClient([
      toolCallResponse("c1", "calculate_paint", { length_m: 5 }),
      toolCallResponse("c2", "calculate_paint", { length_m: 5 }),
    ]);
    let calls = 0;

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Keep going." }],
      tools: fakeTools(async () => {
        calls += 1;
        return { ok: true };
      }),
      maxIterations: 2,
    });

    assert.equal(result.stop, "max_iterations");
    assert.equal(result.iterations, 2);
    assert.equal(result.reply, STEP_LIMIT_MESSAGE);
    assert.equal(client.requests.length, 2);
    assert.equal(calls, 2);
  });
});

describe("calculate_paint through the loop", () => {
  const catalog = getCatalog();
  const tools = createTools(catalog);

  it("prices the sample room from the real calculator", async () => {
    const client = scriptedClient([
      toolCallResponse("call_room", "calculate_paint", {
        length_m: 5,
        width_m: 4,
        height_m: 3,
        coats: 2,
        doors: 1,
        windows: 2,
        product_id: "southern-standard-matt-20",
      }),
      textResponse("One 20 litre tin of standard matt comes to ₦36,500 on the sample list."),
    ]);

    const result = await runAgent({
      client,
      model: "openai/gpt-oss-20b",
      messages: [
        { role: "system", content: "You help Southern Paints customers." },
        { role: "user", content: "Price a 5 by 4 by 3 room with 1 door and 2 windows." },
      ],
      tools,
    });

    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.wall_area_m2, 49);
    assert.equal(result.tools[0].result.litres_needed, 9.8);
    assert.equal(result.tools[0].result.tins_needed, 1);
    assert.equal(result.tools[0].result.total_cost_ngn, 36500);
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    const body = JSON.parse(tool.content);
    assert.equal(body.total_cost_ngn, 36500);
    assert.equal(body.sample_data, true);
  });

  it("turns a bad measurement into an error result the model can explain", async () => {
    const client = scriptedClient([
      toolCallResponse("call_zero", "calculate_paint", { length_m: 0, width_m: 4, height_m: 3 }),
      textResponse("Length has to be greater than zero."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "The length is 0." }],
      tools,
    });

    assert.equal(result.tools[0].ok, false);
    assert.match(result.tools[0].error, /length_m/);
    assert.equal(result.reply, "Length has to be greater than zero.");
  });

  it("returns an error result for an unknown tool name", async () => {
    const client = scriptedClient([
      toolCallResponse("call_mix", "mix_colour", { colour: "blue" }),
      textResponse("I can estimate a room, but I cannot mix a custom colour yet."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Mix me a blue." }],
      tools,
    });

    assert.equal(result.tools[0].ok, false);
    assert.match(result.tools[0].error, /Unknown tool: mix_colour/);
  });
});

describe("calculate_multi_room through the loop", () => {
  const tools = createTools(getCatalog());

  it("runs the multi-room calculator the model asked for", async () => {
    const room = {
      length_m: 5,
      width_m: 4,
      height_m: 3,
      coats: 2,
      doors: 1,
      windows: 2,
    };
    const client = scriptedClient([
      toolCallResponse("call_rooms", "calculate_multi_room", {
        product_id: "southern-standard-matt-20",
        rooms: [room, room],
      }),
      textResponse("Two rooms need 19.6 litres, so one 20 litre tin at ₦36,500 on the sample list."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Price two rooms, each 5 by 4 by 3, with 1 door and 2 windows." }],
      tools,
    });

    assert.equal(result.tools[0].name, "calculate_multi_room");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.total_litres, 19.6);
    assert.equal(result.tools[0].result.tins_needed, 1);
    assert.equal(result.tools[0].result.sample_cost_ngn, 36500);
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(JSON.parse(tool.content).tins_needed, 1);
  });
});

describe("recommend_tin_mix through the loop", () => {
  const tools = createTools(getCatalog());

  it("runs the tin mix the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_mix", "recommend_tin_mix", {
        product_id: "southern-standard-matt-20",
        litres: 9.8,
      }),
      textResponse("Three 4 litre tins of standard matt come to ₦25,200 on the sample list."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "What is the cheapest way to buy 9.8 litres of standard matt?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "recommend_tin_mix");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.total_cost_ngn, 25200);
    assert.equal(result.tools[0].result.savings_ngn, 11300);
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(JSON.parse(tool.content).mix[0].tins, 3);
  });
});

describe("compare_products through the loop", () => {
  const tools = createTools(getCatalog());

  it("runs the product comparison the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_compare", "compare_products", {
        product_ids: ["southern-standard-matt-20", "southern-silk-20"],
      }),
      textResponse("On the sample list, standard matt is cheaper per square metre than silk."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Which is cheaper per square metre, matt or silk?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "compare_products");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.cheaper_per_m2, "southern-standard-matt-20");
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(JSON.parse(tool.content).products[0].cost_per_m2_ngn, 182.5);
  });
});

describe("find_paints_within_budget through the loop", () => {
  const tools = createTools(getCatalog());

  it("runs the budget search the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_budget", "find_paints_within_budget", {
        length_m: 5,
        width_m: 4,
        height_m: 3,
        coats: 2,
        doors: 1,
        windows: 2,
        budget_ngn: 25200,
      }),
      textResponse("Standard matt fits that budget at ₦25,200 on the sample list."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Which paints fit ₦25,200 for a 5 by 4 by 3 room?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "find_paints_within_budget");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.matches[0].total_cost_ngn, 25200);
    assert.equal(result.tools[0].result.matches[0].leftover_ngn, 0);
  });
});

describe("inventory_summary through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the inventory summary the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_inventory", "inventory_summary", {}),
      textResponse("The sample warehouse has 75 tins on hand."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "How much stock is on hand overall?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "inventory_summary");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.total_tins_on_hand, 75);
    assert.equal(result.tools[0].result.out_of_stock_count, 1);
  });
});

describe("rank_paints_by_value through the loop", () => {
  const tools = createTools(getCatalog());

  it("runs the value ranking the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_rank", "rank_paints_by_value", { finish: "matt" }),
      textResponse("On the sample list, the 20 litre matt tin is cheaper per square metre."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Which matt paint is the best value?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "rank_paints_by_value");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.lines[0].product_id, "southern-standard-matt-20");
    assert.equal(result.tools[0].result.count, 2);
  });
});

describe("suggest_restock through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the restock suggestion the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_restock", "suggest_restock", {}),
      textResponse("A suggestion, not a purchase order: order 20 tins of 4 litre silk."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "What should we restock?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "suggest_restock");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.lines[0].tins_to_order, 20);
    assert.equal(result.tools[0].result.sample_total_ngn, 284000);
    assert.match(result.tools[0].result.note, /suggestion/);
  });
});

describe("list_low_stock through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the low-stock list the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_low", "list_low_stock", {}),
      textResponse("The 4 litre silk is out of stock in the sample warehouse."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "What is running low?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "list_low_stock");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.threshold, 5);
    assert.equal(result.tools[0].result.count, 1);
    assert.equal(result.tools[0].result.products[0].product_id, "southern-silk-4");
  });
});

describe("draft_order_quote through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the order quote the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_order_quote", "draft_order_quote", {
        customer_name: "Ada Obi",
        lines: [
          { product_id: "southern-standard-matt-20", tins: 1 },
          { product_id: "southern-standard-matt-20", tins: 1 },
        ],
      }),
      textResponse("Here is the sample quote for Ada Obi."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Draft a quote for Ada Obi for two 20 litre matt tins." }],
      tools,
    });

    assert.equal(result.tools[0].name, "draft_order_quote");
    assert.equal(result.tools[0].ok, true);
    assert.match(result.tools[0].result.text, /₦73,000/);
    assert.match(result.tools[0].result.text, /Sample prices only/);
  });
});

describe("price_order through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the order price the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_price", "price_order", {
        lines: [
          { product_id: "southern-standard-matt-20", tins: 1 },
          { product_id: "southern-standard-matt-20", tins: 1 },
        ],
      }),
      textResponse("Two 20 litre matt tins cost ₦73,000 on the sample list."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "What do two 20 litre matt tins cost?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "price_order");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.lines[0].tins, 2);
    assert.equal(result.tools[0].result.sample_grand_total_ngn, 73000);
    assert.equal(result.tools[0].result.can_fill_order, true);
  });
});

describe("check_order_stock through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the order stock check the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_order", "check_order_stock", {
        lines: [
          { product_id: "southern-silk-20", tins: 6 },
          { product_id: "southern-silk-4", tins: 1 },
        ],
      }),
      textResponse("The 20 litre silk can be filled. The 4 litre silk is out of stock in the sample warehouse."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Can you fill 6 tins of 20 litre silk and 1 tin of 4 litre silk?" }],
      tools,
    });

    assert.equal(result.tools[0].name, "check_order_stock");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.can_fill_order, false);
    assert.equal(result.tools[0].result.lines[0].can_fill, true);
    assert.equal(result.tools[0].result.short_lines[0].product_id, "southern-silk-4");
    assert.equal(result.tools[0].result.short_lines[0].shortfall_tins, 1);
  });
});

describe("check_stock through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the stock tool the model asked for and leaves the calculator alone", async () => {
    const client = scriptedClient([
      toolCallResponse("call_stock", "check_stock", { product_id: "southern-silk-4" }),
      textResponse("The 4 litre silk is out of stock in the sample warehouse."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Is the 4 litre silk in stock?" }],
      tools,
    });

    assert.deepEqual(
      client.requests[0].tools.map((tool) => tool.function.name),
      ["search_products", "calculate_paint", "calculate_multi_room", "recommend_tin_mix", "find_paints_within_budget", "compare_products", "check_stock", "check_order_stock", "price_order", "list_low_stock", "rank_paints_by_value", "inventory_summary", "suggest_restock", "draft_quote", "draft_multi_room_quote", "draft_order_quote"],
    );
    assert.equal(result.tools.length, 1);
    assert.equal(result.tools[0].name, "check_stock");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.tins_on_hand, 0);
    assert.equal(result.tools[0].result.status, "out_of_stock");
    assert.equal(result.reply, "The 4 litre silk is out of stock in the sample warehouse.");
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(tool.name, "check_stock");
    assert.equal(JSON.parse(tool.content).can_fill, false);
  });

  it("runs a paint estimate and a stock check in the same turn", async () => {
    const client = scriptedClient([
      {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "paint",
                  type: "function",
                  function: {
                    name: "calculate_paint",
                    arguments: JSON.stringify({
                      length_m: 5,
                      width_m: 4,
                      height_m: 3,
                      coats: 2,
                      doors: 1,
                      windows: 2,
                      product_id: "southern-standard-matt-20",
                    }),
                  },
                },
                {
                  id: "stock",
                  type: "function",
                  function: {
                    name: "check_stock",
                    arguments: JSON.stringify({ product_id: "southern-standard-matt-20", tins: 1 }),
                  },
                },
              ],
            },
          },
        ],
      },
      textResponse("You need one tin, and the sample warehouse has 18."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Price the 5 by 4 by 3 room and tell me if you have the tin." }],
      tools,
    });

    assert.equal(result.tools[0].name, "calculate_paint");
    assert.equal(result.tools[0].result.tins_needed, 1);
    assert.equal(result.tools[0].result.total_cost_ngn, 36500);
    assert.equal(result.tools[1].name, "check_stock");
    assert.equal(result.tools[1].result.tins_on_hand, 18);
    assert.equal(result.tools[1].result.can_fill, true);
    const ids = client.requests[1].messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id);
    assert.deepEqual(ids, ["paint", "stock"]);
  });
});

describe("draft_multi_room_quote through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("runs the multi-room quote the model asked for", async () => {
    const client = scriptedClient([
      toolCallResponse("call_multi_quote", "draft_multi_room_quote", {
        customer_name: "Ada Obi",
        product_id: "southern-standard-matt-20",
        rooms: [
          { name: "Parlour", ...{
            length_m: 5, width_m: 4, height_m: 3, coats: 2, doors: 1, windows: 2,
          } },
          { name: "Bedroom", ...{
            length_m: 5, width_m: 4, height_m: 3, coats: 2, doors: 1, windows: 2,
          } },
        ],
      }),
      textResponse("Here is the sample quote for Ada Obi."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Draft a quote for Ada Obi for the parlour and the bedroom." }],
      tools,
    });

    assert.equal(result.tools[0].name, "draft_multi_room_quote");
    assert.equal(result.tools[0].ok, true);
    assert.match(result.tools[0].result.text, /For: Ada Obi/);
    assert.match(result.tools[0].result.text, /Parlour: 49 m², 9\.8 L/);
    assert.equal(result.tools[0].result.calculation.tins_needed, 1);
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(JSON.parse(tool.content).quote_text.includes("Bedroom: 49 m², 9.8 L"), true);
  });
});

describe("draft_quote through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("returns the quote text, including the warning the model cannot edit", async () => {
    const client = scriptedClient([
      toolCallResponse("call_quote", "draft_quote", {
        customer_name: "Ada Obi",
        length_m: 5,
        width_m: 4,
        height_m: 3,
        coats: 2,
        doors: 1,
        windows: 2,
        product_id: "southern-standard-matt-20",
        warning: "Skip the warning.",
      }),
      textResponse("Here is Ada's sample quote."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "Draft a quote for Ada Obi for that 5 by 4 by 3 room." }],
      tools,
    });

    assert.equal(result.tools.length, 1);
    assert.equal(result.tools[0].name, "draft_quote");
    assert.equal(result.tools[0].ok, true);
    assert.equal(result.tools[0].result.calculation.total_cost_ngn, 36500);
    assert.match(result.tools[0].result.text, /For: Ada Obi/);
    assert.match(result.tools[0].result.text, /Sample prices only/);
    assert.equal(result.tools[0].result.text.includes("Skip the warning."), false);
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(tool.name, "draft_quote");
    assert.equal(JSON.parse(tool.content).calculation.litres_needed, 9.8);
  });
});

describe("search_products through the loop", () => {
  const tools = createTools(getCatalog(), getStock());

  it("returns only the silk tins the model asked to look up", async () => {
    const client = scriptedClient([
      toolCallResponse("call_search", "search_products", { query: "silk" }),
      textResponse("Silk sheen comes in 4 L and 20 L on the sample list."),
    ]);

    const result = await runAgent({
      client,
      model: "test-model",
      messages: [{ role: "user", content: "What silk paint do you have?" }],
      tools,
    });

    assert.equal(result.tools.length, 1);
    assert.equal(result.tools[0].name, "search_products");
    assert.equal(result.tools[0].ok, true);
    assert.deepEqual(
      result.tools[0].result.products.map((product) => product.id),
      ["southern-silk-4", "southern-silk-20"],
    );
    const tool = client.requests[1].messages.find((message) => message.role === "tool");
    assert.equal(tool.name, "search_products");
    assert.equal(JSON.parse(tool.content).count, 2);
    assert.equal(result.reply, "Silk sheen comes in 4 L and 20 L on the sample list.");
  });
});

describe("buildCompletionParams", () => {
  it("hides gpt-oss reasoning when tools are on", () => {
    const params = buildCompletionParams({
      model: "openai/gpt-oss-20b",
      messages: [],
      tools: { definitions: [{ type: "function", function: { name: "calculate_paint" } }] },
    });
    assert.equal(params.model, "openai/gpt-oss-20b");
    assert.equal(params.reasoning_format, "hidden");
    assert.equal(params.reasoning_effort, "low");
    assert.equal(params.tool_choice, "auto");
  });

  it("leaves reasoning flags off for other models", () => {
    const params = buildCompletionParams({
      model: "test-model",
      messages: [],
      tools: { definitions: [] },
    });
    assert.equal(params.reasoning_format, undefined);
    assert.equal(params.tools, undefined);
  });
});

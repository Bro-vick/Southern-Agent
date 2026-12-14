import { randomUUID } from "node:crypto";

/**
 * The agent loop, written by hand.
 *
 * Each turn we send the conversation and the tool schemas to the model.
 * If it asks to run a tool, we run it here, append the result, and ask again.
 * If a tool throws, we send the error back so the model can recover.
 * We stop when the model answers in plain text, or when we hit maxIterations.
 *
 * Groq rejects raw reasoning traces once tools are enabled, so gpt-oss calls
 * set reasoning_format to "hidden". The lesson stays on the tool call itself.
 */

export const DEFAULT_MAX_ITERATIONS = 6;

export const STEP_LIMIT_MESSAGE =
  "I stopped because I hit the step limit before a final answer. Please ask again with the room length, width, and height in metres.";

export function buildCompletionParams({ model, messages, tools }) {
  const definitions = tools?.definitions ?? [];
  const params = {
    model,
    messages,
    temperature: 0.6,
    max_completion_tokens: 2048,
  };

  if (definitions.length > 0) {
    params.tools = definitions;
    params.tool_choice = "auto";
  }

  if (String(model).includes("gpt-oss")) {
    params.reasoning_effort = "low";
    if (definitions.length > 0) {
      params.reasoning_format = "hidden";
    }
  }

  return params;
}

function readText(content) {
  if (typeof content === "string") return content;
  if (content == null) return "";
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      })
      .join("");
  }
  return "";
}

function normalizeToolCalls(toolCalls) {
  return toolCalls.map((call, index) => {
    const raw = call?.function?.arguments;
    const argumentsText = typeof raw === "string" ? raw : JSON.stringify(raw ?? {});
    const name = typeof call?.function?.name === "string" ? call.function.name : "";
    const id = typeof call?.id === "string" && call.id ? call.id : `call_${index}_${randomUUID()}`;
    return {
      id,
      type: "function",
      function: {
        name,
        arguments: argumentsText,
      },
    };
  });
}

function toolMessage(id, name, body) {
  return {
    role: "tool",
    tool_call_id: id,
    name: name || "unknown",
    content: JSON.stringify(body),
  };
}

async function runToolCall(call, tools) {
  const name = call.function.name;
  const id = call.id;
  let args;

  try {
    const raw = call.function.arguments;
    if (raw == null || raw === "") args = {};
    else args = JSON.parse(raw);
  } catch {
    const error = `Arguments for ${name || "the tool"} were not valid JSON.`;
    return {
      message: toolMessage(id, name, { error }),
      trace: { name: name || "unknown", ok: false, arguments: null, error },
    };
  }

  if (!name) {
    const error = "The model asked for a tool without a name.";
    return {
      message: toolMessage(id, name, { error }),
      trace: { name: "unknown", ok: false, arguments: args, error },
    };
  }

  try {
    const result = await tools.execute(name, args);
    if (result == null || typeof result !== "object") {
      const error = `Tool ${name} returned nothing.`;
      return {
        message: toolMessage(id, name, { error }),
        trace: { name, ok: false, arguments: args, error },
      };
    }
    return {
      message: toolMessage(id, name, result),
      trace: { name, ok: true, arguments: args, result },
    };
  } catch (err) {
    const error = err instanceof Error && err.message ? err.message : `Tool ${name} failed.`;
    return {
      message: toolMessage(id, name, { error }),
      trace: { name, ok: false, arguments: args, error },
    };
  }
}

function toAssistantMessage(message, toolCalls) {
  const content = readText(message.content);
  const next = {
    role: "assistant",
    content: content ? content : null,
  };
  if (toolCalls.length > 0) next.tool_calls = toolCalls;
  if (typeof message.reasoning === "string" && message.reasoning) {
    next.reasoning = message.reasoning;
  }
  return next;
}

/**
 * @param {object} options
 * @param {{ chat: { completions: { create: Function } } }} options.client OpenAI-compatible client. Tests pass a fake.
 * @param {string} options.model
 * @param {Array<{ role: string, content?: string }>} options.messages
 * @param {{ definitions: object[], execute: Function }} options.tools
 * @param {number} [options.maxIterations]
 */
export async function runAgent({ client, model, messages, tools, maxIterations = DEFAULT_MAX_ITERATIONS }) {
  if (!client?.chat?.completions?.create) {
    throw new Error("The agent needs a chat client.");
  }
  if (!tools?.execute) {
    throw new Error("The agent needs tools.");
  }

  const conversation = messages.map((message) => ({ ...message }));
  const trace = [];
  const limit = maxIterations;

  for (let step = 0; step < limit; step += 1) {
    const response = await client.chat.completions.create(
      buildCompletionParams({ model, messages: conversation, tools }),
    );

    const message = response?.choices?.[0]?.message;
    if (!message) {
      throw new Error("The model returned no message.");
    }

    const toolCalls = normalizeToolCalls(message.tool_calls ?? []);
    conversation.push(toAssistantMessage(message, toolCalls));

    if (toolCalls.length === 0) {
      const reply = readText(message.content).trim();
      return {
        reply: reply || "I could not produce an answer. Please try again.",
        iterations: step + 1,
        stop: "completed",
        tools: trace,
        messages: conversation,
      };
    }

    for (const call of toolCalls) {
      const outcome = await runToolCall(call, tools);
      trace.push(outcome.trace);
      conversation.push(outcome.message);
    }
  }

  return {
    reply: STEP_LIMIT_MESSAGE,
    iterations: limit,
    stop: "max_iterations",
    tools: trace,
    messages: conversation,
  };
}

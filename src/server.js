import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import OpenAI from "openai";
import { runAgent, DEFAULT_MAX_ITERATIONS } from "./agent.js";
import { getCatalog } from "./catalog.js";
import { getStock } from "./stock.js";
import { config } from "./config.js";
import { attachRequestId, requestLogger } from "./log.js";
import { createMemoryStore, parseSessionId, parseUserMessage, trimToTokenBudget } from "./memory.js";
import { createRateLimiter } from "./rateLimit.js";
import { buildSystemPrompt } from "./prompt.js";
import { createTools } from "./tools.js";
import { attachGracefulShutdown } from "./shutdown.js";
import { isTimeoutError, MODEL_TIMEOUT_MESSAGE } from "./timeout.js";
import { validateChatBody } from "./validateChat.js";

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));

const KEY_MISSING_MESSAGE =
  "GROQ_API_KEY is not set. Copy .env.example to .env, add your Groq key, and restart the server.";

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

let client;

function getClient() {
  if (!config.groqApiKey) {
    throw httpError(503, KEY_MISSING_MESSAGE);
  }
  if (!client) {
    client = new OpenAI({
      apiKey: config.groqApiKey,
      baseURL: config.groqBaseURL,
    });
  }
  return client;
}

async function defaultRunChat(history, hooks = {}) {
  const catalog = getCatalog();
  const stock = getStock();
  return runAgent({
    client: getClient(),
    model: config.model,
    messages: [{ role: "system", content: buildSystemPrompt(catalog) }, ...history],
    tools: createTools(catalog, stock),
    maxIterations: DEFAULT_MAX_ITERATIONS,
    onEvent: hooks.onEvent,
    timeoutMs: config.timeoutMs,
  });
}

function writeSse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * Keep customer turns. Drop anything the browser should not be able to set,
 * including system instructions and previous tool results.
 */
export function normalizeIncoming(body) {
  const history = Array.isArray(body?.messages) ? body.messages : [];
  const extra = typeof body?.message === "string" ? body.message : null;
  const combined = extra == null ? history : [...history, { role: "user", content: extra }];
  const cleaned = [];

  for (const message of combined) {
    if (!message || (message.role !== "user" && message.role !== "assistant")) continue;
    if (typeof message.content !== "string") continue;
    const parsed = parseUserMessage(message.content);
    if (!parsed.ok) continue;
    cleaned.push({ role: message.role, content: parsed.text });
  }

  const recent = trimToTokenBudget(cleaned);
  if (recent.length === 0 || recent.at(-1).role !== "user") {
    throw httpError(400, "Send a message to the assistant.");
  }
  return recent;
}

function publicTool(entry) {
  if (entry.ok) {
    return {
      name: entry.name,
      ok: true,
      arguments: entry.arguments,
      result: entry.result,
    };
  }
  return {
    name: entry.name,
    ok: false,
    arguments: entry.arguments,
    error: entry.error,
  };
}

function toHttpError(err) {
  if (err?.expose && (err.status === 400 || err.status === 503)) {
    return { status: err.status, error: err.message };
  }
  if (err?.status === 401) {
    return {
      status: 401,
      error: "Groq rejected GROQ_API_KEY. Check the key in .env and restart the server.",
    };
  }
  if (err?.status === 429) {
    return {
      status: 429,
      error: "Groq is still rate limiting after a short wait. Try again in a moment.",
    };
  }
  if (isTimeoutError(err)) {
    return {
      status: 504,
      error: MODEL_TIMEOUT_MESSAGE,
    };
  }
  console.error(err);
  return {
    status: 502,
    error: "The model could not complete that request. Check GROQ_MODEL and try again.",
  };
}

export function createApp({
  runChat = defaultRunChat,
  catalog = getCatalog(),
  stock = getStock(),
  memory,
  memoryOptions,
  log = () => {},
  now = Date.now,
  rateLimit,
} = {}) {
  const store = memory ?? createMemoryStore({ now, ...(memoryOptions ?? {}) });
  const app = express();
  const startedAt = now();
  const chatLimiter = typeof rateLimit === "function"
    ? rateLimit
    : createRateLimiter({ now, ...(rateLimit ?? {}) });
  app.disable("x-powered-by");
  app.use(attachRequestId());
  app.use(requestLogger({ log, now }));
  app.use(express.json({ limit: "48kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      status: "ok",
      uptime_seconds: Math.max(0, Math.floor((now() - startedAt) / 1000)),
      model: config.model,
      configured: Boolean(config.groqApiKey),
    });
  });

  app.get("/api/products", (_req, res) => {
    const onHand = new Map(stock.items.map((item) => [item.product_id, item.tins_on_hand]));
    res.json({
      notice: catalog.notice,
      stock_notice: stock.notice,
      currency: catalog.currency,
      products: catalog.products.map((product) => ({
        ...product,
        tins_on_hand: onHand.has(product.id) ? onHand.get(product.id) : null,
      })),
    });
  });

  app.get("/api/sessions/:id", (req, res) => {
    const parsed = parseSessionId(req.params.id);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const messages = store.read(parsed.id);
    if (!messages) {
      res.status(404).json({ error: "That chat is not in memory. Starting the server again clears it." });
      return;
    }
    res.json({ session_id: parsed.id, messages });
  });

  app.delete("/api/sessions/:id", (req, res) => {
    const parsed = parseSessionId(req.params.id);
    if (!parsed.ok || !parsed.id) {
      res.status(400).json({ error: parsed.error || "session_id must be the id from an earlier reply." });
      return;
    }
    store.clear(parsed.id);
    res.status(204).end();
  });

  app.post("/api/chat", chatLimiter, async (req, res) => {
    try {
      const checked = validateChatBody(req.body);
      if (!checked.ok) throw httpError(400, checked.error);

      const legacyThread = Array.isArray(req.body?.messages) && req.body.session_id == null;
      if (legacyThread) {
        const history = normalizeIncoming(req.body);
        const result = await runChat(history);
        res.json({
          reply: result.reply,
          iterations: result.iterations,
          stop: result.stop,
          tools: Array.isArray(result.tools) ? result.tools.map(publicTool) : [],
        });
        return;
      }

      const parsedMessage = parseUserMessage(req.body?.message);
      if (!parsedMessage.ok) throw httpError(400, parsedMessage.error);
      const parsedId = parseSessionId(req.body?.session_id);
      if (!parsedId.ok) throw httpError(400, parsedId.error);

      const sessionId = parsedId.id ?? store.createId();
      const history = store.add(sessionId, { role: "user", content: parsedMessage.text });
      const stream = req.body?.stream === true;
      if (stream) {
        res.status(200);
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
      }
      try {
        const result = await runChat(history, {
          onEvent: stream ? (event) => writeSse(res, event.type, event) : undefined,
        });
        const reply = typeof result.reply === "string" ? result.reply : "";
        store.add(sessionId, { role: "assistant", content: reply.slice(0, 2000) });
        const payload = {
          reply,
          session_id: sessionId,
          iterations: result.iterations,
          stop: result.stop,
          tools: Array.isArray(result.tools) ? result.tools.map(publicTool) : [],
        };
        if (stream) {
          writeSse(res, "done", payload);
          res.end();
          return;
        }
        res.json(payload);
      } catch (err) {
        store.dropLast(sessionId);
        if (stream) {
          const httpError = toHttpError(err);
          writeSse(res, "error", { error: httpError.error });
          res.end();
          return;
        }
        throw err;
      }
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const httpError = toHttpError(err);
      res.status(httpError.status).json({ error: httpError.error });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  app.use(express.static(publicDir));

  app.use((err, _req, res, _next) => {
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Send a JSON body." });
      return;
    }
    if (err?.type === "entity.too.large") {
      res.status(413).json({ error: "That message is too large." });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong." });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const app = createApp({ log: console.log });
  const server = app.listen(config.port, () => {
    console.log(`Southern Agent is running at http://localhost:${config.port}`);
  });
  server.on("error", (err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
  attachGracefulShutdown({ server, log: console.log });
}

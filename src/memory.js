import { randomUUID } from "node:crypto";

/**
 * Short-term memory for one running server.
 * A chat session is a list of user and assistant turns, kept in a Map.
 * Restart the process and the Map is empty. That is the whole store.
 *
 * Groq's free tier is about 8,000 tokens per minute. We do not send the
 * whole chat forever. Each request keeps the newest turns that fit in
 * HISTORY_TOKEN_BUDGET. A token is estimated as 4 characters, which is
 * rough and good enough for a cap.
 */

export const MAX_MESSAGE_CHARS = 500;
export const HISTORY_TOKEN_BUDGET = 1200;
export const MESSAGE_OVERHEAD = 4;
export const MAX_SESSIONS = 100;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function estimateTokens(text) {
  const length = String(text ?? "").length;
  if (length === 0) return 0;
  return Math.ceil(length / 4);
}

export function parseUserMessage(value) {
  if (typeof value !== "string") {
    return { ok: false, error: "Send a message to the assistant." };
  }
  const text = value.trim();
  if (!text) {
    return { ok: false, error: "Send a message to the assistant." };
  }
  if (text.length > MAX_MESSAGE_CHARS) {
    return { ok: false, error: `Keep the message under ${MAX_MESSAGE_CHARS} characters.` };
  }
  return { ok: true, text };
}

export function parseSessionId(value) {
  if (value == null || value === "") return { ok: true, id: null };
  if (typeof value !== "string" || !UUID_V4.test(value)) {
    return { ok: false, error: "session_id must be the id from an earlier reply." };
  }
  return { ok: true, id: value.toLowerCase() };
}

/**
 * Keep the newest turns that fit. The latest message is always kept,
 * even when it is the only one that fits.
 */
export function trimToTokenBudget(messages, {
  budget = HISTORY_TOKEN_BUDGET,
  overhead = MESSAGE_OVERHEAD,
} = {}) {
  const kept = [];
  let used = 0;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const cost = estimateTokens(message.content) + overhead;
    if (kept.length > 0 && used + cost > budget) break;
    kept.push(message);
    used += cost;
  }

  return kept.reverse();
}

export function createMemoryStore() {
  const sessions = new Map();

  function touch(id, messages) {
    sessions.delete(id);
    sessions.set(id, { messages, updatedAt: Date.now() });
    while (sessions.size > MAX_SESSIONS) {
      const oldest = sessions.keys().next().value;
      sessions.delete(oldest);
    }
  }

  return {
    createId() {
      return randomUUID();
    },

    has(id) {
      return sessions.has(id);
    },

    read(id) {
      const session = sessions.get(id);
      if (!session) return null;
      return session.messages.map((message) => ({ ...message }));
    },

    add(id, message) {
      const existing = sessions.get(id)?.messages ?? [];
      const messages = trimToTokenBudget([...existing, { role: message.role, content: message.content }]);
      touch(id, messages);
      return messages.map((item) => ({ ...item }));
    },

    ids() {
      return [...sessions.keys()];
    },

    dropLast(id) {
      const session = sessions.get(id);
      if (!session || session.messages.length === 0) return;
      session.messages.pop();
      if (session.messages.length === 0) {
        sessions.delete(id);
        return;
      }
      session.updatedAt = Date.now();
    },

    clear(id) {
      sessions.delete(id);
    },
  };
}

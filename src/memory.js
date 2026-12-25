import { randomUUID } from "node:crypto";

/**
 * Short-term memory for one running server.
 * A chat session is a list of user and assistant turns, kept in a Map.
 * Restart the process and the Map is empty.
 *
 * A session that sits unused for SESSION_TTL_MS is forgotten. The store
 * also keeps at most MAX_SESSIONS chats, and drops the least recently
 * used one when a new chat would go over that cap.
 *
 * Groq's free tier is about 8,000 tokens per minute. We do not send the
 * whole chat forever. Each request keeps the newest turns that fit in
 * HISTORY_TOKEN_BUDGET. A token is estimated as 4 characters, which is
 * rough and good enough for a cap.
 */

export const MAX_MESSAGE_CHARS = 500;
export const HISTORY_TOKEN_BUDGET = 1200;
export const MESSAGE_OVERHEAD = 4;
export const MAX_SESSIONS = 200;
export const SESSION_TTL_MS = 30 * 60 * 1000;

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

export function createMemoryStore({
  ttlMs = SESSION_TTL_MS,
  maxSessions = MAX_SESSIONS,
  now = () => Date.now(),
} = {}) {
  const sessions = new Map();

  function isExpired(session, current) {
    return current - session.lastActiveAt >= ttlMs;
  }

  function pruneExpired(current = now()) {
    for (const [id, session] of sessions) {
      if (isExpired(session, current)) sessions.delete(id);
    }
  }

  function remember(id, messages, current) {
    sessions.delete(id);
    sessions.set(id, { messages, lastActiveAt: current });
  }

  function evictForNewSession(current) {
    pruneExpired(current);
    while (sessions.size >= maxSessions) {
      let oldestId = null;
      let oldestAt = Infinity;
      for (const [id, session] of sessions) {
        if (session.lastActiveAt < oldestAt) {
          oldestAt = session.lastActiveAt;
          oldestId = id;
        }
      }
      if (oldestId == null) break;
      sessions.delete(oldestId);
    }
  }

  function liveSession(id) {
    const session = sessions.get(id);
    if (!session) return null;
    if (isExpired(session, now())) {
      sessions.delete(id);
      return null;
    }
    return session;
  }

  return {
    createId() {
      return randomUUID();
    },

    has(id) {
      return liveSession(id) != null;
    },

    read(id) {
      const session = sessions.get(id);
      if (!session) return null;
      const current = now();
      if (isExpired(session, current)) {
        sessions.delete(id);
        return [];
      }
      session.lastActiveAt = current;
      sessions.delete(id);
      sessions.set(id, session);
      return session.messages.map((message) => ({ ...message }));
    },

    add(id, message) {
      const current = now();
      const existing = liveSession(id);
      if (!existing) evictForNewSession(current);
      const prior = existing?.messages ?? [];
      const messages = trimToTokenBudget([...prior, { role: message.role, content: message.content }]);
      remember(id, messages, current);
      return messages.map((item) => ({ ...item }));
    },

    ids() {
      pruneExpired();
      return [...sessions.keys()];
    },

    dropLast(id) {
      const session = liveSession(id);
      if (!session || session.messages.length === 0) return;
      session.messages.pop();
      if (session.messages.length === 0) {
        sessions.delete(id);
        return;
      }
      remember(id, session.messages, now());
    },

    clear(id) {
      sessions.delete(id);
    },
  };
}

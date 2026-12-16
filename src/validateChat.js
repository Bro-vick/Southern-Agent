import { MAX_MESSAGE_CHARS, parseUserMessage } from "./memory.js";

/**
 * Checks the chat request before we call the model.
 * Each failure is one sentence that names the field.
 * The calculator still checks room measurements later, inside the tool.
 */

export const MAX_TURNS = 30;

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function hasControlCharacter(text) {
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code === 9 || code === 10 || code === 13) continue;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function checkText(text, label) {
  const parsed = parseUserMessage(text);
  if (!parsed.ok) {
    const tooLong = parsed.error.startsWith("Keep the message");
    if (label === "message") return parsed;
    return {
      ok: false,
      error: tooLong
        ? `Each turn must be under ${MAX_MESSAGE_CHARS} characters.`
        : "Each turn needs text.",
    };
  }
  if (hasControlCharacter(parsed.text)) {
    return { ok: false, error: "Use plain text. Control characters are not allowed." };
  }
  return { ok: true, text: parsed.text };
}

export function validateChatBody(body) {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Send a JSON object with a message." };
  }

  if ("messages" in body && body.messages != null && !Array.isArray(body.messages)) {
    return { ok: false, error: "messages must be a list of turns." };
  }

  if (Array.isArray(body.messages) && body.messages.length > MAX_TURNS) {
    return { ok: false, error: `Send at most ${MAX_TURNS} turns.` };
  }

  if ("message" in body && body.message != null && typeof body.message !== "string") {
    return { ok: false, error: "message must be text." };
  }

  if (typeof body.message === "string") {
    const checked = checkText(body.message, "message");
    if (!checked.ok) return checked;
  }

  if (Array.isArray(body.messages)) {
    for (const turn of body.messages) {
      if (!isPlainObject(turn)) {
        return { ok: false, error: "Each turn must be an object with a role and text." };
      }
      if (turn.role !== "user" && turn.role !== "assistant") continue;
      if (typeof turn.content !== "string") {
        return { ok: false, error: "Each turn needs text in content." };
      }
      const checked = checkText(turn.content, "turn");
      if (!checked.ok) return checked;
    }
  }

  return { ok: true };
}

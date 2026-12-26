import dotenv from "dotenv";
import { readTimeoutMs } from "./timeout.js";

dotenv.config();

/** Groq's OpenAI-compatible endpoint. The official `openai` client talks to this. */
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

/** Default chat model. Override with GROQ_MODEL in .env. */
export const DEFAULT_MODEL = "openai/gpt-oss-20b";

function readPort(value, fallback) {
  if (value == null || value === "") return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fallback;
  return port;
}

export const config = {
  port: readPort(process.env.PORT, 3000),
  get groqApiKey() {
    return process.env.GROQ_API_KEY?.trim() ?? "";
  },
  groqBaseURL: GROQ_BASE_URL,
  get model() {
    return process.env.GROQ_MODEL?.trim() || DEFAULT_MODEL;
  },
  get timeoutMs() {
    return readTimeoutMs(process.env.GROQ_TIMEOUT_MS);
  },
};

// Central router for AI calls. Locked to our own Google Gemini Flash key
// (GEMINI_API_KEY) so no AI traffic is ever billed against the workspace's
// Direct Gemini API. If GEMINI_API_KEY is missing we throw instead of
// silently falling back to any third-party gateway.

const GEMINI_CHAT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

// Latest Gemini Flash. Using the "-latest" alias keeps us on a currently
// available model as Google rotates versions.
export const GEMINI_FLASH_MODEL = "gemini-flash-latest";

function requireGeminiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error(
      "GEMINI_API_KEY is not configured. All AI features are routed through our own Gemini key; add it in project secrets.",
    );
  }
  return key;
}

/** Returns URL/headers/model to use for a chat.completions style request. */
export function chatEndpoint(_preferredModel?: string) {
  const key = requireGeminiKey();
  return {
    url: GEMINI_CHAT,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    model: GEMINI_FLASH_MODEL,
    provider: "gemini" as const,
  };
}

const GEMINI_GENERATE = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_FLASH_MODEL}:generateContent`;

/**
 * Gemini's own endpoint, for audio.
 *
 * The OpenAI-compatible endpoint above takes `input_audio` only as wav or mp3.
 * A phone's recording is AAC, and it answered every one of them with
 * `400 Invalid audio format "aac"` (2026-12-26), so no walkthrough or voice
 * note from the app was ever transcribed. The native endpoint takes AAC.
 */
export function audioEndpoint() {
  return {
    url: GEMINI_GENERATE,
    headers: {
      "x-goog-api-key": requireGeminiKey(),
      "Content-Type": "application/json",
    },
  };
}

export function isUsingCustomGemini() {
  return !!process.env.GEMINI_API_KEY;
}

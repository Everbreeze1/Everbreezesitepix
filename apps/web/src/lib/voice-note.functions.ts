import { AI_TIMEOUT_MS } from "@everlumen/api-client";
import { rpcOp } from "./everlumen-api";

/**
 * Spoken words to text: the same server operation the app's photo voice
 * notes and New project mic buttons use. The clip goes inline as base64 and
 * only the words come back; the server keeps no audio.
 */
export const transcribeVoiceNote = rpcOp<
  { audioBase64: string; mimeType?: string },
  { text: string }
>("transcribeVoiceNote", { idempotent: true, timeoutMs: AI_TIMEOUT_MS });

import { AI_TIMEOUT_MS } from "@everlumen/api-client";
import { rpcOp } from "./everlumen-api";
import type { TemplateEditPiece } from "./template-blocks";

/** "Change with AI" in the document template editor. Saves nothing by itself. */
export interface TemplateAiStatus {
  available: boolean;
  used: number;
  /** null when there is no limit. */
  limit: number | null;
}

export const getTemplateAiStatus = rpcOp<undefined, TemplateAiStatus>("getTemplateAiStatus");

export const editTemplateWithAi = rpcOp<
  {
    request: string;
    name?: string;
    trade?: string;
    blocks: string[];
    history?: Array<{ role: "user" | "assistant"; text: string }>;
  },
  { reply: string; pieces: TemplateEditPiece[] | null; used: number; limit: number | null }
>("editTemplateWithAi", { idempotent: true, timeoutMs: AI_TIMEOUT_MS });

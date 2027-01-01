import { AI_TIMEOUT_MS } from "@everlumen/api-client";
import { rpcOp } from "./everlumen-api";
import type { ChecklistAiItem, ChecklistEditPiece } from "./checklist-ai";
import type { TemplateEditPiece } from "./template-blocks";

/** "Change with AI" in the template editors. Saves nothing by itself. */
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

/** The same for a checklist template. Counts toward the same monthly limit. */
export const editChecklistWithAi = rpcOp<
  {
    request: string;
    name?: string;
    trade?: string;
    items: ChecklistAiItem[];
    history?: Array<{ role: "user" | "assistant"; text: string }>;
  },
  {
    reply: string;
    name: string | null;
    pieces: ChecklistEditPiece[] | null;
    used: number;
    limit: number | null;
  }
>("editChecklistWithAi", { idempotent: true, timeoutMs: AI_TIMEOUT_MS });

export interface DraftTask {
  title: string;
  description: string | null;
  priority: "low" | "normal" | "high" | "urgent";
  due_date: string | null;
}

/** A note sorted into draft tasks. Saves nothing. Same monthly limit. */
export const draftTasksFromNote = rpcOp<
  { note: string; today: string },
  { reply: string; tasks: DraftTask[]; used: number; limit: number | null }
>("draftTasksFromNote", { idempotent: true, timeoutMs: AI_TIMEOUT_MS });

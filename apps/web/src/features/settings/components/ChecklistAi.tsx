import { Camera, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { editChecklistWithAi } from "@/lib/template-ai.functions";
import {
  assembleChecklist,
  checklistSignature,
  itemsGone,
  lineState,
  linesToRows,
  startLines,
  type ChecklistAiItem,
  type ChecklistLine,
} from "@/lib/checklist-ai";
import { TYPE_META } from "@/lib/checklist-items";
import { cn } from "@/lib/utils";
import {
  TemplateAiPanel,
  useTemplateAiChat,
  type TemplateAi,
  type TemplateAiCopy,
} from "./TemplateAiPanel";

/**
 * AI for checklist templates, shared by both checklist editors: the Checklists
 * tab on the Templates page and /settings/checklists.
 *
 * Describe the job and it writes the list, or say what should be different
 * about one that exists. The result is shown with the new lines marked, and
 * reaches the editor only when Keep is pressed.
 */

export interface ChecklistProposal {
  /** The list it was worked out from, for telling new lines from old ones. */
  original: ChecklistAiItem[];
  lines: ChecklistLine[];
  name: string;
}

interface Copy<T> {
  name: string;
  items: T[];
}

export function useChecklistAi<T extends ChecklistAiItem>({
  name,
  items,
  trade,
  blank,
  apply,
  resetKey,
}: {
  name: string;
  items: T[];
  trade?: string | null;
  /** A row of the editor's own kind for an item that is new. */
  blank: (item: ChecklistAiItem) => T;
  /** Put this name and list in the editor. False when it could not be done. */
  apply: (name: string, items: T[]) => boolean | Promise<boolean>;
  /** Changes when a different checklist is open in the same editor. */
  resetKey?: string;
}): TemplateAi<ChecklistProposal> {
  // A row with nothing typed in it is not an item yet.
  const filled = items.filter((i) => i.label.trim());
  return useTemplateAiChat<ChecklistProposal, Copy<T>>({
    ask: async (request, history, proposal) => {
      const original = proposal?.original ?? filled;
      const current = proposal?.lines ?? startLines(original);
      const currentName = proposal?.name ?? name;
      const {
        pieces,
        name: newName,
        ...res
      } = await editChecklistWithAi({
        data: {
          request,
          name: currentName.trim().slice(0, 200) || undefined,
          trade: trade || undefined,
          items: current.map((l) => l.item),
          history,
        },
      });
      if (!pieces) return { ...res, change: null };
      const lines = assembleChecklist(pieces, current);
      return {
        ...res,
        change: {
          proposal: { original, lines, name: newName ?? currentName },
          gone: itemsGone(lines, original),
        },
      };
    },
    read: () => ({ name, items }),
    apply: async (p) => {
      const next = linesToRows(p.lines, filled, blank);
      return (await apply(p.name, next)) ? { name: p.name, items: next } : null;
    },
    restore: (before) => void apply(before.name, before.items),
    isCurrent: (after) =>
      checklistSignature(after.name, after.items) === checklistSignature(name, items),
    undone: "Undone. Your checklist is as it was.",
    resetKey,
  });
}

const NEW_EXAMPLES = [
  "Rooftop unit spring maintenance, 15 items, photos of the filters and coil",
  "Furnace tune-up with temperature readings",
  "Water heater install, final walk-through",
  "Job site safety check before work starts",
];

const CHANGE_EXAMPLES = [
  "Require a photo on every item",
  "Add refrigerant readings at the end",
  "Make it shorter",
  "Put the items in the order we would do them",
];

export function ChecklistAiPanel({
  ai,
  empty,
  kept,
  onClose,
}: {
  ai: TemplateAi<ChecklistProposal>;
  /** Nothing in the checklist yet, so this is writing rather than changing. */
  empty: boolean;
  kept: string;
  onClose: () => void;
}) {
  const copy: TemplateAiCopy = {
    title: empty ? "Write with AI" : "Change with AI",
    intro: empty
      ? "Describe the job and AI writes the checklist. You look it over before it is saved."
      : "Say what should be different. You look it over before it is saved.",
    examples: empty ? NEW_EXAMPLES : CHANGE_EXAMPLES,
    working: empty ? "Writing your checklist..." : "Changing your checklist...",
    review: "New and changed items are marked green. Nothing is saved yet.",
    kept,
    placeholder: empty ? "What is this checklist for?" : "Add a photo of the finished work",
  };
  return (
    <TemplateAiPanel
      ai={ai}
      copy={copy}
      onClose={() => {
        if (!aiMustWait(ai)) onClose();
      }}
      className="max-h-[75vh] w-full rounded-xl border lg:w-80 xl:w-96"
    />
  );
}

/**
 * True, with a word about why, when leaving or saving now would lose an
 * answer: AI is still writing, or its change has been neither kept nor undone.
 */
export function aiMustWait(ai: TemplateAi): boolean {
  if (!ai.proposal && !ai.busy) return false;
  toast.info(
    ai.proposal ? "Keep or undo the AI change first" : "AI is still working on your checklist",
    { id: "ai-pending" },
  );
  return true;
}

export function ChecklistAiButton({
  ai,
  empty,
  onClick,
}: {
  ai: TemplateAi;
  empty: boolean;
  onClick: () => void;
}) {
  if (!ai.status?.available) return null;
  return (
    <Button type="button" size="sm" variant="outline" onClick={onClick}>
      <Sparkles className="mr-1.5 h-4 w-4" />
      {empty ? "Write with AI" : "Change with AI"}
    </Button>
  );
}

/** The list as it would be, in place of the editable one until it is decided. */
export function ChecklistAiReview({ proposal }: { proposal: ChecklistProposal }) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-foreground">
        {proposal.name.trim() || "New checklist"}, {proposal.lines.length}{" "}
        {proposal.lines.length === 1 ? "item" : "items"}
      </p>
      <ol className="overflow-hidden rounded-xl border border-border bg-card">
        {proposal.lines.map((line, i) => {
          const { item } = line;
          const meta = TYPE_META[item.item_type];
          const Icon = meta.icon;
          const state = lineState(line, proposal.original);
          return (
            <li
              key={i}
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-l-4 border-b-border px-4 py-2.5 last:border-b-0",
                state === "same"
                  ? "border-l-transparent"
                  : "border-l-emerald-500 bg-emerald-500/10",
              )}
            >
              <span
                className={cn(
                  "inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-wide",
                  meta.tint,
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {meta.short}
              </span>
              <span className="min-w-[8rem] flex-1 text-[13px] text-foreground">{item.label}</span>
              {item.unit && <span className="text-xs text-muted-foreground">{item.unit}</span>}
              {item.photo_required && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 dark:text-orange-300">
                  <Camera className="h-3.5 w-3.5" /> Photo
                </span>
              )}
              {item.required && (
                <span className="text-xs font-semibold text-muted-foreground">Required</span>
              )}
              {state !== "same" && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {state === "new" ? "New" : "Changed"}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

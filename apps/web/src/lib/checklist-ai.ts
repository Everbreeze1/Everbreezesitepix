import type { ItemType } from "./checklist-items";

/**
 * The pure half of AI for checklist templates: putting the model's answer
 * together with the items the editor holds.
 *
 * Every line remembers which of the original items it is, so a kept item is
 * the same row it was, a reworded one updates its row, and what is new,
 * changed or gone can be read off rather than guessed.
 */

export interface ChecklistAiItem {
  label: string;
  item_type: ItemType;
  required: boolean;
  unit: string | null;
  photo_required: boolean;
}

export type ChecklistEditPiece = { keep: number } | { item: ChecklistAiItem; from?: number };

export interface ChecklistLine {
  item: ChecklistAiItem;
  /** Index into the original items, or null for one AI added. */
  origin: number | null;
}

/** Only the fields AI works with, whatever else the editor's row carries. */
export function toAiItem(row: ChecklistAiItem): ChecklistAiItem {
  return {
    label: row.label,
    item_type: row.item_type,
    required: row.required,
    unit: row.unit,
    photo_required: row.photo_required,
  };
}

export const startLines = (original: ChecklistAiItem[]): ChecklistLine[] =>
  original.map((row, origin) => ({ item: toAiItem(row), origin }));

/** `current` is the list that was sent: the original, or the last proposal. */
export function assembleChecklist(
  pieces: ChecklistEditPiece[],
  current: ChecklistLine[],
): ChecklistLine[] {
  return pieces.flatMap((piece) => {
    if ("keep" in piece) return current[piece.keep] ?? [];
    const origin = piece.from === undefined ? null : (current[piece.from]?.origin ?? null);
    return { item: piece.item, origin };
  });
}

/** One string per list, so two can be compared. */
export const checklistSignature = (name: string, items: ChecklistAiItem[]): string =>
  JSON.stringify([name, items.map((i) => Object.values(toAiItem(i)))]);

export function lineState(
  line: ChecklistLine,
  original: ChecklistAiItem[],
): "same" | "new" | "changed" {
  if (line.origin === null) return "new";
  const was = original[line.origin];
  return was && checklistSignature("", [was]) === checklistSignature("", [line.item])
    ? "same"
    : "changed";
}

/** The first line that is not as it was, which is where to look. */
export function firstChangedLine(lines: ChecklistLine[], original: ChecklistAiItem[]): number {
  const i = lines.findIndex((l, n) => l.origin !== n || lineState(l, original) !== "same");
  return i < 0 ? Math.max(0, lines.length - 1) : i;
}

export function itemsGone(lines: ChecklistLine[], original: ChecklistAiItem[]): string[] {
  const left = new Set(lines.map((l) => l.origin));
  return original.filter((_, i) => !left.has(i)).map((i) => i.label);
}

/** Turn the lines back into the editor's own rows, keeping what it had. */
export function linesToRows<T extends ChecklistAiItem>(
  lines: ChecklistLine[],
  original: T[],
  blank: (item: ChecklistAiItem) => T,
): T[] {
  return lines.map((line) => {
    const was = line.origin === null ? undefined : original[line.origin];
    return was ? { ...was, ...line.item } : blank(line.item);
  });
}

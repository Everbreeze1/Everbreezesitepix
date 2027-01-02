/**
 * Where "Add section" puts a new section.
 *
 * At the end, except that a closing "Conclusion" stays last: reports written
 * from a walkthrough end with one, and a section added after it read as if it
 * belonged to some other report.
 *
 * Returns the new section's position and, when a conclusion has to move down
 * to make room, that section and its new position. Write the move first: if the
 * insert then fails, all that is left is a gap in the numbering, which sorts
 * the same.
 *
 * Positions come from the highest in use, never the count, because deleting a
 * section leaves a gap and nothing renumbers.
 */
export interface SectionPlacement {
  position: number;
  moveDown: { id: string; position: number } | null;
}

const CONCLUSION = /^\s*(final\s+)?conclusions?\s*[.:]?\s*$/i;

export function placeNewSection(
  sections: ReadonlyArray<{ id: string; position: number; title: string | null }>,
): SectionPlacement {
  const after = (rows: ReadonlyArray<{ position: number }>) =>
    rows.reduce((max, s) => Math.max(max, s.position), -1) + 1;

  const last = sections[sections.length - 1];
  // The title is rich text on some reports, so compare the words alone.
  const title = (last?.title ?? "").replace(/<[^>]*>/g, "");
  if (!last || !CONCLUSION.test(title)) return { position: after(sections), moveDown: null };

  const position = after(sections.slice(0, -1));
  return { position, moveDown: { id: last.id, position: position + 1 } };
}

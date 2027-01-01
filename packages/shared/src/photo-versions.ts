/** What the photo list knows about one annotated copy. */
export type PhotoCopy = {
  id: string;
  /** The photo it was drawn on: always the first original, never another copy. */
  annotated_from: string | null;
  /** Something in the photo was covered with a filled shape. */
  covers_original: boolean | null;
};

/**
 * Photos a customer must not be shown, because a version of the same photo
 * covers something up.
 *
 * That is the original, and also any other copy of it that covers nothing: an
 * arrow drawn on the original still shows what the covered copy hides.
 */
export function uncoveredPhotoIds(copies: readonly PhotoCopy[]): Set<string> {
  const originals = new Set<string>();
  for (const c of copies)
    if (c.covers_original && c.annotated_from) originals.add(c.annotated_from);
  const hidden = new Set(originals);
  for (const c of copies) {
    if (!c.covers_original && c.annotated_from && originals.has(c.annotated_from)) hidden.add(c.id);
  }
  return hidden;
}

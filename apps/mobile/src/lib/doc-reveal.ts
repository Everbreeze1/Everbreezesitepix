/**
 * How far to scroll so the line being typed can be seen.
 *
 * Kept import-free so it is tested without a phone. A paragraph can be taller
 * than what is left of the screen above the keyboard, so it is the caret's line
 * that has to be in view and not the whole field. React Native reports the
 * caret as a position in the text, not a place on the screen, so the line is
 * worked out from how far through the text it is. Lines wrap evenly enough for
 * that to land within a line of the truth, which the margins allow for.
 */

/** One line of body text with its padding. */
export const CARET_LINE = 32;
/** Clear space kept between the caret's line and the edge it is near. */
export const REVEAL_MARGIN = 16;

export function revealShift({
  viewTop,
  viewHeight,
  fieldTop,
  fieldHeight,
  fraction,
}: {
  viewTop: number;
  viewHeight: number;
  fieldTop: number;
  fieldHeight: number;
  /** 0 with the caret at the start of the text, 1 at its end. */
  fraction: number;
}): number {
  if (!(viewHeight > 0) || !(fieldHeight > 0)) return 0;
  const through = Math.min(1, Math.max(0, fraction));
  const lineTop = fieldTop + Math.max(0, fieldHeight - CARET_LINE) * through;
  const lineBottom = lineTop + Math.min(CARET_LINE, fieldHeight);
  const below = lineBottom + REVEAL_MARGIN - (viewTop + viewHeight);
  if (below > 0) return Math.round(below);
  const above = lineTop - REVEAL_MARGIN - viewTop;
  if (above < 0) return Math.round(above);
  return 0;
}

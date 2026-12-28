/**
 * How typed text sits on a photo, for the web and phone annotators alike.
 *
 * Text used to take its size from the arrow thickness, so a thick arrow made
 * the next label a third of the photo tall and ran it off the edge. Now the
 * photo alone decides: a new label is always the same readable size, wraps when
 * it is long, and is nudged so all of it lands on the photo.
 *
 * Sizes and positions are in the photo's own pixels. `pos` is the top left of
 * the first line, and line breaks are stored in the text as "\n".
 */

type Point = { x: number; y: number };
type Size = { w: number; h: number };
export type MeasureLine = (line: string, size: number) => number;

/** Line height, as a multiple of the text size. */
export const PHOTO_TEXT_LINE = 1.2;
const MIN_SIZE = 12;

/** A new label: a 20th of the photo's short side, whichever way it is turned. */
export function photoTextSize(photo: Size): number {
  return Math.max(20, Math.round(Math.min(photo.w, photo.h) / 20));
}

function charEm(ch: string): number {
  if (ch === " ") return 0.26;
  if ("ijlI.,:;'|!()[]".includes(ch)) return 0.3;
  if ('tfr-"/'.includes(ch)) return 0.42;
  if ("mwMW%@".includes(ch)) return 0.92;
  if (ch >= "A" && ch <= "Z") return 0.7;
  if (ch >= "0" && ch <= "9") return 0.64;
  // Emoji and full-width scripts.
  if ((ch.codePointAt(0) ?? 0) > 0x2e7f) return 1.1;
  return 0.6;
}

/** Width of one line, for where the real font cannot be measured. Errs wide. */
export const estimateLineWidth: MeasureLine = (line, size) => {
  let em = 0;
  for (const ch of line) em += charEm(ch);
  return em * size;
};

export function photoTextLines(text: string): string[] {
  return text.split("\n");
}

/** The text as it was typed, without the line breaks wrapping added. */
export function unwrapPhotoText(text: string): string {
  return text.replace(/\s*\n\s*/g, " ");
}

export function photoTextWidth(
  text: string,
  size: number,
  measure: MeasureLine = estimateLineWidth,
): number {
  return Math.max(40, ...photoTextLines(text).map((l) => measure(l, size)));
}

export function photoTextHeight(text: string, size: number): number {
  return photoTextLines(text).length * size * PHOTO_TEXT_LINE;
}

function wrap(words: string[], size: number, maxW: number, measure: MeasureLine): string {
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, size) > maxW) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  lines.push(line);
  return lines.join("\n");
}

/**
 * Wrap `text` to the photo and move it so none of it hangs off the edge. The
 * size only drops when a single word, or the whole block, could not fit.
 */
export function fitPhotoText(
  input: { text: string; size: number; pos: Point },
  photo: Size,
  measure: MeasureLine = estimateLineWidth,
): { text: string; size: number; pos: Point } {
  const margin = Math.min(photo.w, photo.h) * 0.03;
  const maxW = photo.w - margin * 2;
  const maxH = photo.h - margin * 2;
  const words = unwrapPhotoText(input.text).trim().split(/\s+/);

  let size = input.size;
  let text = wrap(words, size, maxW, measure);
  while (
    size > MIN_SIZE &&
    (photoTextWidth(text, size, measure) > maxW || photoTextHeight(text, size) > maxH)
  ) {
    size = Math.max(MIN_SIZE, Math.floor(size * 0.95));
    text = wrap(words, size, maxW, measure);
  }

  const within = (v: number, length: number, total: number) =>
    Math.max(margin, Math.min(v, total - margin - length));
  return {
    text,
    size,
    pos: {
      x: within(input.pos.x, photoTextWidth(text, size, measure), photo.w),
      y: within(input.pos.y, photoTextHeight(text, size), photo.h),
    },
  };
}

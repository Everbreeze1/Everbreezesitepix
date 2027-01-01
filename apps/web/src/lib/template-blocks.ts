/**
 * The pure half of "Change with AI": taking a template apart into numbered
 * blocks for the request, and putting the answer back together.
 *
 * The document comes back as a list of "keep block 4" and "here is new HTML".
 * Kept blocks are put back from the copy held here, so a part nobody asked
 * about is the same text it was.
 */

export type TemplateEditPiece = { keep: number } | { html: string };

/** One top-level block of the document, and whether AI wrote it. */
export interface TemplateBlock {
  html: string;
  changed: boolean;
}

const TAG_RE = /<(\/?)([a-z][a-z0-9]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const VOID_TAGS = new Set(["br", "hr", "img", "col", "input", "wbr"]);

/**
 * Split editor HTML into its top-level elements.
 *
 * The input is always what the editor serialised or the API cleaned, so tags
 * are balanced and counting depth is enough.
 */
export function splitBlocks(html: string): string[] {
  const blocks: string[] = [];
  let depth = 0;
  let start = 0;
  const push = (end: number) => {
    const block = html.slice(start, end).trim();
    if (block) blocks.push(block);
    start = end;
  };
  for (const m of html.matchAll(TAG_RE)) {
    const end = m.index + m[0].length;
    const isVoid = VOID_TAGS.has(m[2].toLowerCase());
    if (!m[1] && depth === 0) push(m.index);
    if (isVoid) {
      if (depth === 0) push(end);
    } else if (m[1]) {
      depth = Math.max(0, depth - 1);
      if (depth === 0) push(end);
    } else {
      depth += 1;
    }
  }
  push(html.length);
  return blocks;
}

const IMG_SRC_RE = /(<img\b[^>]*?\bsrc=")([^"]*)(")/gi;

/**
 * Swap image addresses for short names before sending. An empty photo spot is
 * over a thousand characters of drawing, the model has no use for it, and a
 * long address is one it could get wrong copying back.
 */
export function nameImages(blocks: string[]): {
  blocks: string[];
  restore: (html: string) => string;
} {
  const sources: string[] = [];
  const named = blocks.map((html) =>
    html.replace(IMG_SRC_RE, (_m, before: string, src: string, after: string) => {
      let i = sources.indexOf(src);
      if (i < 0) i = sources.push(src) - 1;
      return `${before}photo-${i + 1}${after}`;
    }),
  );
  return {
    blocks: named,
    restore: (html) =>
      html.replace(IMG_SRC_RE, (whole, before: string, src: string, after: string) => {
        const n = /^photo-(\d+)$/.exec(src);
        const original = n ? sources[Number(n[1]) - 1] : undefined;
        return original === undefined ? whole : before + original + after;
      }),
  };
}

/** Fill in the empty photo spots the model may add, by name. */
export function placePhotoSlots(html: string, slots: Record<string, string>): string {
  return html.replace(IMG_SRC_RE, (whole, before: string, src: string, after: string) =>
    slots[src] ? before + slots[src] + after : whole,
  );
}

/** Put the changed document together from the answer and the blocks we sent. */
export function assembleBlocks(
  pieces: TemplateEditPiece[],
  current: TemplateBlock[],
  finish: (html: string) => string,
): TemplateBlock[] {
  return pieces.flatMap((piece) => {
    if ("keep" in piece) return current[piece.keep] ? [current[piece.keep]] : [];
    return splitBlocks(finish(piece.html)).map((html) => ({ html, changed: true }));
  });
}

/** Index of the first block that differs from the document as it was. */
export function firstDifference(before: string[], after: TemplateBlock[]): number {
  const i = after.findIndex((b, n) => b.html !== before[n]);
  return i < 0 ? Math.max(0, after.length - 1) : i;
}

export const joinBlocks = (blocks: TemplateBlock[]): string => blocks.map((b) => b.html).join("");

function headings(html: string): string[] {
  return [...html.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)]
    .map((m) =>
      m[1]
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .trim(),
    )
    .filter(Boolean);
}

function fields(html: string): string[] {
  return [
    ...new Set([...html.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi)].map((m) => m[1].toLowerCase())),
  ];
}

/**
 * What the original had that the new version does not: section headings and
 * self-filling fields. Not the title, which is in plain view at the top. Worked
 * out from the two documents rather than taken from the reply, so something
 * dropped by mistake is still pointed out.
 */
export function whatIsGone(
  before: string,
  after: string,
  labelFor: (token: string) => string,
): { sections: string[]; fields: string[] } {
  const sectionsLeft = new Set(headings(after).map((h) => h.toLowerCase()));
  const fieldsLeft = new Set(fields(after).map(labelFor));
  return {
    sections: [...new Set(headings(before))].filter((h) => !sectionsLeft.has(h.toLowerCase())),
    fields: [...new Set(fields(before).map(labelFor))].filter((f) => !fieldsLeft.has(f)),
  };
}

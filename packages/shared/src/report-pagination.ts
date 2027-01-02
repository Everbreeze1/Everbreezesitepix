// Where a report's pages begin - decided once, for every renderer.
//
// A report is drawn three times: the builder's Preview tab and the public share
// link both render `ReportDocument`, and the download renders pdf-lib in
// public-pdf.ts. Those had independently invented page rules, so the preview
// could show a different number of pages than the file a client received. The
// PDF's rule was worse than different: `!(i === 0 && py > PAGE_H * 0.55)` was a
// font-metrics cursor test that no DOM renderer can reproduce, which meant the
// page count moved when you added a sentence.
//
// `planSectionPages` is deliberately data-only - no font metrics, no measured
// heights - so the browser and pdf-lib can both execute it and get identical
// answers. Anything that genuinely needs measurement (a paragraph overflowing
// the bottom margin) stays inside the PDF renderer as *additional* pages; this
// module fixes the boundaries the author asked for.

import { parseRich, type RichBlock } from "./report-rich";

/**
 * US Letter geometry, owned in one place.
 *
 * public-pdf.ts used to redeclare these as local consts, which is how the PDF's
 * page size and the preview's aspect ratio could drift apart unnoticed.
 */
export const REPORT_PAGE = {
  width: 612,
  height: 792,
  margin: 54,
  contentWidth: 504,
  bodySize: 11,
  bodyLineGap: 4,
  titleSize: 26,
  titleLineGap: 6,
} as const;

/**
 * Split a block list at every explicit page break.
 *
 * Empty groups are dropped, so a leading break, a trailing break, or two in a
 * row never produce a blank page - an author pressing the button twice should
 * not be punished with an empty sheet in the client's PDF.
 */
export function splitOnPageBreak(blocks: RichBlock[]): RichBlock[][] {
  const groups: RichBlock[][] = [];
  let cur: RichBlock[] = [];
  for (const b of blocks) {
    if (b.type === "pageBreak") {
      if (cur.length) groups.push(cur);
      cur = [];
      continue;
    }
    cur.push(b);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

export interface SectionPagePlan<P> {
  blocks: RichBlock[];
  photos: P[];
}

/** Characters of 11pt body text that fit across the page, rounded down. */
const CHARS_PER_LINE = 85;

/**
 * Roughly how many lines a page's text takes, from its length alone.
 *
 * An estimate on purpose: measuring would need font metrics, and then the
 * browser and pdf-lib would stop agreeing about where pages begin. A heading
 * counts double because it is set larger.
 */
function estimatedLines(blocks: RichBlock[]): number {
  const lines = (runs: Array<{ text: string }>) => {
    const text = runs.map((r) => r.text).join("");
    return text
      .split("\n")
      .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0);
  };
  return blocks.reduce((n, b) => {
    if (b.type === "pageBreak") return n;
    if (b.type === "list") return n + b.items.reduce((m, item) => m + lines(item), 0);
    return n + lines(b.runs) * (b.type === "heading" ? 2 : 1);
  }, 0);
}

/**
 * The page boundaries for one section: its body split on explicit breaks, then
 * its photos batched `photosPerPage` at a time.
 *
 * The first batch joins the last page of text when that text is short. Giving
 * it a sheet of its own left a page holding a heading and one line, with the
 * photo it describes on the next. Long text still keeps its page, and the more
 * photos share a page the less text may sit above them, because their rows
 * shrink to make the room.
 */
export function planSectionPages<P>(input: {
  body: string | null | undefined;
  photos: P[];
  photosPerPage: 1 | 2 | 3 | 4;
}): SectionPagePlan<P>[] {
  const groups = splitOnPageBreak(parseRich(input.body));
  const pages: SectionPagePlan<P>[] = (groups.length ? groups : [[]]).map((blocks) => ({
    blocks,
    photos: [] as P[],
  }));

  const perPage = Math.min(4, Math.max(1, input.photosPerPage)) as 1 | 2 | 3 | 4;
  const batches: P[][] = [];
  for (let i = 0; i < input.photos.length; i += perPage) {
    batches.push(input.photos.slice(i, i + perPage));
  }

  const last = pages[pages.length - 1];
  const roomForLines = perPage <= 2 ? 8 : 4;
  if (batches.length && estimatedLines(last.blocks) <= roomForLines) {
    last.photos = batches.shift()!;
  }
  for (const b of batches) pages.push({ blocks: [], photos: b });

  return pages;
}

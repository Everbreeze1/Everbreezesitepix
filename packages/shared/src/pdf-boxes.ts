import { isFormFieldKind, type DocumentFieldKind } from "./document-fields";
import { signingFieldTags } from "./document-signing";
import { emptySlotFor } from "./signature";

/**
 * Boxes placed on top of somebody's own PDF: a signature, initials, a check
 * box, a date or text.
 *
 * The PDF itself is never changed. Its boxes are kept where a written document
 * keeps its words, in the same markup as a form field (document-fields.ts) with
 * `data-box` added: the page, then left, top, width and height as fractions of
 * that page as it is seen. So sending, signing, locking, copying and saving as
 * a template all work on a PDF the way they do on a document.
 */
export interface PdfBox {
  kind: DocumentFieldKind;
  /** Who fills it in: "Customer". */
  who: string;
  label: string;
  /** From 0. */
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A signature or initials always is. */
  required: boolean;
  /** Text, "X" for a ticked box, or a signature as a PNG data address. */
  value: string;
}

/** What is kept about the uploaded file, in `project_pages.pdf`. */
export interface PdfFile {
  path: string;
  /** Each page as it is seen, in points. */
  pages: { width: number; height: number }[];
}

export const MAX_PDF_PAGES = 50;
export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_BOXES = 300;

/** How big a new box is, in points, before it is dragged to fit. */
export const PDF_BOX_SIZE: Record<DocumentFieldKind, { w: number; h: number }> = {
  signature: { w: 180, h: 44 },
  initials: { w: 64, h: 32 },
  check: { w: 16, h: 16 },
  date: { w: 96, h: 22 },
  text: { w: 160, h: 22 },
};
/** Small enough for a tick box, big enough to grab. */
export const MIN_PDF_BOX = 10;

export const PDF_BOX_NAMES: Record<DocumentFieldKind, string> = {
  signature: "Signature",
  initials: "Initials",
  check: "Check box",
  date: "Date",
  text: "Text",
};

export const isDrawnBox = (kind: DocumentFieldKind) => kind === "signature" || kind === "initials";

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** A box kept whole and on its page, whatever it was dragged to. */
export function fitPdfBox<T extends Pick<PdfBox, "x" | "y" | "w" | "h">>(
  box: T,
  page: { width: number; height: number },
): T {
  const w = clamp(box.w, Math.min(1, MIN_PDF_BOX / page.width), 1);
  const h = clamp(box.h, Math.min(1, MIN_PDF_BOX / page.height), 1);
  return { ...box, w, h, x: clamp(box.x, 0, 1 - w), y: clamp(box.y, 0, 1 - h) };
}

/** A box moved, or pulled by its lower right corner, by fractions of its page. */
export function dragPdfBox<T extends Pick<PdfBox, "x" | "y" | "w" | "h">>(
  box: T,
  by: { dx: number; dy: number },
  resize: boolean,
  page: { width: number; height: number },
): T {
  const { x, y, w, h } = box;
  return fitPdfBox(
    resize
      ? { ...box, w: Math.min(w + by.dx, 1 - x), h: Math.min(h + by.dy, 1 - y) }
      : { ...box, x: x + by.dx, y: y + by.dy },
    page,
  );
}

/** Who a box can be for: the usual two, then anybody else named. */
export function pdfPeople(boxes: Pick<PdfBox, "who">[], added: string[] = []): string[] {
  const all = ["Customer", "Technician"];
  for (const name of [...boxes.map((b) => b.who), ...added]) {
    if (name && !all.some((p) => p.toLowerCase() === name.toLowerCase())) all.push(name);
  }
  return all;
}

/** One colour for each person, in the order they are listed. */
const PERSON_COLORS = ["#cb7229", "#1d66c7", "#15803d", "#7e22ce", "#be123c", "#0e7490"];
export function pdfPersonColor(people: string[], who: string): string {
  const at = people.findIndex((p) => p.toLowerCase() === who.toLowerCase());
  return PERSON_COLORS[Math.max(0, at) % PERSON_COLORS.length];
}

/** A new box with its middle at a point on the page. */
export function newPdfBox(
  kind: DocumentFieldKind,
  who: string,
  page: number,
  at: { x: number; y: number },
  size: { width: number; height: number },
): PdfBox {
  const w = PDF_BOX_SIZE[kind].w / size.width;
  const h = PDF_BOX_SIZE[kind].h / size.height;
  return fitPdfBox(
    {
      kind,
      who,
      label: PDF_BOX_NAMES[kind],
      page,
      x: at.x - w / 2,
      y: at.y - h / 2,
      w,
      h,
      required: isDrawnBox(kind),
      value: "",
    },
    size,
  );
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const round = (n: number) => String(Math.round(n * 1e5) / 1e5);

/** Top to bottom, so "Next" walks down the page. */
export function sortPdfBoxes(boxes: PdfBox[]): PdfBox[] {
  const row = (b: PdfBox) => Math.round((b.y + b.h) * 50);
  return [...boxes].sort((a, b) => a.page - b.page || row(a) - row(b) || a.x - b.x);
}

/** The boxes as they are kept. */
export function pdfBoxesHtml(boxes: PdfBox[]): string {
  return sortPdfBoxes(boxes)
    .map((b) => {
      const at = `data-box="${[b.page, ...[b.x, b.y, b.w, b.h].map(round)].join(" ")}"`;
      const who = esc(b.who.trim());
      if (isDrawnBox(b.kind)) {
        const alt = `${b.who.trim()} ${b.kind}`;
        return `<img src="${esc(b.value || emptySlotFor(alt))}" alt="${esc(alt)}" ${at}>`;
      }
      const must = b.required ? ` data-required="true"` : "";
      return (
        `<span data-fill-field="" data-label="${esc(b.label)}" data-kind="${b.kind}"` +
        ` data-for="${who}" ${at}${must}>${esc(b.value)}</span>`
      );
    })
    .join("");
}

/**
 * The boxes back out of what was kept, each with its number for signing. One
 * that is not on a page of this PDF is left out.
 */
export function readPdfBoxes(
  html: string,
  pages: { width: number; height: number }[],
): (PdfBox & { index: number })[] {
  const boxes: (PdfBox & { index: number })[] = [];
  for (const { field, attr, value } of signingFieldTags(html)) {
    const [page, x, y, w, h, ...extra] = attr("data-box").split(" ").map(Number);
    const size = pages[page];
    if (!size || extra.length || ![x, y, w, h].every(Number.isFinite)) continue;
    const { index, kind, who, required } = field;
    const label = isFormFieldKind(kind) ? field.label : PDF_BOX_NAMES[kind];
    boxes.push(fitPdfBox({ index, kind, who, label, page, x, y, w, h, required, value }, size));
  }
  return boxes;
}

/** The size text is drawn at, in points, so it reads the same on screen and in the PDF. */
export function pdfTextSize(width: number, height: number, text: string): number {
  const lines = (size: number) => Math.max(1, Math.floor(height / (size * 1.2)));
  for (let size = Math.min(11, height * 0.75); size > 5; size -= 0.5) {
    if (text.length * size * 0.52 <= width * lines(size)) return size;
  }
  return 5;
}

/**
 * The PDF's pages as pictures with its boxes on top, for anyone who is not
 * placing them: the person signing, and whoever opens a shared link.
 *
 * Built only from what was read out of the boxes, so nothing else somebody
 * wrote into the document can reach the page. `role` is whoever is signing now;
 * their empty boxes are numbered for the page to find. Without one, an empty
 * box is not drawn: the PDF already has its own line there.
 */
export function pdfSheetHtml(
  pages: { url: string; width: number; height: number }[],
  html: string,
  role?: string,
): string {
  const boxes = readPdfBoxes(html, pages);
  const same = (who: string) => who.toLowerCase() === role?.trim().toLowerCase();
  return pages
    .map((page, n) => {
      const drawn = boxes
        .filter((b) => b.page === n)
        .map((b) => {
          const pct = (v: number) => `${round(v * 100)}%`;
          const size = pdfTextSize(b.w * page.width, b.h * page.height, b.value || b.label);
          const style =
            `style="left:${pct(b.x)};top:${pct(b.y)};width:${pct(b.w)};height:${pct(b.h)};` +
            `font-size:${round((size / page.width) * 100)}cqw"`;
          const mine = role !== undefined && same(b.who) && !b.value;
          const number = mine ? ` data-field="${b.index}"` : "";
          const alt = isDrawnBox(b.kind) ? `${b.who} ${b.kind}` : `${b.who}: ${b.label}`;
          if (!b.value && !mine) {
            if (role === undefined) return "";
            return `<span class="pdf-box pdf-box-other" ${style}>${b.kind === "check" ? "" : esc(alt)}</span>`;
          }
          if (isDrawnBox(b.kind)) {
            return `<img class="pdf-box" ${style}${number} src="${esc(b.value || emptySlotFor(alt))}" alt="${esc(alt)}">`;
          }
          return `<span class="pdf-box" ${style}${number} data-kind="${b.kind}">${esc(b.value)}</span>`;
        })
        .join("");
      return (
        `<div class="pdf-page" style="aspect-ratio:${round(page.width)}/${round(page.height)}">` +
        `<img class="pdf-page-image" src="${esc(page.url)}" alt="Page ${n + 1} of ${pages.length}">` +
        `${drawn}</div>`
      );
    })
    .join("");
}

/** Invoices are kept with the job and shared, not signed (Aj, 2027-01-02). */
export function isInvoiceFolder(name: string | null | undefined): boolean {
  return /\binvoices?\b/i.test(name ?? "");
}

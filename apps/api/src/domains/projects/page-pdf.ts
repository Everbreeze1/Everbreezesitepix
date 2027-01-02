import { z } from "zod";
import { isFormFieldKind, signatureLines } from "@everlumen/shared";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { AuthedContext } from "../../lib/user-context";
import { getSupabaseAdmin } from "../../lib/supabase";
import { stampPdf } from "./pdf-file";
import { pagePdf } from "./pdf-pages";
import { resolvePageImages, resolveHeaderFooterTokens, resolvePageTokens } from "./pages";

// ============================================================
// Minimal HTML parser - scoped to the constrained, well-formed subset of
// tags our own Tiptap editor ever produces (p/h1-3/strong/em/u/span/ul/ol/li/
// img/table/a). Not a general HTML parser; malformed/foreign HTML is out of
// scope since this editor is the only producer of the input.
// ============================================================

interface ElementNode {
  type: "element";
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}
interface TextNode {
  type: "text";
  text: string;
}
type HtmlNode = ElementNode | TextNode;

const VOID_TAGS = new Set(["img", "br", "input", "hr"]);

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function parseAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z0-9:_-]+)(?:=("[^"]*"|'[^']*'))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    if (!m[1]) continue;
    out[m[1]] = m[2] ? decodeEntities(m[2].slice(1, -1)) : "";
  }
  return out;
}

function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode[] = [];
  const stack: ElementNode[] = [];
  const currentChildren = () => (stack.length ? stack[stack.length - 1].children : root);
  const tagRe =
    /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z0-9:_-]+(?:="[^"]*"|='[^']*')?)*)\s*(\/?)\s*>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html))) {
    if (m[5] !== undefined) {
      const text = decodeEntities(m[5]);
      if (text) currentChildren().push({ type: "text", text });
      continue;
    }
    if (m[2] === undefined) continue;
    const tag = m[2].toLowerCase();
    if (m[1] === "/") {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const node: ElementNode = { type: "element", tag, attrs: parseAttrs(m[3] || ""), children: [] };
    currentChildren().push(node);
    if (!VOID_TAGS.has(tag) && m[4] !== "/") stack.push(node);
  }
  return root;
}

// ============================================================
// PDF rendering
// ============================================================

type FontFamilyKey = "helvetica" | "times" | "courier";

interface Style {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: ReturnType<typeof rgb> | null;
  fontFamily: FontFamilyKey | null;
  fontSize: number | null;
}
interface Word {
  text: string;
  style: Style;
  /** A check box, drawn rather than written: no PDF font here has one. */
  box?: "on" | "off";
}

function wordWidth(w: Word, font: PDFFont, size: number): number {
  return w.box ? size : font.widthOfTextAtSize(sanitizeForWinAnsi(w.text), size);
}

/** Draw one word with its baseline at `y`. */
function drawWord(
  page: PDFPage,
  w: Word,
  at: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> },
) {
  if (!w.box) {
    page.drawText(sanitizeForWinAnsi(w.text), at);
    return;
  }
  const { x, size } = at;
  const y = at.y - size * 0.1;
  const side = size * 0.85;
  page.drawRectangle({ x, y, width: side, height: side, borderColor: MUTED, borderWidth: 0.9 });
  if (w.box === "off") return;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({
      start: { x: x + side * x1, y: y + side * y1 },
      end: { x: x + side * x2, y: y + side * y2 },
      thickness: 1.3,
      color: TEXT,
    });
  line(0.2, 0.5, 0.42, 0.22);
  line(0.42, 0.22, 0.82, 0.8);
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;
const TEXT = rgb(0.09, 0.11, 0.15);
const MUTED = rgb(0.45, 0.49, 0.54);
const BORDER = rgb(0.82, 0.85, 0.88);

function hexToRgb(hex: string): ReturnType<typeof rgb> | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk)
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function sanitizeForWinAnsi(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
}

/**
 * Embedded images, keyed by source URL, for the lifetime of one export.
 *
 * Panels are rendered twice - once against a scratch page purely to measure
 * how tall the shaded box needs to be, then again for real (see
 * `renderPanel`). Without this cache that would re-fetch and re-embed every
 * photo inside a panel, doubling both the network cost and the file size.
 * A WeakMap keyed on the document keeps entries from leaking across exports.
 */
const imageCache = new WeakMap<PDFDocument, Map<string, PDFImage | null>>();

async function tryEmbedImage(pdf: PDFDocument, url: string): Promise<PDFImage | null> {
  let perDoc = imageCache.get(pdf);
  if (!perDoc) {
    perDoc = new Map();
    imageCache.set(pdf, perDoc);
  }
  if (perDoc.has(url)) return perDoc.get(url) ?? null;
  const embedded = await embedImageUncached(pdf, url);
  perDoc.set(url, embedded);
  return embedded;
}

async function embedImageUncached(pdf: PDFDocument, url: string): Promise<PDFImage | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 8) return null;
    if (buf[0] === 0x89 && buf[1] === 0x50) return await pdf.embedPng(buf);
    try {
      return await pdf.embedJpg(buf);
    } catch {
      /* try png below */
    }
    try {
      return await pdf.embedPng(buf);
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

const HEADER_RESERVE = 26;
const FOOTER_RESERVE = 22;

type FontSet = { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };

class Layout {
  pdf: PDFDocument;
  fonts: FontSet;
  fontFamilies: Record<FontFamilyKey, FontSet>;
  page!: PDFPage;
  y = 0;
  headerWords: Word[];
  footerWords: Word[];
  /**
   * The running header for pages 2 onward when the document has no header of
   * its own: the document's title. A reader holding page 3 of a printout can
   * tell which document it belongs to without anyone having added a header.
   */
  continuationWords: Word[];
  /** Whether the current page carries a running header, so content starts below it. */
  pageHasHeader = false;

  constructor(
    pdf: PDFDocument,
    fontFamilies: Record<FontFamilyKey, FontSet>,
    headerWords: Word[] = [],
    footerWords: Word[] = [],
    continuationWords: Word[] = [],
  ) {
    this.pdf = pdf;
    this.fontFamilies = fontFamilies;
    this.fonts = fontFamilies.helvetica;
    this.headerWords = headerWords;
    this.footerWords = footerWords;
    this.continuationWords = continuationWords;
  }

  get bottomBoundary(): number {
    return MARGIN + (this.footerWords.length ? FOOTER_RESERVE : 0);
  }

  private drawRunningLine(words: Word[], y: number) {
    if (!words.length) return;
    let x = MARGIN;
    const size = 9;
    for (const w of words) {
      const font = this.fontFor(w.style);
      const txt = sanitizeForWinAnsi(w.text);
      this.page.drawText(txt, { x, y, size, font, color: w.style.color ?? MUTED });
      x += font.widthOfTextAtSize(txt, size) + this.fonts.regular.widthOfTextAtSize(" ", size);
    }
  }

  newPage() {
    this.page = this.pdf.addPage([PAGE_W, PAGE_H]);
    const header = this.headerWords.length
      ? this.headerWords
      : this.pdf.getPageCount() > 1
        ? this.continuationWords
        : [];
    this.pageHasHeader = header.length > 0;
    if (header.length) {
      this.drawRunningLine(header, PAGE_H - 34);
      this.page.drawLine({
        start: { x: MARGIN, y: PAGE_H - MARGIN + 2 },
        end: { x: PAGE_W - MARGIN, y: PAGE_H - MARGIN + 2 },
        thickness: 0.5,
        color: BORDER,
      });
    }
    if (this.footerWords.length) this.drawRunningLine(this.footerWords, MARGIN - 12);
    this.y = this.pageTop;
  }

  /**
   * A page break the author asked for, not yet acted on.
   *
   * Deferred rather than taken immediately, because "start a new page" is only
   * meaningful once there is something to put on it. A break that ends the
   * document would otherwise append a sheet with nothing on it, and a reader
   * opening the PDF would find a blank last page they cannot account for.
   *
   * Consumed by `ensureSpace`, which every drawing path already calls before it
   * puts anything on the page.
   */
  pendingBreak = false;

  /**
   * The y a fresh page starts at, below any running header.
   *
   * Named because two things need it: `newPage` sets the cursor to it, and a
   * deliberate page break compares against it to tell an already-blank page
   * from one with content on it.
   */
  get pageTop(): number {
    return PAGE_H - MARGIN - (this.pageHasHeader ? HEADER_RESERVE : 0);
  }

  /**
   * How much a fresh continuation page holds. What decides whether a table
   * can be kept together: one that fits here moves to a new page whole rather
   * than starting at the foot of this one.
   */
  get freshPageCapacity(): number {
    const header = this.headerWords.length || this.continuationWords.length;
    return PAGE_H - MARGIN - (header ? HEADER_RESERVE : 0) - this.bottomBoundary;
  }

  ensureSpace(h: number) {
    if (this.pendingBreak) {
      this.pendingBreak = false;
      /*
       * Only break away from a page that has something on it. Two breaks in a
       * row, or one where the page is already fresh, would otherwise each cost
       * an empty sheet.
       */
      if (this.y < this.pageTop) {
        this.newPage();
        return;
      }
    }
    if (this.y - h < this.bottomBoundary) this.newPage();
  }

  fontFor(style: Style): PDFFont {
    const family = this.fontFamilies[style.fontFamily ?? "helvetica"];
    if (style.bold && style.italic) return family.boldItalic;
    if (style.bold) return family.bold;
    if (style.italic) return family.italic;
    return family.regular;
  }

  sizeFor(word: Word, fallback: number): number {
    return word.style.fontSize ?? fallback;
  }

  /** Greedy word-wrap across mixed-style runs (font family/size/color/bold/italic/underline all vary per word), drawing as it goes. Returns nothing; mutates y. */
  drawParagraph(
    words: Word[],
    opts: { x: number; width: number; size: number; align?: "left" | "center" | "right" },
  ): void {
    if (!words.length) {
      this.y -= opts.size * 1.4;
      return;
    }
    const lineGap = 5;
    let line: Word[] = [];
    let lineWidth = 0;
    const spaceAt = (sz: number) => this.fonts.regular.widthOfTextAtSize(" ", sz);
    const widthOf = (w: Word) => wordWidth(w, this.fontFor(w.style), this.sizeFor(w, opts.size));

    const flush = () => {
      if (!line.length) return;
      const lineSize = Math.max(...line.map((w) => this.sizeFor(w, opts.size)));
      this.ensureSpace(lineSize + lineGap);
      let x = opts.x;
      if (opts.align === "center" || opts.align === "right") {
        const textWidth =
          line.reduce((sum, w) => sum + widthOf(w) + spaceAt(this.sizeFor(w, opts.size)), 0) -
          spaceAt(this.sizeFor(line[line.length - 1], opts.size));
        const slack = Math.max(0, opts.width - textWidth);
        x = opts.x + (opts.align === "center" ? slack / 2 : slack);
      }
      for (const w of line) {
        const size = this.sizeFor(w, opts.size);
        const font = this.fontFor(w.style);
        const color = w.style.color ?? TEXT;
        drawWord(this.page, w, { x, y: this.y - lineSize, size, font, color });
        const width = wordWidth(w, font, size);
        if (w.style.underline) {
          this.page.drawLine({
            start: { x, y: this.y - lineSize - 1.5 },
            end: { x: x + width, y: this.y - lineSize - 1.5 },
            thickness: 0.6,
            color,
          });
        }
        x += width + spaceAt(size);
      }
      this.y -= lineSize + lineGap;
      line = [];
      lineWidth = 0;
    };

    for (const w of words) {
      const size = this.sizeFor(w, opts.size);
      const font = this.fontFor(w.style);
      const width = wordWidth(w, font, size);
      const withSpace = lineWidth + (line.length ? spaceAt(size) : 0) + width;
      if (withSpace > opts.width && line.length) {
        flush();
        lineWidth = width;
        line = [w];
      } else {
        lineWidth = withSpace;
        line.push(w);
      }
    }
    flush();
  }
}

function collectInlineWords(node: HtmlNode, inherited: Style): Word[] {
  if (node.type === "text") {
    const parts = node.text.split(/(\s+)/).filter((s) => s.length > 0 && !/^\s+$/.test(s));
    return parts.map((text) => ({ text, style: inherited }));
  }
  const style: Style = { ...inherited };
  if (node.tag === "strong" || node.tag === "b") style.bold = true;
  if (node.tag === "em" || node.tag === "i") style.italic = true;
  if (node.tag === "u") style.underline = true;
  if (node.tag === "span" && node.attrs.style) {
    const colorMatch = /color:\s*(#[0-9a-fA-F]{6}|rgb\([^)]+\))/.exec(node.attrs.style);
    if (colorMatch) {
      if (colorMatch[1].startsWith("#")) style.color = hexToRgb(colorMatch[1]);
      else {
        const nums = colorMatch[1].match(/\d+/g)?.map(Number) ?? [];
        if (nums.length >= 3) style.color = rgb(nums[0] / 255, nums[1] / 255, nums[2] / 255);
      }
    }
    const familyMatch = /font-family:\s*([^;]+)/.exec(node.attrs.style);
    if (familyMatch) {
      const fam = familyMatch[1].toLowerCase();
      style.fontFamily = fam.includes("times")
        ? "times"
        : fam.includes("courier")
          ? "courier"
          : "helvetica";
    }
    const sizeMatch = /font-size:\s*(\d+(?:\.\d+)?)px/.exec(node.attrs.style);
    if (sizeMatch) style.fontSize = Math.round(parseFloat(sizeMatch[1]));
  }
  const out: Word[] = [];
  for (const child of node.children) out.push(...collectInlineWords(child, style));
  // A field marked for somebody: its box, or a line to write on while empty.
  const kind = node.attrs["data-fill-field"] === undefined ? undefined : node.attrs["data-kind"];
  if (kind === "check") return [{ text: "", style, box: out.length ? "on" : "off" }];
  if (isFormFieldKind(kind) && !out.length) return [{ text: "_".repeat(18), style }];
  return out;
}

/**
 * Every `<img>` in a subtree, in document order.
 *
 * A photo is not reliably a direct child of its block. The editor's image node
 * is inline and therefore carries marks, so any styling that covers a photo
 * ships it wrapped - `<p><span style="font-size:14px"><img></span></p>`,
 * `<p><strong><img></strong></p>` - and the photo picker inserts at the caret,
 * which lands inside a list item or a table cell whenever the section the user
 * built has one.
 *
 * The browser renders all of those, so the editor and the shared page showed
 * the photos while the exported PDF, which only looked one level down from the
 * paragraph, quietly left every one of them out. A document handed to a client
 * with its evidence missing is the worst possible way for that to surface, so
 * the renderer now finds images wherever they sit.
 */
function collectImages(node: HtmlNode): ElementNode[] {
  if (node.type !== "element") return [];
  if (node.tag === "img") return [node];
  const out: ElementNode[] = [];
  for (const child of node.children) out.push(...collectImages(child));
  return out;
}

/**
 * Embed each image, dropping the ones pdf-lib cannot read - which is how
 * unfilled template photo slots (inline SVG "click to add" art) are kept out of
 * a delivered document.
 */
async function embedImages(layout: Layout, imgs: ElementNode[]): Promise<PDFImage[]> {
  const embedded: PDFImage[] = [];
  for (const el of imgs) {
    if (!el.attrs.src) continue;
    const img = await tryEmbedImage(layout.pdf, el.attrs.src);
    if (img) embedded.push(img);
  }
  return embedded;
}

/** The box an image row is laid out in. Defaults to the full content column. */
interface ImageBox {
  x: number;
  width: number;
}

/** Editor pixels to PDF points: the page on screen is laid out at 96 to the inch. */
const PX_TO_PT = 0.75;
const SIGNATURE_GAP = 6;

interface PlacedImage {
  img: PDFImage;
  x: number;
  /** Down from the top of the group. */
  top: number;
  width: number;
  height: number;
  /** Width left over on its line, for centred and right-aligned text. */
  slack: number;
}

interface PlacedImages {
  images: PlacedImage[];
  height: number;
}

/** One side of a box as the document declares it: "100%", "280" or "280px". */
function declaredLength(value: string | undefined, whole: number): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)(%|px)?\s*$/.exec(value ?? "");
  if (!m || !Number(m[1])) return null;
  return m[2] === "%" ? (whole * Number(m[1])) / 100 : Number(m[1]) * PX_TO_PT;
}

/**
 * Signatures and initials at the size their box was given in the editor, each
 * drawn whole inside its box. Null when any of the images is something else or
 * has no size, and then they keep the layout photos get.
 */
async function placeSignatures(
  layout: Layout,
  els: ElementNode[],
  width: number,
): Promise<PlacedImages | null> {
  if (!els.length) return null;
  const boxes: { img: PDFImage; w: number; h: number }[] = [];
  for (const el of els) {
    const alt = (el.attrs.alt ?? "").trim();
    if (el.attrs["data-photo-id"] || !/\b(?:signature|initials)$/i.test(alt)) return null;
    const w = declaredLength(el.attrs.width, width);
    const h = declaredLength(el.attrs.height, 0);
    const [img] = await embedImages(layout, [el]);
    if (!w || !h || !img) return null;
    boxes.push({ img, w: Math.min(w, width), h: Math.min(h, 240) });
  }

  const images: PlacedImage[] = [];
  let line: PlacedImage[] = [];
  let x = 0;
  let top = 0;
  let lineH = 0;
  const endLine = () => {
    for (const p of line) p.slack = Math.max(0, width - (x - SIGNATURE_GAP));
    top += lineH;
    line = [];
    x = 0;
    lineH = 0;
  };
  for (const { img, w, h } of boxes) {
    if (line.length && x + w > width) {
      endLine();
      top += SIGNATURE_GAP;
    }
    const scale = Math.min(w / img.width, h / img.height);
    const drawn = { width: img.width * scale, height: img.height * scale };
    const placed = {
      img,
      x: x + (w - drawn.width) / 2,
      top: top + (h - drawn.height) / 2,
      ...drawn,
      slack: 0,
    };
    images.push(placed);
    line.push(placed);
    x += w + SIGNATURE_GAP;
    lineH = Math.max(lineH, h);
  }
  endLine();
  return { images, height: top };
}

/** `shift` is how much of the spare width goes on the left: 0, a half, or all. */
function drawPlaced(page: PDFPage, placed: PlacedImages, x: number, top: number, shift = 0) {
  for (const p of placed.images) {
    page.drawImage(p.img, {
      x: x + p.x + p.slack * shift,
      y: top - p.top - p.height,
      width: p.width,
      height: p.height,
    });
  }
}

/**
 * Images are inline nodes, so a paragraph may hold several of them - a photo
 * strip. Render them side by side across `box`, mirroring the editor.
 *
 * `box` is the indented column when the row belongs to a list item; everything
 * else gets the full content width.
 */
async function renderImageRow(
  layout: Layout,
  imgs: ElementNode[],
  align: "left" | "center" | "right" = "left",
  box: ImageBox = { x: MARGIN, width: CONTENT_W },
) {
  const signatures = await placeSignatures(layout, imgs, box.width);
  if (signatures) {
    layout.ensureSpace(signatures.height + 12);
    const shift = align === "center" ? 0.5 : align === "right" ? 1 : 0;
    drawPlaced(layout.page, signatures, box.x, layout.y, shift);
    layout.y -= signatures.height + 12;
    return;
  }

  const embedded = await embedImages(layout, imgs);
  if (!embedded.length) return;

  // Initials are small. At a photo's size they would fill the page.
  if (imgs.every((i) => /\binitials$/i.test(i.attrs.alt ?? ""))) {
    box = { x: box.x, width: Math.min(box.width, 130 * embedded.length) };
  }

  if (embedded.length === 1) {
    const img = embedded[0];
    const ratio = img.height / img.width;
    let w = box.width * 0.7;
    let h = w * ratio;
    if (h > 320) {
      h = 320;
      w = h / ratio;
    }
    layout.ensureSpace(h + 12);
    const slack = box.width - w;
    const x = box.x + (align === "center" ? slack / 2 : align === "right" ? slack : 0);
    layout.page.drawImage(img, { x, y: layout.y - h, width: w, height: h });
    layout.y -= h + 12;
    return;
  }

  const gap = 8;
  const cellW = (box.width - gap * (embedded.length - 1)) / embedded.length;
  const rowH = Math.min(Math.max(...embedded.map((i) => cellW * (i.height / i.width))), 260);
  layout.ensureSpace(rowH + 12);
  const top = layout.y;
  let x = box.x;
  for (const img of embedded) {
    const ratio = img.height / img.width;
    let w = cellW;
    let h = w * ratio;
    if (h > rowH) {
      h = rowH;
      w = h / ratio;
    }
    layout.page.drawImage(img, {
      x: x + (cellW - w) / 2,
      y: top - rowH + (rowH - h) / 2,
      width: w,
      height: h,
    });
    x += cellW + gap;
  }
  layout.y = top - rowH - 12;
}

/**
 * Photos inside a table cell.
 *
 * Capped shorter than a full-width row: a cell is a column of a sign-off or
 * action-items grid, so a phone photo at its natural height would make one row
 * taller than the rest of the table put together. Measured and drawn as two
 * steps because the row's height - and therefore its borders - has to be known
 * before anything inside it is drawn.
 */
const CELL_PAD = 6;
const CELL_IMG_MAX_H = 130;

function cellImageRowHeight(imgs: PDFImage[], width: number): number {
  if (!imgs.length) return 0;
  const gap = 6;
  const cellW = (width - gap * (imgs.length - 1)) / imgs.length;
  return Math.min(Math.max(...imgs.map((i) => cellW * (i.height / i.width))), CELL_IMG_MAX_H);
}

function drawCellImageRow(
  page: PDFPage,
  imgs: PDFImage[],
  x: number,
  top: number,
  width: number,
): void {
  if (!imgs.length) return;
  const gap = 6;
  const cellW = (width - gap * (imgs.length - 1)) / imgs.length;
  const rowH = cellImageRowHeight(imgs, width);
  let cx = x;
  for (const img of imgs) {
    const ratio = img.height / img.width;
    let w = cellW;
    let h = w * ratio;
    if (h > rowH) {
      h = rowH;
      w = h / ratio;
    }
    page.drawImage(img, {
      x: cx + (cellW - w) / 2,
      y: top - rowH + (rowH - h) / 2,
      width: w,
      height: h,
    });
    cx += cellW + gap;
  }
}

const GRID_GAP = 10;
const GRID_CELL_PAD = 6;
/** Cap so a portrait photo in a cell does not tower over the row. */
const GRID_IMG_MAX_H = 200;

/**
 * A grid of captioned photo cards - the evidence body of a generated report.
 *
 * Each cell is one photo with its caption directly beneath it, laid out in
 * `cols` columns. This is the fix for the client's complaint: the old path drew
 * a row of images and then all of that row's captions bunched together, so no
 * caption sat with its photo. Here the caption is measured and drawn under its
 * own image, and all the captions in a row start at the same y so they line up.
 *
 * Reuses the same measure-then-draw shape as `renderTable`, minus the borders:
 * a photo cell is taller than its caption, so the row height has to be known
 * before the first glyph is drawn or the next row would overlap it.
 */
async function renderPhotoGrid(layout: Layout, node: ElementNode, cols: number) {
  const cells = node.children.filter(
    (c): c is ElementNode =>
      c.type === "element" && (c as ElementNode).attrs["data-panel"] === "photocell",
  );
  if (!cells.length) return;

  const emptyStyle: Style = {
    bold: false,
    italic: false,
    underline: false,
    color: null,
    fontFamily: null,
    fontSize: null,
  };
  const capSize = 8.5;
  const lineH = capSize + 3;
  const cellW = (CONTENT_W - GRID_GAP * (cols - 1)) / cols;
  const innerW = cellW - GRID_CELL_PAD * 2;

  const wrap = (words: Word[]): Word[][] => {
    const lines: Word[][] = [];
    let line: Word[] = [];
    let lineW = 0;
    for (const w of words) {
      const ww = layout.fontFor(w.style).widthOfTextAtSize(sanitizeForWinAnsi(w.text), capSize);
      if (lineW + ww > innerW && line.length) {
        lines.push(line);
        line = [w];
        lineW = ww;
      } else {
        line.push(w);
        lineW += ww + 2;
      }
    }
    if (line.length) lines.push(line);
    return lines;
  };

  for (let start = 0; start < cells.length; start += cols) {
    const rowCells = cells.slice(start, start + cols);

    const perCell = await Promise.all(
      rowCells.map(async (cell) => {
        const imgs = await embedImages(layout, collectImages(cell));
        const img = imgs[0] ?? null;
        const imgH = img ? Math.min(innerW * (img.height / img.width), GRID_IMG_MAX_H) : 0;
        return { img, imgH, lines: wrap(collectInlineWords(cell, emptyStyle)) };
      }),
    );

    const maxImgH = Math.max(0, ...perCell.map((c) => c.imgH));
    const maxCapH = Math.max(0, ...perCell.map((c) => c.lines.length * lineH));
    const rowH = maxImgH + 6 + maxCapH + GRID_CELL_PAD;

    layout.ensureSpace(rowH);
    const rowTop = layout.y;

    rowCells.forEach((_, i) => {
      const cx = MARGIN + i * (cellW + GRID_GAP);
      const c = perCell[i];
      if (c.img) {
        const ratio = c.img.height / c.img.width;
        let w = innerW;
        let h = w * ratio;
        if (h > GRID_IMG_MAX_H) {
          h = GRID_IMG_MAX_H;
          w = h / ratio;
        }
        layout.page.drawImage(c.img, {
          x: cx + GRID_CELL_PAD + (innerW - w) / 2,
          y: rowTop - h,
          width: w,
          height: h,
        });
      }
      // Captions start below the row's tallest image, so they align across it.
      let cy = rowTop - maxImgH - 6;
      for (const ln of c.lines) {
        let lx = cx + GRID_CELL_PAD;
        for (const w of ln) {
          const font = layout.fontFor(w.style);
          const txt = sanitizeForWinAnsi(w.text);
          layout.page.drawText(txt, {
            x: lx,
            y: cy - capSize,
            size: capSize,
            font,
            color: w.style.color ?? MUTED,
          });
          lx += font.widthOfTextAtSize(txt, capSize) + 2;
        }
        cy -= lineH;
      }
    });

    layout.y = rowTop - rowH;
  }
  layout.y -= 10;
}

interface MeasuredRow {
  cells: ElementNode[];
  cellLines: Word[][][];
  cellImages: PDFImage[][];
  /** Set for a cell holding only signatures, which keep the size they were given. */
  cellSignatures: (PlacedImages | null)[];
  height: number;
  /** Every cell is a `th`: the table's header row, repeated on each page it spans. */
  header: boolean;
}

interface MeasuredTable {
  rows: MeasuredRow[];
  colCount: number;
  colWidth: number;
  height: number;
}

const TABLE_FONT_SIZE = 10;
/** The gap left under a table. */
const TABLE_AFTER = 10;

/**
 * Lay a table out without drawing it: every row's wrapped lines, photos and
 * height. Separate from drawing so the table's full height is known before
 * its first row goes on the page, which is what keeping it together needs.
 */
async function measureTable(layout: Layout, table: ElementNode): Promise<MeasuredTable | null> {
  const trs: ElementNode[] = [];
  const walk = (n: HtmlNode) => {
    if (n.type !== "element") return;
    if (n.tag === "tr") trs.push(n);
    else n.children.forEach(walk);
  };
  table.children.forEach(walk);
  if (!trs.length) return null;

  const cellsPerRow = trs.map((r) =>
    r.children.filter((c) => c.type === "element" && (c as ElementNode).tag !== "text"),
  );
  const colCount = Math.max(...cellsPerRow.map((c) => c.length), 1);
  const colWidth = CONTENT_W / colCount;

  const size = TABLE_FONT_SIZE;
  const innerW = colWidth - CELL_PAD * 2;
  const emptyStyle: Style = {
    bold: false,
    italic: false,
    underline: false,
    color: null,
    fontFamily: null,
    fontSize: null,
  };

  const rows: MeasuredRow[] = [];
  for (const row of trs) {
    const cells = row.children.filter((c) => c.type === "element") as ElementNode[];

    const cellLines = cells.map((cell) => {
      const lines: Word[][] = [];
      let line: Word[] = [];
      let lineW = 0;
      for (const w of collectInlineWords(cell, emptyStyle)) {
        const width = wordWidth(w, layout.fontFor(w.style), size);
        if (lineW + width > innerW && line.length) {
          lines.push(line);
          line = [w];
          lineW = width;
        } else {
          line.push(w);
          lineW += width + 3;
        }
      }
      if (line.length) lines.push(line);
      return lines;
    });
    const cellImages: PDFImage[][] = [];
    const cellSignatures: (PlacedImages | null)[] = [];
    for (const cell of cells) {
      const imgs = collectImages(cell);
      cellImages.push(await embedImages(layout, imgs));
      cellSignatures.push(await placeSignatures(layout, imgs, innerW));
    }

    const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
    const cellHeights = cells.map((_, i) => {
      const signed = cellSignatures[i];
      const photosH = cellImages[i].length ? cellImageRowHeight(cellImages[i], innerW) + 6 : 0;
      const imgH = signed ? signed.height + 6 : photosH;
      return cellLines[i].length * 14 + imgH;
    });
    const height = Math.max(maxLines * 14, ...cellHeights) + 8;
    const header = cells.length > 0 && cells.every((c) => c.tag === "th");
    rows.push({ cells, cellLines, cellImages, cellSignatures, height, header });
  }
  const height = rows.reduce((sum, r) => sum + r.height, 0);
  return { rows, colCount, colWidth, height };
}

function drawTableRow(layout: Layout, m: MeasuredTable, row: MeasuredRow) {
  const size = TABLE_FONT_SIZE;
  const innerW = m.colWidth - CELL_PAD * 2;
  const rowTop = layout.y;
  const { cells, cellLines, cellImages, cellSignatures, height: rowHeight } = row;

  for (let i = 0; i < cells.length; i++) {
    const x = MARGIN + i * m.colWidth;
    let cy = rowTop - 4;
    for (const ln of cellLines[i]) {
      let lx = x + CELL_PAD;
      for (const w of ln) {
        const font = layout.fontFor(w.style);
        drawWord(layout.page, w, { x: lx, y: cy - size, size, font, color: TEXT });
        lx += wordWidth(w, font, size) + 3;
      }
      cy -= size + 4;
    }
    const signed = cellSignatures[i];
    if (signed) drawPlaced(layout.page, signed, x + CELL_PAD, cy - 2);
    else drawCellImageRow(layout.page, cellImages[i], x + CELL_PAD, cy - 2, innerW);
  }
  for (let i = 0; i <= cells.length; i++) {
    layout.page.drawLine({
      start: { x: MARGIN + i * m.colWidth, y: rowTop },
      end: { x: MARGIN + i * m.colWidth, y: rowTop - rowHeight },
      thickness: 0.5,
      color: BORDER,
    });
  }
  layout.page.drawLine({
    start: { x: MARGIN, y: rowTop },
    end: { x: MARGIN + m.colCount * m.colWidth, y: rowTop },
    thickness: 0.5,
    color: BORDER,
  });
  layout.page.drawLine({
    start: { x: MARGIN, y: rowTop - rowHeight },
    end: { x: MARGIN + m.colCount * m.colWidth, y: rowTop - rowHeight },
    thickness: 0.5,
    color: BORDER,
  });
  layout.y = rowTop - rowHeight;
}

/**
 * The space a table asks for before it starts: all of it when it fits on one
 * page, so a form never starts at the foot of one page and finishes on the
 * next; otherwise its header row and first row, so it never starts with only
 * its header showing.
 */
function tableLeadHeight(layout: Layout, m: MeasuredTable): number {
  if (m.height <= layout.freshPageCapacity) return m.height;
  const [first, second] = m.rows;
  return first.height + (first.header && second ? second.height : 0);
}

async function renderTable(layout: Layout, table: ElementNode, measured?: MeasuredTable | null) {
  const m = measured === undefined ? await measureTable(layout, table) : measured;
  if (!m) return;

  layout.ensureSpace(tableLeadHeight(layout, m));
  const headerRow = m.rows[0].header ? m.rows[0] : null;
  m.rows.forEach((row, i) => {
    const page = layout.page;
    layout.ensureSpace(row.height);
    // A table too long for one page carries on with its header row repeated,
    // so the columns on page two still say what they are.
    if (layout.page !== page && headerRow && i > 0) drawTableRow(layout, m, headerRow);
    drawTableRow(layout, m, row);
  });
  layout.y -= TABLE_AFTER;
}

function readAlign(node: ElementNode): "left" | "center" | "right" {
  const m = /text-align:\s*(left|center|right)/.exec(node.attrs.style ?? "");
  return (m?.[1] as "left" | "center" | "right" | undefined) ?? "left";
}

/** Panel chrome - matches `.tiptap [data-panel]` in apps/web/src/styles.css. */
const PANEL_FILL = rgb(0.965, 0.972, 0.98);
const PANEL_PAD_X = 14;
const PANEL_PAD_Y = 12;
const PANEL_GAP = 10;

/**
 * A shaded card (the InfoPanel node - see apps/web/src/lib/tiptap-info-panel.ts).
 *
 * pdf-lib has no z-ordering: whatever is drawn last sits on top, so the
 * background rectangle has to be drawn *before* its contents, which means
 * knowing the height up front. We get that by rendering the children once
 * against a throwaway page to measure the vertical space they consume, then
 * discarding it and rendering for real over the box. Images embedded during
 * the measure pass are cached (see `tryEmbedImage`), so the second pass costs
 * no extra network or file size.
 *
 * If the content is taller than the remaining space on the page, the box is
 * skipped and the children render unboxed - a card split across a page break
 * would otherwise draw a rectangle that runs off the bottom.
 */
async function renderPanel(layout: Layout, node: ElementNode) {
  const realPage = layout.page;
  const realY = layout.y;
  const pagesBefore = layout.pdf.getPageCount();
  const startY = PAGE_H - MARGIN;

  // --- measure pass -------------------------------------------------------
  // Children draw onto throwaway pages. `renderNode` may call newPage() when
  // content is tall, so remove every page this pass created, not just one.
  layout.page = layout.pdf.addPage([PAGE_W, PAGE_H]);
  layout.y = startY;
  let measured = 0;
  try {
    for (const child of node.children) await renderNode(layout, child);
    const pagesAdded = layout.pdf.getPageCount() - pagesBefore;
    // A panel that spilled onto another scratch page is taller than one page;
    // treat it as unboxable rather than computing a wrong height.
    measured = pagesAdded > 1 ? Number.POSITIVE_INFINITY : startY - layout.y;
  } finally {
    for (let i = layout.pdf.getPageCount() - 1; i >= pagesBefore; i--) layout.pdf.removePage(i);
    layout.page = realPage;
    layout.y = realY;
  }

  // --- real pass ----------------------------------------------------------
  // Children always draw at the normal margin; the box is drawn slightly
  // *outset* around them instead of insetting the content, which avoids
  // threading an x-offset through every drawText/drawImage call in the
  // renderer just for this one node type.
  const boxHeight = measured + PANEL_PAD_Y * 2;
  const fits = Number.isFinite(measured) && layout.y - boxHeight >= layout.bottomBoundary;
  if (fits) {
    layout.page.drawRectangle({
      x: MARGIN - PANEL_PAD_X,
      y: layout.y - boxHeight,
      width: CONTENT_W + PANEL_PAD_X * 2,
      height: boxHeight,
      color: PANEL_FILL,
      borderColor: BORDER,
      borderWidth: 0.75,
    });
    layout.y -= PANEL_PAD_Y;
  }

  for (const child of node.children) await renderNode(layout, child);

  if (fits) layout.y -= PANEL_PAD_Y;
  layout.y -= PANEL_GAP;
}

/** What a heading reserves under itself, about three lines of body text. */
const HEADING_KEEP_WITH_NEXT = 40;

function headingHeight(node: ElementNode): number {
  const size = node.tag === "h1" ? 20 : node.tag === "h2" ? 16 : 13;
  return size + 14 + 10;
}

/**
 * Top-level blocks, in order, with one look-ahead rule: a heading directly
 * followed by a table moves to the next page together with it whenever the
 * table moves, so a form's title is never left behind on the page before.
 */
async function renderBlocks(layout: Layout, nodes: HtmlNode[]) {
  const elements = nodes.filter((n): n is ElementNode => n.type === "element");
  for (let i = 0; i < elements.length; i++) {
    const node = elements[i];
    const next = elements[i + 1];
    if (/^h[1-3]$/.test(node.tag) && next?.tag === "table") {
      const m = await measureTable(layout, next);
      if (m) {
        const lead = tableLeadHeight(layout, m);
        const need = headingHeight(node) + lead;
        layout.ensureSpace(need <= layout.freshPageCapacity ? need : headingHeight(node));
      }
      await renderNode(layout, node);
      await renderTable(layout, next, m);
      i += 1;
      continue;
    }
    await renderNode(layout, node);
  }
}

async function renderNode(
  layout: Layout,
  node: HtmlNode,
  listDepth = 0,
  ordered = false,
  index = 1,
) {
  if (node.type === "text") return;
  const empty: Style = {
    bold: false,
    italic: false,
    underline: false,
    color: null,
    fontFamily: null,
    fontSize: null,
  };

  switch (node.tag) {
    case "h1":
    case "h2":
    case "h3": {
      const size = node.tag === "h1" ? 20 : node.tag === "h2" ? 16 : 13;
      // Room for the heading and a few lines under it, so a heading is never
      // the last thing on a page with its section starting on the next. A
      // heading followed by a table has already asked for the table's room too
      // (`renderBlocks`).
      layout.ensureSpace(size + 14 + HEADING_KEEP_WITH_NEXT);
      layout.y -= 6;
      layout.drawParagraph(collectInlineWords(node, { ...empty, bold: true }), {
        x: MARGIN,
        width: CONTENT_W,
        size,
        align: readAlign(node),
      });
      layout.y -= 4;
      // A heading can hold a photo: the caret sits inside one after the user
      // types a section title, and the picker inserts wherever the caret is.
      const headingImgs = collectImages(node);
      if (headingImgs.length) await renderImageRow(layout, headingImgs, readAlign(node));
      return;
    }
    case "p": {
      // An empty paragraph carrying `style="height: Npx"` (Spacer extension,
      // see apps/web/src/lib/tiptap-spacer.ts) is deliberate blank space -
      // e.g. a title-page cover sized to occupy roughly a full page. Convert
      // CSS px (96/in) to PDF points (72/in) and advance the cursor by that
      // much instead of drawing a normal blank line.
      if (!node.children.length) {
        const heightMatch = /height:\s*(\d+(?:\.\d+)?)px/.exec(node.attrs.style ?? "");
        if (heightMatch) {
          const heightPt = parseFloat(heightMatch[1]) * 0.75;
          layout.ensureSpace(heightPt);
          layout.y -= heightPt;
          return;
        }
      }
      // Descendants, not just direct children: the editor's image node is
      // inline and carries marks, so a styled photo arrives inside a <span> or
      // a <strong>. `collectInlineWords` yields nothing for an <img>, so the
      // same walk can produce the text without double-counting them.
      const imgs = collectImages(node);
      const words = collectInlineWords(node, empty);
      // An image-only paragraph must not also emit a blank line, but a truly
      // empty <p></p> still needs to render as vertical space.
      if (words.length || !imgs.length) {
        layout.drawParagraph(words, {
          x: MARGIN,
          width: CONTENT_W,
          size: 11,
          align: readAlign(node),
        });
      }
      if (imgs.length) await renderImageRow(layout, imgs, readAlign(node));
      return;
    }
    case "ul":
    case "ol": {
      const isTaskList = node.attrs["data-type"] === "taskList";
      let i = 1;
      for (const child of node.children) {
        if (child.type !== "element" || child.tag !== "li") continue;
        await renderListItem(layout, child, node.tag === "ol", i, isTaskList);
        i++;
      }
      layout.y -= 4;
      return;
    }
    case "img": {
      await renderImageRow(layout, [node]);
      return;
    }
    case "div": {
      /*
       * A deliberate page break, from the editor's Insert > Page break.
       *
       * Not `<hr>`: that is the decorative rule this renderer already draws as
       * a line, and the generated cover pages use two of them. A break needs a
       * mark of its own - see apps/web/src/lib/tiptap-page-break.ts.
       *
       * Skipped when the page is already blank, so a break at the very top of a
       * document, or two in a row, does not emit an empty sheet.
       */
      if (node.attrs["data-page-break"] !== undefined) {
        // Recorded, not taken: see Layout.pendingBreak. Acting here would
        // append a blank sheet whenever the break is the last thing in the
        // document, which is where an author naturally leaves one after
        // splitting a section off.
        layout.pendingBreak = true;
        return;
      }
      // The captioned photo grid a report's evidence is built from. The
      // column count rides in the variant name (photogrid2/3/4).
      const panel = node.attrs["data-panel"];
      if (typeof panel === "string" && panel.startsWith("photogrid")) {
        const declared = parseInt(panel.slice("photogrid".length), 10) || 2;
        await renderPhotoGrid(layout, node, Math.min(4, Math.max(2, declared)));
        return;
      }
      // The InfoPanel node - a shaded card. Any other div is a plain wrapper
      // and falls through to the default child walk.
      if (node.attrs["data-panel"]) {
        await renderPanel(layout, node);
        return;
      }
      for (const child of node.children) await renderNode(layout, child, listDepth, ordered, index);
      return;
    }
    case "hr": {
      layout.ensureSpace(20);
      layout.y -= 10;
      layout.page.drawLine({
        start: { x: MARGIN, y: layout.y },
        end: { x: MARGIN + CONTENT_W, y: layout.y },
        thickness: 0.75,
        color: BORDER,
      });
      layout.y -= 10;
      return;
    }
    case "table": {
      await renderTable(layout, node);
      return;
    }
    default: {
      for (const child of node.children) await renderNode(layout, child, listDepth, ordered, index);
    }
  }
}

async function renderListItem(
  layout: Layout,
  li: ElementNode,
  ordered: boolean,
  index: number,
  isTaskList: boolean,
) {
  const indent = MARGIN + 18;
  let checked: boolean | null = null;
  if (isTaskList) checked = li.attrs["data-checked"] === "true";

  const empty: Style = {
    bold: false,
    italic: false,
    underline: false,
    color: null,
    fontFamily: null,
    fontSize: null,
  };
  const words = collectInlineWords(li, empty);

  layout.ensureSpace(16);
  const markerY = layout.y;
  if (isTaskList) {
    const size = 9;
    layout.page.drawRectangle({
      x: MARGIN,
      y: markerY - size - 2,
      width: size,
      height: size,
      borderColor: checked ? rgb(0.11, 0.4, 0.78) : MUTED,
      borderWidth: 1,
      color: checked ? rgb(0.11, 0.4, 0.78) : undefined,
    });
  } else {
    const marker = ordered ? `${index}.` : "•";
    layout.page.drawText(marker, {
      x: MARGIN,
      y: markerY - 11,
      size: 11,
      font: layout.fonts.regular,
      color: TEXT,
    });
  }

  const savedX = indent;
  const itemWidth = CONTENT_W - (savedX - MARGIN);
  const before = layout.y;
  const imgs = collectImages(li);
  // An item that is only a photo must not also draw a blank line of text, the
  // same rule an image-only paragraph follows.
  if (words.length || !imgs.length) {
    layout.drawParagraph(words, { x: savedX, width: itemWidth, size: 11 });
    if (layout.y === before) layout.y -= 14;
  }
  /*
   * Photos in a list item.
   *
   * A "Photo notes" section is a heading plus a bullet list, and a photo
   * dropped against one of those bullets is the whole point of the section. The
   * row is laid out in the item's indented column so it lines up under the
   * text rather than under the marker.
   */
  if (imgs.length) await renderImageRow(layout, imgs, "left", { x: savedX, width: itemWidth });
}

/** The document title as a running-header line, for pages after the first. */
function titleWords(title: string): Word[] {
  const style: Style = {
    bold: true,
    italic: false,
    underline: false,
    color: null,
    fontFamily: null,
    fontSize: null,
  };
  return title
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => ({ text, style }));
}

/**
 * The document's own title, for the running header: the text of its first
 * top-level heading, level 1 if there is one. The editor's page headers read
 * the same heading (documentHeading in lib/tiptap-pagination.ts), so renaming
 * the title at the top of a document renames every later page in both.
 */
function bodyHeading(nodes: HtmlNode[]): string {
  const textOf = (node: HtmlNode): string =>
    node.type === "text" ? node.text : node.children.map(textOf).join("");
  const headings = nodes.filter(
    (n): n is ElementNode => n.type === "element" && /^h[1-3]$/.test(n.tag),
  );
  const pick = headings.find((n) => n.tag === "h1") ?? headings[0];
  return pick ? textOf(pick).replace(/\s+/g, " ").trim() : "";
}

/** Header/footer are rendered as a single running line per page - flattens all inline text across the fragment. */
function wordsFromHtml(html: string | null | undefined): Word[] {
  if (!html) return [];
  const empty: Style = {
    bold: false,
    italic: false,
    underline: false,
    color: null,
    fontFamily: null,
    fontSize: null,
  };
  const words: Word[] = [];
  for (const node of parseHtml(html)) words.push(...collectInlineWords(node, empty));
  return words;
}

/**
 * The pure render step: HTML in, PDF out, no database and no network beyond the
 * image URLs already resolved into the markup.
 *
 * Exported so the layout can be asserted against a real rendered document
 * rather than against the HTML that goes into it. Page counts are the whole
 * point of the photos-per-page setting, and they only exist once pdf-lib has
 * laid the thing out - "the markup batches photos correctly" is not the same
 * claim as "the client's PDF has four photos on a sheet".
 */
export async function renderPagePdf(
  title: string,
  resolvedContentHtml: string,
  resolvedHeaderHtml: string | null,
  resolvedFooterHtml: string | null,
): Promise<{ pdfBase64: string; filename: string }> {
  const nodes = parseHtml(signatureLines(resolvedContentHtml));

  const pdf = await PDFDocument.create();
  pdf.setTitle(title.slice(0, 200));
  pdf.setProducer("Everlumen");
  pdf.setCreator("Everlumen");

  const fontFamilies: Record<FontFamilyKey, FontSet> = {
    helvetica: {
      regular: await pdf.embedFont(StandardFonts.Helvetica),
      bold: await pdf.embedFont(StandardFonts.HelveticaBold),
      italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    },
    times: {
      regular: await pdf.embedFont(StandardFonts.TimesRoman),
      bold: await pdf.embedFont(StandardFonts.TimesRomanBold),
      italic: await pdf.embedFont(StandardFonts.TimesRomanItalic),
      boldItalic: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
    },
    courier: {
      regular: await pdf.embedFont(StandardFonts.Courier),
      bold: await pdf.embedFont(StandardFonts.CourierBold),
      italic: await pdf.embedFont(StandardFonts.CourierOblique),
      boldItalic: await pdf.embedFont(StandardFonts.CourierBoldOblique),
    },
  };
  const fonts = fontFamilies.helvetica;

  const layout = new Layout(
    pdf,
    fontFamilies,
    wordsFromHtml(resolvedHeaderHtml),
    wordsFromHtml(resolvedFooterHtml),
    titleWords(bodyHeading(nodes) || title),
  );
  layout.newPage();
  layout.page.drawText(sanitizeForWinAnsi(title), {
    x: MARGIN,
    y: layout.y - 26,
    size: 24,
    font: fonts.bold,
    color: TEXT,
  });
  layout.y -= 50;
  layout.page.drawLine({
    start: { x: MARGIN, y: layout.y },
    end: { x: PAGE_W - MARGIN, y: layout.y },
    thickness: 0.5,
    color: BORDER,
  });
  layout.y -= 20;

  await renderBlocks(layout, nodes);

  // Page numbers need the final page count, so this runs after all content is laid out.
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    const w = fonts.regular.widthOfTextAtSize(label, 8);
    p.drawText(label, {
      x: PAGE_W - MARGIN - w,
      y: MARGIN - 12,
      size: 8,
      font: fonts.regular,
      color: MUTED,
    });
  });

  const bytes = await pdf.save();
  const safe = title.replace(/[^\w-]+/g, "_").slice(0, 60) || "page";
  return { pdfBase64: uint8ToBase64(bytes), filename: `${safe}.pdf` };
}

export const generatePagePdfInputSchema = z.object({ pageId: z.string().uuid() });

export async function generatePagePdfService(
  ctx: AuthedContext,
  data: z.infer<typeof generatePagePdfInputSchema>,
): Promise<{ pdfBase64: string; filename: string }> {
  const { data: row, error } = await (ctx.supabase as any)
    .from("project_pages")
    .select("project_id, created_by, title, content_html, header_html, footer_html")
    .eq("id", data.pageId)
    .single();
  if (error || !row) throw new Error("Page not found");
  const pdf = await pagePdf(ctx.supabase, data.pageId);
  if (pdf) return stampPdf(pdf, row.content_html ?? "", row.title);

  const [contentHtml, headerHtml, footerHtml] = await Promise.all([
    // Body merge fields resolve for the PDF too. The editor saves them back as
    // `{{token}}` (pillsToTokens), so without this an exported document printed
    // `{{company_name}}` wherever a field had been inserted.
    resolvePageTokens(row.content_html, row.project_id, row.created_by).then((h) =>
      resolvePageImages(h ?? row.content_html, ctx.supabase),
    ),
    resolveHeaderFooterTokens(row.header_html, row.project_id, row.created_by).then((h) =>
      h ? resolvePageImages(h, ctx.supabase) : h,
    ),
    resolveHeaderFooterTokens(row.footer_html, row.project_id, row.created_by).then((h) =>
      h ? resolvePageImages(h, ctx.supabase) : h,
    ),
  ]);
  return renderPagePdf(row.title, contentHtml, headerHtml, footerHtml);
}

export const publicPagePdfInputSchema = z.object({ token: z.string().uuid() });

export async function getPublicProjectPagePdfService(
  data: z.infer<typeof publicPagePdfInputSchema>,
): Promise<{ pdfBase64: string; filename: string }> {
  const admin = getSupabaseAdmin();
  const { data: row, error } = await (admin as any)
    .from("project_pages")
    .select("id, project_id, created_by, title, content_html, header_html, footer_html, revoked_at")
    .eq("share_token", data.token)
    .maybeSingle();
  if (error || !row || row.revoked_at) throw new Error("Page not available");
  const pdf = await pagePdf(admin, row.id);
  if (pdf) return stampPdf(pdf, row.content_html ?? "", row.title);

  const supa = admin as any;
  // Scoped to this page's project: `supa` is the service-role client, and the
  // `data-photo-id` values come from author-controlled HTML that is stored
  // without validating them. Unscoped, a pasted foreign id would be signed
  // into the public PDF regardless of who owns that photo.
  const [contentHtml, headerHtml, footerHtml] = await Promise.all([
    resolvePageTokens(row.content_html, row.project_id, row.created_by).then((h) =>
      resolvePageImages(h ?? row.content_html, supa, row.project_id),
    ),
    resolveHeaderFooterTokens(row.header_html, row.project_id, row.created_by).then((h) =>
      h ? resolvePageImages(h, supa, row.project_id) : h,
    ),
    resolveHeaderFooterTokens(row.footer_html, row.project_id, row.created_by).then((h) =>
      h ? resolvePageImages(h, supa, row.project_id) : h,
    ),
  ]);
  return renderPagePdf(row.title, contentHtml, headerHtml, footerHtml);
}

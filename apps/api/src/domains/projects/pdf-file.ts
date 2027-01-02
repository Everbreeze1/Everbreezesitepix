import { randomUUID } from "node:crypto";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import {
  LineCapStyle,
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import sharp from "sharp";
import { z } from "zod";
import {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  isDrawnBox,
  pdfTextSize,
  readPdfBoxes,
  type PdfFile,
} from "@everlumen/shared";
import { getSupabaseAdmin } from "../../lib/supabase";
import { sanitizeForWinAnsi } from "./page-pdf";

/**
 * The uploaded PDF behind a document, and the picture of each of its pages.
 *
 * Stored by the server only, under a name nobody can guess, and never written
 * over. `project_pages.pdf` can be written by anyone who can edit the document,
 * so the path in it is checked before the service role opens it: it can only
 * ever name one of these files.
 */
const BUCKET = "site-documents";
const PATH_RE = /^pdf\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.pdf$/;
/** Sharp on a laptop, and readable when zoomed in on a phone. */
const IMAGE_WIDTH = 1400;
/** A page can be very long and thin, and every pixel of it is held in memory. */
const MAX_IMAGE_HEIGHT = 5000;
const URL_SECONDS = 60 * 60;

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const storage = () => (getSupabaseAdmin() as any).storage.from(BUCKET);
const imagePath = (path: string, page: number) => path.replace(/\.pdf$/, `-${page + 1}.jpg`);

const side = z.number().finite().min(10).max(20_000);
const fileSchema = z.object({
  path: z.string().regex(PATH_RE),
  pages: z
    .array(z.object({ width: side, height: side }))
    .min(1)
    .max(MAX_PDF_PAGES),
});

/** What is in the column, or null when this is an ordinary document. */
export function readPdfFile(value: unknown): PdfFile | null {
  if (value === null || value === undefined) return null;
  const parsed = fileSchema.safeParse(value);
  if (!parsed.success) throw fail("The PDF behind this document could not be read.");
  return parsed.data;
}

const turned = (page: PDFPage) => (((page.getRotation().angle % 360) + 360) % 360) as number;

/** The page as it is seen: cropped and turned. */
function seenSize(page: PDFPage) {
  const { width, height } = page.getCropBox();
  return turned(page) % 180 ? { width: height, height: width } : { width, height };
}

/** Keep a PDF, with a picture of each page. */
export async function storePdf(bytes: Uint8Array): Promise<PdfFile> {
  if (bytes.length > MAX_PDF_BYTES) throw tooBig();
  let pages: PdfFile["pages"];
  try {
    pages = (await PDFDocument.load(bytes)).getPages().map(seenSize);
  } catch (e) {
    throw fail(
      /encrypt/i.test(String(e))
        ? "That PDF is locked with a password. Save a copy without one, then add that."
        : "That file could not be read as a PDF.",
    );
  }
  if (pages.length > MAX_PDF_PAGES) {
    throw fail(`That PDF has ${pages.length} pages. The most you can add is ${MAX_PDF_PAGES}.`);
  }
  const path = `pdf/${randomUUID()}.pdf`;
  const file = fileSchema.safeParse({ path, pages });
  if (!file.success) throw fail("The pages of that PDF are a size that does not work here.");

  const put = async (name: string, body: Uint8Array, contentType: string) => {
    const { error } = await storage().upload(name, body, { contentType, upsert: false });
    if (error) throw new Error(error.message);
  };
  try {
    await put(path, bytes, "application/pdf");
    await drawPages(bytes, pages, (n, jpeg) => put(imagePath(path, n), jpeg, "image/jpeg"));
  } catch (e) {
    await removePdf(file.data);
    throw e;
  }
  return file.data;
}

let pdfium: ReturnType<typeof PDFiumLibrary.init> | null = null;

async function drawPages(
  bytes: Uint8Array,
  sizes: PdfFile["pages"],
  save: (page: number, jpeg: Buffer) => Promise<void>,
) {
  pdfium ??= PDFiumLibrary.init();
  const library = await pdfium.catch((e) => {
    pdfium = null;
    throw e;
  });
  const doc = await library.loadDocument(bytes);
  try {
    for (const [n, size] of sizes.entries()) {
      const width = Math.min(
        IMAGE_WIDTH,
        Math.max(1, Math.floor((MAX_IMAGE_HEIGHT * size.width) / size.height)),
      );
      const { data } = await doc.getPage(n).render({
        width,
        height: Math.max(1, Math.round((width * size.height) / size.width)),
        scale: 1,
        renderFormFields: true,
        render: (b) =>
          sharp(b.data, { raw: { width: b.width, height: b.height, channels: 4 } })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 82 })
            .toBuffer(),
      });
      await save(n, Buffer.from(data));
    }
  } finally {
    doc.destroy();
  }
}

/** Every page with a link to its picture that works for an hour. */
export async function pdfPages(file: PdfFile) {
  const { data, error } = await storage().createSignedUrls(
    file.pages.map((_, n) => imagePath(file.path, n)),
    URL_SECONDS,
  );
  if (error) throw new Error(error.message);
  return file.pages.map((page, n) => ({ ...page, url: (data?.[n]?.signedUrl as string) ?? "" }));
}

export const pdfBytes = (file: PdfFile) => download(file.path);

const tooBig = () => fail(`That PDF is over ${MAX_PDF_BYTES / 1024 / 1024} MB. Try a smaller one.`);

/** A file somebody put there, so its size is asked for before it is read. */
export async function downloadUpload(path: string): Promise<Uint8Array> {
  const { data, error } = await storage().info(path);
  if (error) throw fail("That upload was not found.", 404);
  if (!(Number(data?.size) <= MAX_PDF_BYTES)) throw tooBig();
  return download(path);
}

async function download(path: string): Promise<Uint8Array> {
  const { data, error } = await storage().download(path);
  if (error || !data) throw new Error(error?.message ?? "The PDF is missing");
  return new Uint8Array(await data.arrayBuffer());
}

/** Its own file, so deleting one document never takes the PDF from another. */
export async function copyPdf(file: PdfFile): Promise<PdfFile> {
  const copy = { ...file, path: `pdf/${randomUUID()}.pdf` };
  const names = [file.path, ...file.pages.map((_, n) => imagePath(file.path, n))];
  const results = await Promise.all(
    names.map((from) =>
      storage().copy(from, from.replace(file.path.slice(0, -4), copy.path.slice(0, -4))),
    ),
  );
  const bad = results.find((r: any) => r.error);
  if (bad) {
    await removePdf(copy);
    throw new Error(bad.error.message);
  }
  return copy;
}

/** Best effort: a file left behind is out of sight, and nothing depends on it. */
export async function removePdf(file: PdfFile): Promise<void> {
  const { error } = await storage().remove([
    file.path,
    ...file.pages.map((_, n) => imagePath(file.path, n)),
  ]);
  if (error) console.error("pdf_remove_failed", file.path, error.message);
}

/** Null when the picture is damaged, as in a written document: the rest still prints. */
export async function readPng(pdf: PDFDocument, src: string): Promise<PDFImage | null> {
  return pdf.embedPng(src).catch(() => null);
}

const INK = rgb(0.08, 0.13, 0.23);

/**
 * The PDF with what has been filled in drawn on it, then any extra pages. An
 * empty box leaves no mark.
 */
export async function stampPdf(
  file: PdfFile,
  html: string,
  title: string,
  extra?: Uint8Array,
): Promise<{ pdfBase64: string; filename: string }> {
  const pdf = await PDFDocument.load(await pdfBytes(file));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  for (const box of readPdfBoxes(html, file.pages)) {
    const page = pages[box.page];
    if (!box.value || !page) continue;
    const seen = seenSize(page);
    const turn = turned(page);
    const crop = page.getCropBox();
    const w = box.w * seen.width;
    const h = box.h * seen.height;
    /** From a place inside the box as it is seen, to the page's own measure. */
    const at = (right: number, down: number) => {
      const dx = box.x * seen.width + right;
      const dy = box.y * seen.height + down;
      if (turn === 90) return { x: crop.x + dy, y: crop.y + dx };
      if (turn === 180) return { x: crop.x + crop.width - dx, y: crop.y + dy };
      if (turn === 270) return { x: crop.x + crop.width - dy, y: crop.y + crop.height - dx };
      return { x: crop.x + dx, y: crop.y + crop.height - dy };
    };
    const rotate = degrees(turn);

    if (isDrawnBox(box.kind)) {
      const png = await readPng(pdf, box.value);
      if (!png) continue;
      const scale = Math.min(w / png.width, h / png.height);
      const [iw, ih] = [png.width * scale, png.height * scale];
      page.drawImage(png, {
        ...at((w - iw) / 2, (h + ih) / 2),
        width: iw,
        height: ih,
        rotate,
      });
    } else if (box.kind === "check") {
      const s = Math.min(w, h);
      const spot = (x: number, y: number) => at((w - s) / 2 + x * s, (h - s) / 2 + y * s);
      const line = { thickness: s * 0.13, color: INK, lineCap: LineCapStyle.Round };
      page.drawLine({ start: spot(0.2, 0.55), end: spot(0.42, 0.77), ...line });
      page.drawLine({ start: spot(0.42, 0.77), end: spot(0.82, 0.25), ...line });
    } else {
      const text = sanitizeForWinAnsi(box.value).replace(/\s+/g, " ").trim();
      const pad = 2;
      const wide = (s: string, size: number) => font.widthOfTextAtSize(s, size);
      let size = pdfTextSize(w, h, text);
      let lines = wrap(text, (s) => wide(s, size) <= w - pad * 2);
      while (
        size > 3 &&
        (lines.length * size * 1.2 > h + 1 || lines.some((l) => wide(l, size) > w - pad * 2))
      ) {
        size -= 0.5;
        lines = wrap(text, (s) => wide(s, size) <= w - pad * 2);
      }
      const top = (h - lines.length * size * 1.2) / 2;
      lines.forEach((l, n) =>
        page.drawText(l, {
          ...at(pad, top + size * (1.2 * n + 0.95)),
          size,
          font,
          color: INK,
          rotate,
        }),
      );
    }
  }
  if (extra) {
    const more = await PDFDocument.load(extra);
    for (const page of await pdf.copyPages(more, more.getPageIndices())) pdf.addPage(page);
  }
  const bytes = await pdf.save();
  const safe = title.replace(/[^\w-]+/g, "_").slice(0, 60) || "document";
  return { pdfBase64: Buffer.from(bytes).toString("base64"), filename: `${safe}.pdf` };
}

function wrap(text: string, fits: (s: string) => boolean): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && fits(`${last} ${word}`)) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

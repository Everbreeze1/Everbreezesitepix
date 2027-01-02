import { z } from "zod";
import { MAX_PDF_BOXES, pdfBoxesHtml, readPdfBoxes, type PdfFile } from "@everlumen/shared";
import { isMissingColumn } from "../../lib/postgrest";
import { rateLimit } from "../../lib/rate-limit";
import { getSupabaseAdmin } from "../../lib/supabase";
import type { AuthedContext } from "../../lib/user-context";
import { downloadUpload, readPdfFile, removePdf, storePdf } from "./pdf-file";
import { existingPageTitles, uniqueDocumentTitle } from "./page-title";

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const PDFS_PER_HOUR = 60;
const ID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const UPLOAD_RE = new RegExp(`^${ID}/${ID}/${ID}-[^/]+$`);

/**
 * The PDF behind a document, or null when it is a written one. Asked for on its
 * own because the column arrives by hand (20270105000000_pdf_boxes.sql), and a
 * database without it has written documents only.
 */
export async function pagePdf(client: any, pageId: string): Promise<PdfFile | null> {
  const { data, error } = await client
    .from("project_pages")
    .select("pdf")
    .eq("id", pageId)
    .maybeSingle();
  if (isMissingColumn(error)) return null;
  if (error) throw new Error(error.message);
  return readPdfFile(data?.pdf);
}

/**
 * The boxes somebody is saving, and nothing else. An app from before PDFs had
 * boxes opens one as a written document and would save it without its places,
 * so anything that is not exactly a list of boxes is turned away.
 */
export function cleanPdfBoxes(html: string, file: PdfFile): string {
  const boxes = readPdfBoxes(html, file.pages);
  const given = (html.match(/<(?:span|img|p|div|h\d|table)\b/gi) ?? []).length;
  if (given !== boxes.length) throw fail("Update the app to change this PDF.", 409);
  if (boxes.length > MAX_PDF_BOXES) throw fail(`That is over ${MAX_PDF_BOXES} boxes.`);
  return pdfBoxesHtml(boxes);
}

/** Once no document and no signed record points at it. */
export async function dropPdf(file: PdfFile | null): Promise<void> {
  if (!file) return;
  const db = getSupabaseAdmin() as any;
  for (const table of ["project_pages", "document_signings"]) {
    const { data, error } = await db.from(table).select("id").eq("pdf->>path", file.path).limit(1);
    if (error || data?.length) return;
  }
  await removePdf(file);
}

export const createPdfPageInputSchema = z
  .object({
    projectId: z.string().uuid(),
    folderId: z.string().uuid().nullable().optional(),
    /** What the file was called. */
    fileName: z.string().trim().min(1).max(300).optional(),
    /** A file this person has just put in their own folder. */
    uploadPath: z.string().max(600).optional(),
    /** Or one already in the project's documents, which this takes the place of. */
    documentId: z.string().uuid().optional(),
  })
  .refine((d) => !!d.uploadPath !== !!d.documentId, "Choose one PDF");

export async function createPdfPageService(
  ctx: AuthedContext,
  data: z.infer<typeof createPdfPageInputSchema>,
) {
  const db = ctx.supabase as any;
  const rl = rateLimit({ key: `pdf:${ctx.userId}`, limit: PDFS_PER_HOUR, windowMs: 3_600_000 });
  if (!rl.ok) throw fail("That is a lot of PDFs in an hour. Try again later.", 429);

  const { error: notYet } = await db.from("project_pages").select("pdf").limit(1);
  if (isMissingColumn(notYet)) throw fail("PDF boxes are not switched on yet.", 409);

  let source = data.uploadPath ?? "";
  let name = data.fileName ?? "Document.pdf";
  let folderId = data.folderId ?? null;
  if (data.documentId) {
    const { data: doc } = await db
      .from("project_documents")
      .select("storage_path, file_name, folder_id")
      .eq("id", data.documentId)
      .eq("project_id", data.projectId)
      .maybeSingle();
    if (!doc) throw fail("That file was not found.", 404);
    /*
     * The path is the uploader's own words, and the server is about to open it.
     * Both apps put a random id in the name, so only somebody who has been shown
     * a file can name it. The project in it can be an older one: jobs get merged.
     */
    if (!UPLOAD_RE.test(doc.storage_path)) {
      throw fail("That file can't be used here. Upload it again.");
    }
    source = doc.storage_path;
    name = data.fileName ?? doc.file_name;
    folderId = data.folderId === undefined ? doc.folder_id : data.folderId;
  } else if (!source.startsWith(`${ctx.userId}/${data.projectId}/`) || !UPLOAD_RE.test(source)) {
    throw fail("That upload was not found.", 404);
  }

  // May this person add to this project at all? Asked before any work is done.
  const { data: project } = await db
    .from("projects")
    .select("id")
    .eq("id", data.projectId)
    .maybeSingle();
  if (!project) throw fail("Project not found", 404);

  const file = await storePdf(await downloadUpload(source));
  const title = uniqueDocumentTitle(
    name
      .replace(/\.pdf$/i, "")
      .replace(/_+/g, " ")
      .trim()
      .slice(0, 180) || "Document",
    await existingPageTitles(ctx, data.projectId),
  );
  const { data: row, error } = await db
    .from("project_pages")
    .insert({
      project_id: data.projectId,
      folder_id: folderId,
      created_by: ctx.userId,
      revoked_at: new Date().toISOString(), // private until shared
      title,
      content_html: "",
      pdf: file,
    })
    .select("id, title, updated_at")
    .single();
  if (error) {
    await removePdf(file);
    throw new Error(error.message);
  }

  if (data.documentId) {
    // The same file twice in one list is a muddle, so the plain copy goes, if
    // this person may take it away. If not, they have both.
    const { data: gone } = await db
      .from("project_documents")
      .delete()
      .eq("id", data.documentId)
      .select("id");
    if (gone?.length) await removeUpload(source);
  } else {
    await removeUpload(source);
  }
  return { page: row as { id: string; title: string; updated_at: string } };
}

async function removeUpload(path: string) {
  const { error } = await (getSupabaseAdmin() as any).storage.from("site-documents").remove([path]);
  if (error) console.error("pdf_upload_cleanup_failed", error.message);
}

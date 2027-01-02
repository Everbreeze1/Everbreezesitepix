import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { MAX_PDF_BYTES } from "@everlumen/shared";
import { supabase } from "@/lib/supabase";
import { createPdfPage, type DocumentPageSummary } from "./pages";

/** PDFs in and out of the phone: picked from its files, and handed to its share sheet. */

/** Ask for a PDF from the phone or a cloud drive. Null when they changed their mind. */
export async function pickPdf(): Promise<File | null> {
  const picked = await File.pickFileAsync({ mimeTypes: "application/pdf" });
  return picked.canceled ? null : picked.result;
}

/** Upload a picked PDF into a folder, ready for boxes. */
export async function addPdf(args: {
  projectId: string;
  folderId: string | null;
  file: File;
}): Promise<DocumentPageSummary> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth?.user?.id;
  if (!userId) throw new Error("You are signed out");

  const mb = Math.round(MAX_PDF_BYTES / (1024 * 1024));
  const tooBig = `That PDF is over ${mb} MB. Save a smaller copy and try again.`;
  if ((args.file.size ?? 0) > MAX_PDF_BYTES) throw new Error(tooBig);
  const bytes = await args.file.arrayBuffer();
  if (bytes.byteLength > MAX_PDF_BYTES) throw new Error(tooBig);

  // A cloud drive can hand over a file with no name of its own.
  const fileName = /\.pdf$/i.test(args.file.name) ? args.file.name : "Document.pdf";
  // The leading user id is what lets this person upload there at all.
  const path = `${userId}/${args.projectId}/${randomUUID()}-${fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const { error } = await supabase.storage
    .from("site-documents")
    .upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (error) throw new Error(error.message);
  try {
    return await createPdfPage({
      projectId: args.projectId,
      folderId: args.folderId,
      fileName,
      uploadPath: path,
    });
  } catch (e) {
    // Nothing points at the upload, so nothing else would ever clear it away.
    void supabase.storage.from("site-documents").remove([path]);
    throw e;
  }
}

/** Open a PDF in the phone's own sheet: look at it, save it, print it or send it. */
export async function sharePdf(pdf: { pdfBase64: string; filename: string }): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("This phone has no way to share a file from the app.");
  }
  const file = new File(Paths.cache, pdf.filename.replace(/[^a-zA-Z0-9 ._-]/g, "_"));
  file.create({ overwrite: true });
  file.write(pdf.pdfBase64, { encoding: "base64" });
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: pdf.filename,
  });
}

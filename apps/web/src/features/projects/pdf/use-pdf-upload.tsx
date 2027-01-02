import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { MAX_PDF_BYTES } from "@everlumen/shared";
import { formatBytes } from "@/hooks/use-storage-usage";
import { useAuth } from "@/hooks/use-auth";
import { markNewReport } from "@/features/projects/utils/new-report";
import { supabase } from "@/integrations/everlumen/client";
import { createPdfPage } from "@/lib/project-pages.functions";
import { uploadWithResume } from "@/lib/resumable-upload";

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/**
 * Upload a PDF into a folder and open it, ready for boxes. `input` has to be on
 * the page for `pick` to work.
 */
export function usePdfUpload(projectId: string): {
  pick: (folderId: string | null) => void;
  /** A PDF already among the project's files. */
  openFile: (documentId: string) => Promise<void>;
  /** What it is doing, or null. */
  busy: string | null;
  input: ReactNode;
} {
  const { user } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const folder = useRef<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const open = (pageId: string) =>
    navigate({ to: "/projects/$projectId/pages/$pageId", params: { projectId, pageId } });

  async function upload(file: File) {
    if (!user) return;
    if (!isPdf(file)) {
      toast.error("That is not a PDF", {
        description: "Save it as a PDF first, or use Upload file to just keep it with the job.",
      });
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      toast.error(`${file.name} is ${formatBytes(file.size)}`, {
        description: `A PDF can be up to ${formatBytes(MAX_PDF_BYTES)}.`,
      });
      return;
    }
    const path = `${user.id}/${projectId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    setBusy("Uploading…");
    try {
      await uploadWithResume({
        bucket: "site-documents",
        path,
        blob: file,
        contentType: "application/pdf",
        onProgress: (p) =>
          setBusy(p.percent < 100 ? `Uploading ${p.percent}%` : "Getting it ready…"),
      });
      setBusy("Getting it ready…");
      const { page } = await createPdfPage({
        data: { projectId, folderId: folder.current, fileName: file.name, uploadPath: path },
      });
      // Leaving it asks whether to save or discard it.
      markNewReport(page.id, "document");
      await open(page.id);
    } catch (e: any) {
      // Nothing points at the upload, so nothing else would ever clear it away.
      void supabase.storage.from("site-documents").remove([path]);
      toast.error("Couldn't add that PDF", { description: e?.message });
    } finally {
      setBusy(null);
    }
  }

  async function openFile(documentId: string) {
    setBusy("Getting it ready…");
    try {
      const { page } = await createPdfPage({ data: { projectId, documentId } });
      await open(page.id);
    } catch (e: any) {
      toast.error("Couldn't open that PDF", { description: e?.message });
    } finally {
      setBusy(null);
    }
  }

  return {
    pick: (folderId) => {
      folder.current = folderId;
      inputRef.current?.click();
    },
    openFile,
    busy,
    input: (
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        aria-label="Upload a PDF"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared, so picking the same file again still counts as a change.
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
    ),
  };
}

import { useState } from "react";
import { useParams } from "@tanstack/react-router";
import { PdfPageEditor, type LoadedPdfPage } from "@/features/projects/pdf/PdfPageEditor";
import { ProjectPageEditorPage } from "./ProjectPageEditorPage";

/**
 * One document on a job. Nothing in its address says whether it was written here
 * or is somebody's own PDF, so the document editor opens it and hands a PDF over.
 */
export function ProjectDocumentPage() {
  const { projectId, pageId } = useParams({ from: "/_app/projects/$projectId_/pages/$pageId" });
  const [pdf, setPdf] = useState<LoadedPdfPage | null>(null);
  if (pdf?.id === pageId) return <PdfPageEditor key={pageId} projectId={projectId} loaded={pdf} />;
  return <ProjectPageEditorPage onPdf={setPdf} />;
}

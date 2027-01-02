import { createFileRoute } from "@tanstack/react-router";
import { ProjectDocumentPage } from "@/features/projects/pages/ProjectDocumentPage";

export const Route = createFileRoute("/_app/projects/$projectId_/pages/$pageId")({
  head: () => ({ meta: [{ title: "Document - Everlumen" }] }),
  component: ProjectDocumentPage,
});

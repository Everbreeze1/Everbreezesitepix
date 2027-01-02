import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import {
  FileText,
  Upload,
  MoreHorizontal,
  Download,
  Trash2,
  Loader2,
  ArrowLeft,
  ArrowRight,
  Folder,
  FolderPlus,
  FilePlus2,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Move,
  Pencil,
  Copy,
  Share2,
  FileDown,
  Search,
  Globe,
  PenLine,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuPortal,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/everlumen/client";
import { useAuth } from "@/hooks/use-auth";
import { useConfirm } from "@/hooks/use-confirm";
import { usePrompt } from "@/hooks/use-prompt";
import { toast } from "sonner";
import { formatBytes } from "@/hooks/use-storage-usage";
import { MAX_UPLOAD_BYTES, isOverUploadLimit } from "@/lib/upload-limits";
import { uploadWithResume } from "@/lib/resumable-upload";
import { isInvoiceFolder, relativeTime } from "@everlumen/shared";
import { BlueprintItemBadge } from "./BlueprintItemBadge";
import type { ItemOrigin } from "@/hooks/use-project-blueprint-origin";
import { downloadBase64File } from "@/lib/download-file";
import {
  listProjectDocumentTree,
  createDocumentFolder,
  deleteDocumentFolder,
  moveDocumentFolder,
  renameDocumentFolder,
  updateProjectPage,
  deleteProjectPage,
  duplicateProjectPage,
  getProjectPage,
  setProjectPageShare,
  generatePagePdf,
  moveDocument,
  type DocumentTree,
  type DocumentTreeFolder,
  type DocumentTreePage,
} from "@/lib/project-pages.functions";
import {
  childFolders,
  folderPath,
  folderSummary,
  folderTargets,
  folderTrail,
  type FolderTarget,
} from "@/lib/document-folders";
import { GenerateDocumentMenu } from "@/features/projects/components/GenerateDocumentMenu";
import { usePdfUpload } from "@/features/projects/pdf/use-pdf-upload";

/**
 * A project photo as the document screens need it.
 *
 * This lived in ProjectReports.tsx, which was 485 lines of report UI that
 * nothing rendered: the Reports tab shows ProjectDocuments, and the report
 * cards live on ReportsIndexPage. The dead file's only remaining job was
 * exporting this type, so it moved here and the file is gone.
 */
export interface ReportPhotoRef {
  id: string;
  url: string;
  caption?: string | null;
  taken_at?: string | null;
}

interface ProjectDocument {
  id: string;
  project_id: string;
  uploaded_by: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
  folder_id: string | null;
}

interface Props {
  projectId: string;
  projectName: string;
  projectPhotos: ReportPhotoRef[];
  /**
   * Source template id → the blueprint that brought it in. Keyed on a page's
   * `sourceTemplateId`, so only pages created from a document template that a
   * blueprint actually contains are badged.
   */
  blueprintSources?: Record<string, { blueprintId: string | null; blueprintName: string | null }>;
  /**
   * Recorded blueprint origin for one row, by its own id.
   *
   * Supersedes `blueprintSources`, which keys on the SOURCE TEMPLATE and so
   * cannot tell a blueprint-created row from one a user added by hand from the
   * same template. `blueprintSources` stays as the fallback for a database
   * still waiting on 20260924000000; the hook decides which is in play.
   */
  originOf?: (itemId: string, sourceTemplateId?: string | null) => ItemOrigin;
  onChanged?: () => void;
}

/**
 * The categories a job's paperwork actually falls into.
 *
 * "I think Documents should be able to save under a popular category to keep
 * docs easy to navigate and organzie" - so these are offered rather than
 * invented one project at a time, and they are the words a contractor already
 * uses for the piles on the truck seat.
 *
 * They are folders, not a new column on the table. That is a deliberate
 * trade: folders already move, rename, delete, accept drops and survive being
 * emptied, and every one of those behaviours would have to be rebuilt for a
 * parallel "category" concept that did the same job. The cost is that a
 * category can be renamed or deleted like any folder - which for a set of
 * suggestions is a feature, since no two trades file paperwork identically.
 */
const STANDARD_FOLDERS = ["Plans", "Permits", "Contracts", "Invoices", "Photos", "Other"] as const;

type TypeFilter = "all" | "pages" | "files";
type SortKey = "name" | "type" | "updated";

function fileTypeLabel(mime: string | null, fileName: string) {
  const lower = fileName.toLowerCase();
  if (mime?.includes("pdf") || lower.endsWith(".pdf")) return "PDF document";
  if (mime?.startsWith("image/")) return "Image";
  if (mime?.includes("word") || lower.endsWith(".doc") || lower.endsWith(".docx"))
    return "Word document";
  if (mime?.includes("sheet") || lower.endsWith(".xls") || lower.endsWith(".xlsx"))
    return "Spreadsheet";
  const ext = fileName.includes(".") ? fileName.split(".").pop() : null;
  return ext ? `${ext.toUpperCase()} file` : "File";
}

function MoveToFolderSubmenu({
  targets,
  onMove,
}: {
  targets: FolderTarget[];
  onMove: (folderId: string | null) => void;
}) {
  if (targets.length === 0) return null;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Move className="mr-2 h-4 w-4" /> Move to…
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
          {targets.map((t) => (
            <DropdownMenuItem key={t.id ?? "top"} onClick={() => onMove(t.id)}>
              {t.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

/** The only thing said about a document that was sent: who it waits on, or that it is done. */
function SigningChip({ signing }: { signing: DocumentTreePage["signing"] }) {
  if (!signing) return null;
  const [text, look] =
    signing.status === "completed"
      ? ["Signed", "bg-emerald-600/10 text-emerald-700"]
      : signing.status === "declined"
        ? ["Declined", "bg-destructive/10 text-destructive"]
        : [`Waiting for ${signing.waitingFor ?? "signature"}`, "bg-amber-500/10 text-amber-700"];
  return (
    <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${look}`}>
      {text}
    </span>
  );
}

export function ProjectDocuments({
  projectId,
  projectName,
  projectPhotos,
  blueprintSources,
  originOf,
  onChanged,
}: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [tree, setTree] = useState<DocumentTree | null>(null);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  /** Which file of the batch is transferring, and how far along. Null when idle. */
  const [uploadStatus, setUploadStatus] = useState<{
    index: number;
    total: number;
    percent: number;
  } | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [sharePage, setSharePage] = useState<{ id: string; title: string } | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareUpdating, setShareUpdating] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareRevoked, setShareRevoked] = useState(true);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());
  const [bulkExporting, setBulkExporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pdf = usePdfUpload(projectId);

  /*
   * The open folder lives in the URL (?folder=), so the browser's back button,
   * a trackpad swipe and the buttons on this page all walk the same history.
   *
   * A folder that is not in the list - deleted since, or an old link - reads as
   * the top level. Until the list has loaded the id is taken at its word.
   */
  const router = useRouter();
  const { folder: folderParam } = useSearch({ from: "/_app/projects/$projectId" });
  const allFolders = useMemo(() => tree?.folders ?? [], [tree]);
  const subfolders = tree?.subfolders === true;
  const currentFolderId =
    folderParam && (!tree || allFolders.some((f) => f.id === folderParam)) ? folderParam : null;
  const trail = folderTrail(allFolders, currentFolderId);

  /*
   * How far back and forward can go without leaving the Documents tab. The
   * router numbers its history entries, so this only has to remember the first
   * and last number reached from here.
   */
  const historyIndex = useLocation({ select: (l) => l.state.__TSR_index ?? 0 });
  const [visited, setVisited] = useState({ first: historyIndex, last: historyIndex });
  const canGoBack = historyIndex > visited.first;
  const canGoForward = historyIndex < visited.last;

  function openFolder(next: string | null) {
    setSearch("");
    if (next === currentFolderId) return;
    // Opening a folder drops whatever was ahead, exactly as a browser does.
    setVisited((v) => ({ first: v.first, last: historyIndex + 1 }));
    void navigate({
      to: "/projects/$projectId",
      params: { projectId },
      search: (prev) => ({ ...prev, panel: "documents" as const, folder: next ?? undefined }),
      resetScroll: false,
    });
  }

  /** The previous folder, or up one level when this tab was opened part-way in. */
  function goBack() {
    setSearch("");
    if (canGoBack) router.history.back();
    else openFolder(trail.at(-2)?.id ?? null);
  }

  async function load() {
    setLoading(true);
    try {
      const [t, { data: docRows, error }] = await Promise.all([
        listProjectDocumentTree({ data: { projectId } }),
        (supabase as any)
          .from("project_documents")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false }),
      ]);
      if (error) toast.error("Couldn't load documents", { description: error.message });
      /*
       * Reports and daily logs are filtered out here, not hidden further down.
       *
       * They have their own tab now, and this component is a file manager -
       * everything below it (folder moves, multi-select, the counts in the
       * toolbar) works off `tree.pages`. Letting report pages into that state
       * and then skipping them at render time would leave every one of those
       * counting and selecting paths quietly including rows the user cannot
       * see. The server decides which is which; see page-filing.ts.
       *
       * A page with no bucket at all is kept, not dropped: that is an older
       * API answering a newer bundle, and showing a document twice is a far
       * smaller failure than a document that has vanished from storage.
       */
      setTree({
        ...t,
        pages: t.pages.filter((pg) => pg.bucket !== "report" && pg.bucket !== "daily_log"),
      });
      setDocuments((docRows ?? []) as ProjectDocument[]);
    } catch (e: any) {
      toast.error("Couldn't load documents", { description: e?.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, projectId]);

  useEffect(() => {
    setSelectedPageIds(new Set());
    setSelectedFileIds(new Set());
  }, [currentFolderId]);

  async function uploadFiles(files: FileList | File[]) {
    if (!user) return;
    const list = Array.from(files);
    if (!list.length) return;

    /*
     * Sort before uploading anything. The picker hands over whatever the OS will
     * give it - this is the only input in the app not restricted to images, so a
     * multi-GB video from the camera roll can land here. Splitting up front
     * means oversized files are reported immediately instead of interrupting
     * progress on the others, and the counter below reflects what will actually
     * be attempted.
     */
    const queue: File[] = [];
    for (const file of list) {
      if (isOverUploadLimit(file.size)) {
        toast.error(
          `${file.name} is ${formatBytes(file.size)}, over the ${formatBytes(
            MAX_UPLOAD_BYTES,
          )} upload limit - skipped.`,
        );
        continue;
      }
      queue.push(file);
    }
    if (!queue.length) {
      if (fileInput.current) fileInput.current.value = "";
      return;
    }

    setUploading(true);
    let added = 0;
    try {
      for (const [index, file] of queue.entries()) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${user.id}/${projectId}/${crypto.randomUUID()}-${safeName}`;
        try {
          // Resumable above one chunk: a big blueprint PDF over site LTE has the
          // same failure mode as a walkthrough video, and the same fix.
          await uploadWithResume({
            bucket: "site-documents",
            path,
            blob: file,
            contentType: file.type || "application/octet-stream",
            onProgress: (p) =>
              setUploadStatus({ index: index + 1, total: queue.length, percent: p.percent }),
          });
        } catch (upErr: any) {
          toast.error(`${file.name}: ${upErr?.message ?? "upload failed"}`);
          continue;
        }
        const { error: insErr } = await (supabase as any).from("project_documents").insert({
          project_id: projectId,
          uploaded_by: user.id,
          storage_path: path,
          file_name: file.name,
          mime_type: file.type || null,
          size_bytes: file.size,
          folder_id: currentFolderId,
        });
        if (insErr) {
          toast.error(`${file.name}: ${insErr.message}`);
          // Reclaim the orphaned upload: with no `project_documents` row
          // pointing at it, every delete path in this file - which all key off
          // `storage_path` - is permanently unable to find it.
          void supabase.storage.from("site-documents").remove([path]);
          continue;
        }
        added++;
      }
      // Count what actually landed. Reporting `list.length` claimed success for
      // files that were skipped for size or failed to upload.
      if (added) toast.success(added > 1 ? `${added} documents added` : "Document added");
      await load();
      onChanged?.();
    } finally {
      setUploading(false);
      setUploadStatus(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function downloadDocument(doc: ProjectDocument) {
    const { data, error } = await supabase.storage
      .from("site-documents")
      .createSignedUrl(doc.storage_path, 60);
    if (error || !data?.signedUrl) {
      toast.error(error?.message ?? "Couldn't open document");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function renameDocument(doc: ProjectDocument) {
    const name = await prompt({ title: "Rename document", defaultValue: doc.file_name });
    if (!name?.trim() || name.trim() === doc.file_name) return;
    const { error } = await (supabase as any)
      .from("project_documents")
      .update({ file_name: name.trim() })
      .eq("id", doc.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Document renamed");
    await load();
  }

  async function deleteDocument(doc: ProjectDocument) {
    if (
      !(await confirm({
        description: `Delete "${doc.file_name}"? This can't be undone.`,
        variant: "destructive",
      }))
    )
      return;
    const prev = documents;
    setDocuments((ds) => ds.filter((d) => d.id !== doc.id));
    const { error } = await (supabase as any).from("project_documents").delete().eq("id", doc.id);
    if (error) {
      setDocuments(prev);
      toast.error(error.message);
      return;
    }
    void supabase.storage.from("site-documents").remove([doc.storage_path]);
    toast.success("Document deleted");
    onChanged?.();
  }

  async function handleCreateFolder() {
    const parent = trail.at(-1);
    const name = await prompt({
      title: parent ? `New folder in ${parent.name}` : "New folder",
      label: "Folder name",
    });
    if (!name?.trim()) return;
    try {
      await createDocumentFolder({
        data: { projectId, name: name.trim(), parentId: currentFolderId },
      });
      toast.success("Folder created");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not create folder");
    }
  }

  /**
   * Creates whichever of the standard categories this project does not have.
   *
   * Additive on purpose: a project that already has "Invoices" keeps the one
   * it has, with everything already filed in it, and gains only the missing
   * ones. Pressing this twice does nothing the second time, which matters
   * because the only feedback is a list that grows.
   */
  async function handleAddStandardFolders() {
    const have = new Set((tree?.folders ?? []).map((f) => f.name.trim().toLowerCase()));
    const missing = STANDARD_FOLDERS.filter((n) => !have.has(n.toLowerCase()));
    if (missing.length === 0) {
      toast.info("This project already has the standard folders");
      return;
    }
    try {
      /*
       * Sequential, not `Promise.all`. Folder names are unique per project, so
       * six parallel inserts race each other on that constraint and the
       * failures come back as six identical toasts. Six round trips once, at a
       * moment the user explicitly asked for them, is the cheaper trade.
       */
      for (const name of missing) {
        await createDocumentFolder({ data: { projectId, name } });
      }
      toast.success(`Added ${missing.length} folder${missing.length === 1 ? "" : "s"}`);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not add the standard folders");
      await load();
    }
  }

  async function handleRenameFolder(folder: DocumentTreeFolder) {
    const name = await prompt({ title: "Rename folder", defaultValue: folder.name });
    if (!name?.trim() || name.trim() === folder.name) return;
    try {
      await renameDocumentFolder({ data: { folderId: folder.id, name: name.trim() } });
      toast.success("Folder renamed");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not rename folder");
    }
  }

  async function handleMoveFolder(folderId: string, parentId: string | null) {
    try {
      await moveDocumentFolder({ data: { folderId, parentId } });
      toast.success("Folder moved");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not move folder");
    }
  }

  async function handleDeleteFolder(folderId: string) {
    if (
      !(await confirm({
        description: "Delete this folder? Its contents move back to the top level.",
        variant: "destructive",
      }))
    )
      return;
    try {
      await deleteDocumentFolder({ data: { folderId } });
      toast.success("Folder deleted");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete folder");
    }
  }

  async function handleMove(kind: "page" | "file", id: string, folderId: string | null) {
    try {
      await moveDocument({ data: { kind, id, folderId } });
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not move");
    }
  }

  async function handleRenamePage(pageId: string, currentTitle: string) {
    const title = await prompt({ title: "Rename document", defaultValue: currentTitle });
    if (!title?.trim() || title.trim() === currentTitle) return;
    try {
      await updateProjectPage({ data: { pageId, title: title.trim() } });
      toast.success("Document renamed");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not rename document");
    }
  }

  async function handleDuplicatePage(pageId: string) {
    try {
      const res = await duplicateProjectPage({ data: { pageId } });
      toast.success(`Duplicated as "${res.page.title}"`);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not duplicate document");
    }
  }

  async function openSharePage(page: { id: string; title: string }) {
    setSharePage(page);
    setShareLoading(true);
    try {
      const res = await getProjectPage({ data: { pageId: page.id } });
      setShareToken(res.page.share_token);
      setShareRevoked(!!res.page.revoked_at);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not load sharing status");
      setSharePage(null);
    } finally {
      setShareLoading(false);
    }
  }

  async function handleToggleShare(enable: boolean) {
    if (!sharePage) return;
    setShareUpdating(true);
    try {
      const res = await setProjectPageShare({ data: { pageId: sharePage.id, enable } });
      setShareToken(res.shareToken);
      setShareRevoked(!enable);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update sharing");
    } finally {
      setShareUpdating(false);
    }
  }

  async function copyShareLink() {
    if (!shareToken) return;
    const url = `${window.location.origin}/share/pages/${shareToken}`;
    await navigator.clipboard.writeText(url);
    toast.success("Link copied to clipboard");
  }

  async function handleExportPagePdf(pageId: string) {
    setExportingId(pageId);
    try {
      const res = await generatePagePdf({ data: { pageId } });
      downloadBase64File(res.pdfBase64, res.filename);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not export PDF");
    } finally {
      setExportingId(null);
    }
  }

  async function handleDeletePage(pageId: string, title: string) {
    if (
      !(await confirm({
        description: `Delete "${title}"? This can't be undone.`,
        variant: "destructive",
      }))
    )
      return;
    try {
      await deleteProjectPage({ data: { pageId } });
      toast.success("Document deleted");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete document");
    }
  }

  function togglePageSelected(id: string) {
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleFileSelected(id: string) {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelectedPageIds(new Set());
    setSelectedFileIds(new Set());
  }

  async function handleBulkDelete() {
    const count = selectedPageIds.size + selectedFileIds.size;
    if (!count) return;
    if (
      !(await confirm({
        description: `Delete ${count} item${count > 1 ? "s" : ""}? This can't be undone.`,
        variant: "destructive",
      }))
    )
      return;
    const pageIds = Array.from(selectedPageIds);
    const fileDocs = documents.filter((d) => selectedFileIds.has(d.id));
    try {
      await Promise.all([
        ...pageIds.map((id) => deleteProjectPage({ data: { pageId: id } })),
        ...fileDocs.map(async (doc) => {
          /*
           * The row delete has to be CONFIRMED before the blob is destroyed,
           * and `error === null` is not that confirmation. A delete with no
           * trailing `.select()` comes back 204 with an empty body, so an RLS
           * policy that filters every row away is indistinguishable from a
           * successful delete. `.select("id")` asks for the affected rows, so
           * an empty array means nothing was deleted and the file must be left
           * where it is - otherwise the row survives, its blob doesn't, and the
           * document 404s forever behind a success toast.
           */
          const { data: deleted, error } = await (supabase as any)
            .from("project_documents")
            .delete()
            .eq("id", doc.id)
            .select("id");
          if (error) throw error;
          if (!((deleted as unknown[] | null) ?? []).length)
            throw new Error(`You don't have permission to delete “${doc.file_name}”`);
          void supabase.storage.from("site-documents").remove([doc.storage_path]);
        }),
      ]);
      toast.success(`${count} item${count > 1 ? "s" : ""} deleted`);
      clearSelection();
      await load();
      onChanged?.();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete the selected items");
      // A rejected batch is a PARTIAL batch - `Promise.all` abandons the other
      // deletes' results, and some will have succeeded. Resync rather than
      // leaving the list showing rows that are already gone.
      clearSelection();
      await load();
      onChanged?.();
    }
  }

  async function handleBulkMove(folderId: string | null) {
    const pageIds = Array.from(selectedPageIds);
    const fileIds = Array.from(selectedFileIds);
    try {
      await Promise.all([
        ...pageIds.map((id) => moveDocument({ data: { kind: "page", id, folderId } })),
        ...fileIds.map((id) => moveDocument({ data: { kind: "file", id, folderId } })),
      ]);
      toast.success("Moved");
      clearSelection();
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not move the selected items");
    }
  }

  async function handleBulkExportPdf() {
    const ids = Array.from(selectedPageIds);
    if (!ids.length) return;
    setBulkExporting(true);
    try {
      for (const id of ids) {
        const res = await generatePagePdf({ data: { pageId: id } });
        downloadBase64File(res.pdfBase64, res.filename);
      }
      toast.success(`Exported ${ids.length} PDF${ids.length > 1 ? "s" : ""}`);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not export the selected documents");
    } finally {
      setBulkExporting(false);
    }
  }

  // A search looks through the whole project: someone typing a name into "Find a
  // document" does not know which folder it is in, which is why they are typing.
  const q = search.trim().toLowerCase();
  const folders = q
    ? allFolders.filter((f) => f.name.toLowerCase().includes(q))
    : childFolders(allFolders, currentFolderId);

  const pagesInView = useMemo(() => {
    const pages = tree?.pages ?? [];
    if (q) return pages.filter((p) => p.title.toLowerCase().includes(q));
    return pages.filter((p) => p.folderId === currentFolderId);
  }, [tree, currentFolderId, q]);

  const filesInView = useMemo(() => {
    if (q) return documents.filter((d) => d.file_name.toLowerCase().includes(q));
    return documents.filter((d) => d.folder_id === currentFolderId);
  }, [documents, currentFolderId, q]);

  const sortedPages = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...pagesInView].sort((a, b) => {
      if (sortKey === "name") return a.title.localeCompare(b.title) * dir;
      if (sortKey === "updated") return (a.updatedAt < b.updatedAt ? -1 : 1) * dir;
      return 0; // "type" - pages and files are sorted as separate lists, nothing to compare within one
    });
  }, [pagesInView, sortKey, sortDir]);

  const sortedFiles = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filesInView].sort((a, b) => {
      if (sortKey === "name") return a.file_name.localeCompare(b.file_name) * dir;
      if (sortKey === "updated") return (a.created_at < b.created_at ? -1 : 1) * dir;
      if (sortKey === "type")
        return (
          fileTypeLabel(a.mime_type, a.file_name).localeCompare(
            fileTypeLabel(b.mime_type, b.file_name),
          ) * dir
        );
      return 0;
    });
  }, [filesInView, sortKey, sortDir]);

  const showPages = typeFilter !== "files";
  const showFiles = typeFilter !== "pages";
  const visiblePages = showPages ? sortedPages : [];
  const visibleFiles = showFiles ? sortedFiles : [];
  const isEmpty = folders.length === 0 && visiblePages.length === 0 && visibleFiles.length === 0;

  const selectedCount = selectedPageIds.size + selectedFileIds.size;
  const selectableCount = visiblePages.length + visibleFiles.length;
  const allVisibleSelected =
    selectableCount > 0 &&
    visiblePages.every((p) => selectedPageIds.has(p.id)) &&
    visibleFiles.every((f) => selectedFileIds.has(f.id));
  const someVisibleSelected =
    visiblePages.some((p) => selectedPageIds.has(p.id)) ||
    visibleFiles.some((f) => selectedFileIds.has(f.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      clearSelection();
    } else {
      setSelectedPageIds(new Set(visiblePages.map((p) => p.id)));
      setSelectedFileIds(new Set(visibleFiles.map((f) => f.id)));
    }
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function SortHeader({ label, sortKeyValue }: { label: string; sortKeyValue: SortKey }) {
    const active = sortKey === sortKeyValue;
    return (
      <button
        type="button"
        onClick={() => toggleSort(sortKeyValue)}
        className={`flex items-center gap-1 text-xs font-bold uppercase tracking-wide ${active ? "text-foreground" : "text-muted-foreground"}`}
      >
        {label}
        {active &&
          (sortDir === "asc" ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          ))}
      </button>
    );
  }

  /** Only once the server and database can put boxes on a PDF. */
  const uploadPdfTo = (folderId: string | null) =>
    tree?.pdfBoxes && !pdf.busy ? () => pdf.pick(folderId) : undefined;

  return (
    <div>
      {pdf.input}
      {/* `accept` steers the picker toward paperwork and away from the camera
          roll, which is where the multi-GB files come from. It is a hint, not a
          guard - every platform lets you switch back to "All files" - so the
          real limit is the size check in `uploadFiles`. */}
      <input
        ref={fileInput}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf,.odt,.ods,.zip,.dwg,.dxf,application/pdf,image/*"
        className="hidden"
        onChange={(e) => e.target.files && void uploadFiles(e.target.files)}
      />

      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10.88px] font-extrabold uppercase tracking-[1.5232px] text-muted-foreground">
            Plans, permits &amp; files
          </p>
          <h2 className="font-display mt-3 text-4xl font-bold leading-none tracking-[-0.01em] text-foreground sm:text-5xl">
            Project documents
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Storage for every plan, permit, contract and delivery ticket, plus the pages you fill in
            from a document template. AI Summaries and generated reports have their own tab:{" "}
            <span className="font-bold">Reports</span>. Daily logs are internal and sit with the
            photos they were written from, on the <span className="font-bold">Photos</span> tab.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* Only while the project has nothing filed. Once there are folders
              the person has a system, and a button that pours six more into it
              is noise. */}
          {(tree?.folders.length ?? 0) === 0 && (
            <Button
              variant="outline"
              onClick={handleAddStandardFolders}
              title={`Creates ${STANDARD_FOLDERS.join(", ")}`}
              className="h-8 gap-2 rounded-lg px-4 text-xs font-bold"
            >
              <FolderPlus className="h-4 w-4" />
              Add standard folders
            </Button>
          )}
          {(currentFolderId === null || subfolders) && (
            <Button
              variant="outline"
              onClick={handleCreateFolder}
              className="h-8 gap-2 rounded-lg px-4 text-xs font-bold"
            >
              <FolderPlus className="h-4 w-4" />
              New folder
            </Button>
          )}
          {/* Scoped to what this tab holds. Reports have their own tab and
              their own button now, so offering to generate one from inside
              storage would file it somewhere the user is not looking. */}
          <GenerateDocumentMenu
            projectId={projectId}
            folderId={currentFolderId}
            folderName={trail.at(-1)?.name}
            onUploadPdf={uploadPdfTo(currentFolderId)}
            scope="documents"
            onCreated={() => void load()}
            trigger={
              <Button
                disabled={creating || !!pdf.busy}
                className="h-8 gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
              >
                {creating || pdf.busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FilePlus2 className="h-4 w-4" />
                )}
                {pdf.busy ?? (currentFolderId ? "Add" : "New document")}
              </Button>
            }
          />
          <Button
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            variant="outline"
            className="h-8 gap-2 rounded-lg px-4 text-xs font-bold"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            {uploadStatus
              ? uploadStatus.total > 1
                ? `Uploading ${uploadStatus.index}/${uploadStatus.total} - ${uploadStatus.percent}%`
                : `Uploading ${uploadStatus.percent}%`
              : "Upload file"}
          </Button>
        </div>
      </div>

      {/* Always shown, even at the top level, so the buttons never move. */}
      <nav aria-label="Folders" className="mt-5 flex items-center gap-1">
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 shrink-0"
          onClick={goBack}
          disabled={!canGoBack && currentFolderId === null}
          aria-label="Back"
          title="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 shrink-0"
          onClick={() => router.history.forward()}
          disabled={!canGoForward}
          aria-label="Forward"
          title="Forward"
        >
          <ArrowRight className="h-4 w-4" />
        </Button>
        <ol className="ml-1 flex min-w-0 flex-wrap items-center gap-1 text-sm font-bold">
          {[{ id: null, name: "Documents" }, ...trail].map((step, i) => (
            <li key={step.id ?? "top"} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
              {i === trail.length ? (
                <span aria-current="page" className="truncate px-1 py-1 text-foreground">
                  {step.name}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => openFolder(step.id)}
                  className="truncate rounded px-1 py-1 text-muted-foreground hover:text-foreground hover:underline"
                >
                  {step.name}
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>

      {/* Search + type filter */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a document…"
            className="h-9 pl-8"
          />
        </div>
        <div className="flex gap-1.5">
          {(["all", "pages", "files"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setTypeFilter(f)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold capitalize ${
                typeFilter === f
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-accent"
              }`}
            >
              {f === "pages" ? "documents" : f}
            </button>
          ))}
        </div>
      </div>

      {/* Tree */}
      <div className="mt-4 overflow-hidden rounded-3xl border border-border bg-card/65">
        {loading ? (
          <div className="flex items-center justify-center py-14 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-muted text-muted-foreground">
              <FileText className="h-5 w-5" />
            </span>
            <p className="text-sm font-bold text-foreground">Nothing here yet</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {q
                ? "No documents match your search."
                : currentFolderId
                  ? "This folder is empty. Press Add to upload a PDF, use a template or write a document here."
                  : "Write a new document, or upload plans, permits and other files."}
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-4 border-b border-border bg-muted/30 px-4 py-2.5">
              {selectableCount > 0 && (
                <Checkbox
                  checked={
                    allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false
                  }
                  onCheckedChange={toggleSelectAll}
                  aria-label="Select all"
                  className="shrink-0"
                />
              )}
              {selectedCount > 0 ? (
                <>
                  <span className="text-xs font-bold text-foreground">
                    {selectedCount} selected
                  </span>
                  <div className="ml-auto flex items-center gap-2">
                    {selectedFileIds.size === 0 && selectedPageIds.size > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleBulkExportPdf}
                        disabled={bulkExporting}
                        className="h-8 gap-1.5 text-xs font-bold"
                      >
                        {bulkExporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileDown className="h-3.5 w-3.5" />
                        )}
                        Export PDF
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1.5 text-xs font-bold"
                        >
                          <Move className="h-3.5 w-3.5" /> Move to…
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
                        {/* A search can select from several folders at once, so
                            then every folder is a destination. */}
                        {(q
                          ? [{ id: null, label: "Top level" }, ...folderTargets(allFolders, null)]
                          : folderTargets(allFolders, currentFolderId)
                        ).map((t) => (
                          <DropdownMenuItem
                            key={t.id ?? "top"}
                            onClick={() => handleBulkMove(t.id)}
                          >
                            {t.label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleBulkDelete}
                      className="h-8 gap-1.5 text-xs font-bold text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={clearSelection}
                      className="h-8 text-xs font-bold"
                    >
                      Clear
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex-1">
                    <SortHeader label="Name" sortKeyValue="name" />
                  </div>
                  <div className="w-28 shrink-0">
                    <SortHeader label="Type" sortKeyValue="type" />
                  </div>
                  <div className="w-36 shrink-0">
                    <SortHeader label="Last updated" sortKeyValue="updated" />
                  </div>
                  <div className="w-8 shrink-0" />
                </>
              )}
            </div>

            {folders.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-4 border-b border-border p-4 transition-colors last:border-b-0 hover:bg-muted/60"
              >
                <button
                  type="button"
                  onClick={() => openFolder(f.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted">
                    <Folder className="h-5 w-5 text-muted-foreground" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-foreground">{f.name}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {q && f.parentId
                        ? `In ${folderPath(allFolders, f.parentId)}`
                        : folderSummary(
                            childFolders(allFolders, f.id).length,
                            (tree?.pages ?? []).filter((p) => p.folderId === f.id).length +
                              documents.filter((d) => d.folder_id === f.id).length,
                          )}
                    </p>
                  </div>
                </button>
                <GenerateDocumentMenu
                  projectId={projectId}
                  folderId={f.id}
                  folderName={f.name}
                  onUploadPdf={uploadPdfTo(f.id)}
                  scope="documents"
                  trigger={
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!pdf.busy}
                      aria-label={`Add to ${f.name}`}
                      className="h-8 shrink-0 gap-1.5 text-xs font-bold"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </Button>
                  }
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0 text-muted-foreground"
                      aria-label={`Actions for folder ${f.name}`}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openFolder(f.id)}>
                      <Folder className="mr-2 h-4 w-4" /> Open
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void handleRenameFolder(f)}>
                      <Pencil className="mr-2 h-4 w-4" /> Rename
                    </DropdownMenuItem>
                    {subfolders && (
                      <MoveToFolderSubmenu
                        targets={folderTargets(allFolders, f.parentId ?? null, f.id)}
                        onMove={(parentId) => void handleMoveFolder(f.id, parentId)}
                      />
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => void handleDeleteFolder(f.id)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-4 w-4" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}

            {visiblePages.map((p) => (
              <div
                key={p.id}
                className="group flex items-center justify-between gap-4 border-b border-border p-4 transition-colors last:border-b-0 hover:bg-muted/60"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Checkbox
                    checked={selectedPageIds.has(p.id)}
                    onCheckedChange={() => togglePageSelected(p.id)}
                    aria-label={`Select ${p.title}`}
                    className="shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      navigate({
                        to: "/projects/$projectId/pages/$pageId",
                        params: { projectId, pageId: p.id },
                      })
                    }
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                      <FileText className="h-5 w-5 text-primary" />
                    </span>
                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-sm font-extrabold text-foreground">
                          {p.title}
                        </span>
                        <BlueprintItemBadge
                          className="shrink-0"
                          origin={originOf?.(p.id, p.sourceTemplateId)}
                          source={
                            p.sourceTemplateId ? blueprintSources?.[p.sourceTemplateId] : null
                          }
                        />
                        <SigningChip signing={p.signing} />
                        {p.bucket === "invoice" && (
                          <span className="shrink-0 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-600">
                            Invoice
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground sm:hidden">
                        {p.isPdf ? "PDF" : "Document"} · Updated {relativeTime(p.updatedAt)}
                      </p>
                      {q && p.folderId && (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          In {folderPath(allFolders, p.folderId)}
                        </p>
                      )}
                    </div>
                  </button>
                </div>
                <span className="hidden w-28 shrink-0 text-xs text-muted-foreground transition-colors group-hover:text-foreground sm:inline">
                  {p.isPdf ? "PDF" : p.bucket === "invoice" ? "Invoice" : "Document"}
                </span>
                <span className="hidden w-36 shrink-0 text-xs text-muted-foreground sm:inline">
                  {relativeTime(p.updatedAt)}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0 text-muted-foreground"
                      aria-label="Page actions"
                      disabled={exportingId === p.id}
                    >
                      {exportingId === p.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <MoreHorizontal className="h-4 w-4" />
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() =>
                        navigate({
                          to: "/projects/$projectId/pages/$pageId",
                          params: { projectId, pageId: p.id },
                        })
                      }
                    >
                      <FileText className="mr-2 h-4 w-4" /> Open
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleExportPagePdf(p.id)}>
                      <FileDown className="mr-2 h-4 w-4" /> Export to PDF
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openSharePage({ id: p.id, title: p.title })}>
                      <Share2 className="mr-2 h-4 w-4" /> Share
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleRenamePage(p.id, p.title)}>
                      <Pencil className="mr-2 h-4 w-4" /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleDuplicatePage(p.id)}>
                      <Copy className="mr-2 h-4 w-4" /> Duplicate
                    </DropdownMenuItem>
                    <MoveToFolderSubmenu
                      targets={folderTargets(allFolders, p.folderId)}
                      onMove={(folderId) => handleMove("page", p.id, folderId)}
                    />
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => handleDeletePage(p.id, p.title)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-4 w-4" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}

            {visibleFiles.map((doc) => (
              <div
                key={doc.id}
                className="group flex items-center justify-between gap-4 border-b border-border p-4 transition-colors last:border-b-0 hover:bg-muted/60"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Checkbox
                    checked={selectedFileIds.has(doc.id)}
                    onCheckedChange={() => toggleFileSelected(doc.id)}
                    aria-label={`Select ${doc.file_name}`}
                    className="shrink-0"
                  />
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                    <FileText className="h-5 w-5 text-primary" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-foreground">
                      {doc.file_name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground sm:hidden">
                      {fileTypeLabel(doc.mime_type, doc.file_name)} · Created{" "}
                      {relativeTime(doc.created_at)}
                    </p>
                    {q && doc.folder_id && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        In {folderPath(allFolders, doc.folder_id)}
                      </p>
                    )}
                  </div>
                </div>
                <span className="hidden w-28 shrink-0 text-xs text-muted-foreground transition-colors group-hover:text-foreground sm:inline">
                  {fileTypeLabel(doc.mime_type, doc.file_name)}
                </span>
                <span className="hidden w-36 shrink-0 text-xs text-muted-foreground sm:inline">
                  {relativeTime(doc.created_at)}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="hidden rounded-full bg-muted px-3 py-1.5 text-[10px] font-extrabold text-muted-foreground sm:inline-block">
                    {formatBytes(doc.size_bytes)}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground"
                        aria-label="Document actions"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {tree?.pdfBoxes &&
                        fileTypeLabel(doc.mime_type, doc.file_name) === "PDF document" &&
                        !isInvoiceFolder(allFolders.find((f) => f.id === doc.folder_id)?.name) && (
                          <DropdownMenuItem
                            disabled={!!pdf.busy}
                            onClick={() => void pdf.openFile(doc.id)}
                          >
                            <PenLine className="mr-2 h-4 w-4" /> Add boxes to sign
                          </DropdownMenuItem>
                        )}
                      <DropdownMenuItem onClick={() => void downloadDocument(doc)}>
                        <Download className="mr-2 h-4 w-4" /> Download
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void renameDocument(doc)}>
                        <Pencil className="mr-2 h-4 w-4" /> Rename
                      </DropdownMenuItem>
                      <MoveToFolderSubmenu
                        targets={folderTargets(allFolders, doc.folder_id)}
                        onMove={(folderId) => handleMove("file", doc.id, folderId)}
                      />
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => void deleteDocument(doc)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="mr-2 h-4 w-4" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      <Dialog open={sharePage !== null} onOpenChange={(open) => !open && setSharePage(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Share "{sharePage?.title}"</DialogTitle>
            <DialogDescription>
              Anyone with the link can view a read-only copy of this document.
            </DialogDescription>
          </DialogHeader>

          {shareLoading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      {shareRevoked ? "Link sharing off" : "Anyone with the link"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {shareRevoked
                        ? "Only you can see this document"
                        : "Viewers can read and download a PDF"}
                    </p>
                  </div>
                </div>
                {shareUpdating ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : (
                  <Switch checked={!shareRevoked} onCheckedChange={handleToggleShare} />
                )}
              </div>

              {!shareRevoked && shareToken && (
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={`${window.location.origin}/share/pages/${shareToken}`}
                    className="h-9 text-xs"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <Button size="sm" onClick={copyShareLink}>
                    <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
                  </Button>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { FileText, ClipboardList, Layers, Lock, Upload } from "lucide-react";
import { isInvoiceFolder } from "@everlumen/shared";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { markNewReport } from "@/features/projects/utils/new-report";
import { createProjectPage } from "@/lib/project-pages.functions";
import { ChoosePageTemplateDialog } from "@/features/projects/components/ChoosePageTemplateDialog";
import { UseTemplateDialog } from "@/features/projects/components/UseTemplateDialog";
import { NewReportDialog } from "@/features/projects/components/NewReportDialog";
import { useTemplateGate } from "@/features/projects/components/use-template-gate";

/**
 * The Create menu: a report or a document.
 *
 * A report is one entry here, and the New report window asks how to make it.
 *
 * This used to live only inside the Documents tab's "Create" dropdown, which
 * made generating a report something you had to navigate *into storage* to
 * find. Documents is where finished work is filed; generating it is a primary
 * project action, so the same menu is now mounted in the project header too.
 * Both entry points share this component so the two can never drift apart.
 *
 * No summaries: those are written from a walkthrough, on the walkthrough.
 */
export function GenerateDocumentMenu({
  projectId,
  projectName,
  folderId = null,
  trigger,
  align = "end",
  onCreated,
  scope = "all",
  folderName,
  onUploadPdf,
}: {
  projectId: string;
  /** Starts the name of a report made from here. */
  projectName?: string | null;
  /** Documents tab passes the open folder so generated files land there; the header uses the root. */
  folderId?: string | null;
  trigger: ReactNode;
  align?: "start" | "end";
  onCreated?: () => void;
  /**
   * Which kinds this trigger offers.
   *
   * The project header has "all". Documents makes documents.
   */
  scope?: "all" | "documents";
  /** The folder it lands in, when this belongs to one. */
  folderName?: string;
  /** Pick a PDF and put it in this folder. Left out where there is no upload. */
  onUploadPdf?: () => void;
}) {
  const navigate = useNavigate();
  const { locked: templatesLocked, promptUpgrade } = useTemplateGate();
  const [newReportOpen, setNewReportOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  /** Chosen template, waiting on the fill-in step before anything is created. */
  const [useTemplateId, setUseTemplateId] = useState<string | null>(null);

  const showReport = scope === "all";
  const invoices = isInvoiceFolder(folderName);

  const openPage = (pageId: string) => {
    onCreated?.();
    // Leaving it asks whether to save or discard it.
    markNewReport(pageId, "document");
    navigate({ to: "/projects/$projectId/pages/$pageId", params: { projectId, pageId } });
  };

  async function handleCreateBlank() {
    try {
      const res = await createProjectPage({ data: { projectId, folderId, template: "blank" } });
      sessionStorage.setItem(`everlumen:freshPage:${res.page.id}`, "1");
      openPage(res.page.id);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not create document");
    }
  }

  /*
   * Hands off to the fill-in step rather than creating the page here. Applying
   * on the click meant the merge fields nothing could resolve landed in the
   * document as raw `{{tokens}}`, to be hunted down in the rich text editor.
   */
  function handleUseTemplate(templateId: string) {
    setTemplatePickerOpen(false);
    setUseTemplateId(templateId);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-72">
          {showReport && (
            <>
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                Saved under Reports
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setNewReportOpen(true)}>
                <ClipboardList className="mr-2 h-4 w-4 text-primary" />
                <span>
                  <span className="block font-bold">New report</span>
                  <span className="block text-xs text-muted-foreground">
                    Write it yourself or have AI write it
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {folderName ? `Add to ${folderName}` : "Saved under Documents"}
          </DropdownMenuLabel>
          {onUploadPdf && (
            <DropdownMenuItem onClick={onUploadPdf}>
              <Upload className="mr-2 h-4 w-4" />
              <span>
                <span className="block font-bold">Upload a PDF</span>
                <span className="block text-xs text-muted-foreground">
                  {invoices
                    ? "The invoice from your billing app, to keep and share"
                    : "Your own file, with boxes to sign and fill in"}
                </span>
              </span>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={handleCreateBlank}>
            <FileText className="mr-2 h-4 w-4" />
            <span>
              <span className="block font-bold">Blank document</span>
              <span className="block text-xs text-muted-foreground">
                Opens the editor so you can start writing
              </span>
            </span>
          </DropdownMenuItem>
          {/*
            Badged rather than removed: the padlock is what tells a Starter
            account the library exists. Selecting it opens the upgrade prompt
            instead of the picker.
          */}
          <DropdownMenuItem
            onClick={(e) => {
              if (!templatesLocked) return setTemplatePickerOpen(true);
              e.preventDefault();
              promptUpgrade();
            }}
          >
            {templatesLocked ? (
              <Lock className="mr-2 h-4 w-4" />
            ) : (
              <Layers className="mr-2 h-4 w-4" />
            )}
            <span>
              <span className="flex items-center gap-1.5 font-bold">
                Use a template
                {templatesLocked && (
                  <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                    Pro
                  </Badge>
                )}
              </span>
              <span className="block text-xs text-muted-foreground">
                Contracts, invoices, timesheets and forms
              </span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {showReport && (
        <NewReportDialog
          open={newReportOpen}
          onOpenChange={setNewReportOpen}
          projectId={projectId}
          projectName={projectName}
          onCreated={onCreated}
        />
      )}

      <ChoosePageTemplateDialog
        open={templatePickerOpen}
        onOpenChange={setTemplatePickerOpen}
        projectId={projectId}
        onUse={handleUseTemplate}
      />

      <UseTemplateDialog
        templateId={useTemplateId}
        project={{ id: projectId, name: null }}
        folderId={folderId}
        onOpenChange={(o) => !o && setUseTemplateId(null)}
        onCreated={(_projectId, pageId) => {
          setUseTemplateId(null);
          openPage(pageId);
        }}
      />
    </>
  );
}

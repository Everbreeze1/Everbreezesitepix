import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { FileText, ClipboardList, Layers, Footprints, Lock } from "lucide-react";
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
import { createProjectPage } from "@/lib/project-pages.functions";
import { generateSummaryFromPhotos } from "@/lib/summaries.functions";
import { SelectPhotosForPageDialog } from "@/features/projects/components/SelectPhotosForPageDialog";
import { ChoosePageTemplateDialog } from "@/features/projects/components/ChoosePageTemplateDialog";
import { UseTemplateDialog } from "@/features/projects/components/UseTemplateDialog";
import { NewReportDialog } from "@/features/projects/components/NewReportDialog";
import { useTemplateGate } from "@/features/projects/components/use-template-gate";

/**
 * The Create menu: a report, a short AI summary, or a document.
 *
 * A report is one entry here, and the New report window asks how to make it.
 *
 * This used to live only inside the Documents tab's "Create" dropdown, which
 * made generating a summary something you had to navigate *into storage* to
 * find. Documents is where finished work is filed; generating it is a primary
 * project action, so the same menu is now mounted in the project header too.
 * Both entry points share this component so the two can never drift apart.
 *
 * Not everything here lands in Documents. A Summary is the AI's notes on a set
 * of photos - the same object a walkthrough produces, minus the walk - so it is
 * filed under Walkthroughs. The menu says so at the point of click rather than
 * surprising the user with a document that isn't in Documents.
 */
export function GenerateDocumentMenu({
  projectId,
  projectName,
  folderId = null,
  trigger,
  align = "end",
  photoIds,
  onCreated,
  scope = "all",
}: {
  projectId: string;
  /** Starts the name of a report made from here. */
  projectName?: string | null;
  /** Documents tab passes the open folder so generated files land there; the header uses the root. */
  folderId?: string | null;
  trigger: ReactNode;
  align?: "start" | "end";
  /**
   * Photos already chosen by the caller - the photo selection bar mounts this
   * menu, and its user has picked their photos before the menu even opens. The
   * picker still appears so they can see and adjust what will be read; it just
   * opens with their selection ticked instead of blank.
   */
  photoIds?: string[];
  onCreated?: () => void;
  /**
   * Which kinds this trigger offers.
   *
   * The project header has "all". Documents makes documents. "photos" is the
   * photo selection bar, whose own Report menu already starts reports.
   */
  scope?: "all" | "photos" | "documents";
}) {
  const navigate = useNavigate();
  const { locked: templatesLocked, promptUpgrade } = useTemplateGate();
  const [newReportOpen, setNewReportOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  /** Chosen template, waiting on the fill-in step before anything is created. */
  const [useTemplateId, setUseTemplateId] = useState<string | null>(null);
  const [summaryPickerOpen, setSummaryPickerOpen] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);

  const showReport = scope === "all";
  const showSummary = scope !== "documents";

  const openPage = (pageId: string) => {
    onCreated?.();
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

  /**
   * Summary lands in the Walkthroughs tab, so this navigates there rather than
   * to the page editor - `folderId` is meaningless for it.
   */
  async function handleGenerateSummary(photoIds: string[]) {
    setGeneratingSummary(true);
    try {
      const res = await generateSummaryFromPhotos({ data: { projectId, photoIds } });
      if (res.aiFailed) toast.warning("Saved without AI text", { description: res.aiFailed });
      else toast.success("Summary saved under Walkthroughs");
      setSummaryPickerOpen(false);
      onCreated?.();
      // Its own route now: a summary is not a walkthrough, and no longer opens
      // at one's URL under a tab titled "Walkthrough".
      navigate({ to: "/summaries/$summaryId", params: { summaryId: res.summary.id } });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not generate summary");
    } finally {
      setGeneratingSummary(false);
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
          {showSummary && (
            <>
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                Saved under Walkthroughs
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setSummaryPickerOpen(true)}>
                <Footprints className="mr-2 h-4 w-4 text-primary" />
                <span>
                  <span className="block font-bold">AI Summary</span>
                  <span className="block text-xs text-muted-foreground">
                    Short shareable brief from photos you already have
                  </span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Saved under Documents
          </DropdownMenuLabel>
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

      <SelectPhotosForPageDialog
        open={summaryPickerOpen}
        projectId={projectId}
        templateLabel="Summary"
        outputNoun="summary"
        generating={generatingSummary}
        initialSelected={photoIds}
        onCancel={() => setSummaryPickerOpen(false)}
        onGenerate={handleGenerateSummary}
      />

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

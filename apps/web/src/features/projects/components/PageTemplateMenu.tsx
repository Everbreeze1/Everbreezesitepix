import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Layers, LayoutTemplate, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { suggestedTemplateName } from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/hooks/use-confirm";
import { usePrompt } from "@/hooks/use-prompt";
import { nextCopyName } from "@/lib/duplicate-name";
import {
  listDocumentTemplates,
  savePageAsTemplate,
  updateTemplateFromPage,
  type DocumentTemplateSummary,
} from "@/lib/project-pages.functions";

/** The ••• menu on an open document: keep it as a template for later jobs. */
export function PageTemplateMenu({
  pageId,
  title,
  projectName,
  sourceTemplateId,
  flush,
}: {
  pageId: string;
  title: string;
  projectName: string | null | undefined;
  /** The document template this page was created from, if it was created from one. */
  sourceTemplateId: string | null;
  /** Write anything unsaved. False when it did not land. */
  flush: () => Promise<boolean>;
}) {
  const navigate = useNavigate();
  const prompt = usePrompt();
  const confirm = useConfirm();
  /**
   * The document library, read once the ··· menu is first opened.
   *
   * Two things need it and neither is worth a request on page load: naming a
   * new template without colliding with an existing one, and deciding whether
   * the template this page came from is one this team is allowed to update.
   */
  const [library, setLibrary] = useState<DocumentTemplateSummary[] | null>(null);

  /**
   * The library, cached for this page visit.
   *
   * A failed read resolves to an empty list rather than throwing: it only costs
   * the "Update template" item and a smarter default name, neither of which is
   * worth blocking the menu on.
   */
  const ensureLibrary = useCallback(async () => {
    if (library) return library;
    const templates = await listDocumentTemplates()
      .then((res) => res.templates)
      .catch(() => [] as DocumentTemplateSummary[]);
    setLibrary(templates);
    return templates;
  }, [library]);

  /**
   * The template this page came from, when it is one this team can write to.
   *
   * Examples are excluded: they are shared with every company, RLS rejects the
   * write, and the API refuses it - so offering the item would be offering a
   * button that cannot work.
   */
  const sourceTemplate = useMemo(
    () => library?.find((t) => t.id === sourceTemplateId && !t.isExample) ?? null,
    [library, sourceTemplateId],
  );

  async function handleSaveAsTemplate() {
    // Read fresh rather than from the menu's cache: the check below decides
    // whether somebody's template gets replaced.
    const templates = await listDocumentTemplates()
      .then((res) => res.templates)
      .catch(() => library ?? []);
    const mine = templates.filter((t) => !t.isExample);
    const source = templates.find((t) => t.id === sourceTemplateId) ?? null;
    const suggested = suggestedTemplateName({
      title,
      projectName,
      sourceName: source?.name,
    });
    const name = await prompt({
      title: "Save as a template",
      description:
        "Adds it to your company templates, without this job's photos and answers. Samples never change, and this document stays in its project either way.",
      label: "Template name",
      // Made from a company template: "Update that template" is the way to
      // change that one, so this offers a name of its own.
      defaultValue:
        source && !source.isExample
          ? nextCopyName(
              source.name,
              mine.map((t) => t.name),
            )
          : suggested,
    });
    if (!name?.trim()) return;
    const same = mine.find((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (
      same &&
      !(await confirm({
        title: `Replace "${same.name}"?`,
        description:
          "You already have a company template with this name. Replacing it keeps one template instead of two. Documents already made from it don't change.",
        confirmText: "Replace it",
      }))
    )
      return;
    try {
      // The template is built from the stored row, so anything still in the
      // autosave debounce would be missing from it.
      if (!(await flush())) {
        toast.error("Couldn't save your latest changes - template not created");
        return;
      }
      await savePageAsTemplate({ data: { pageId, name: name.trim(), replace: !!same } });
      // The cached list no longer holds every name, and the next save would
      // offer this one back as a default. Dropped rather than appended so the
      // reload also picks up whatever a teammate added meanwhile.
      setLibrary(null);
      // It lands in the document library - say so, and offer the route there.
      toast.success(`Saved "${name.trim()}" to your company templates`, {
        description: "The samples are unchanged.",
        action: {
          label: "Open Templates",
          onClick: () => void navigate({ to: "/templates", search: { tab: "documents" } }),
        },
      });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not save template");
    }
  }

  /**
   * Fold this document back into the template it came from.
   *
   * Confirmed first, and named in the confirmation: this rewrites something the
   * whole team starts new jobs from, which is a different weight of action to
   * anything else in this editor.
   */
  async function handleUpdateTemplate() {
    if (!sourceTemplate) return;
    if (
      !(await confirm({
        title: `Update "${sourceTemplate.name}"?`,
        description:
          "The template picks up this document's layout and wording. This job's photos, typed-in answers and merged-in details are stripped out first, and documents already created from it are untouched.",
        confirmText: "Update template",
      }))
    )
      return;
    try {
      // Built from the stored row, so anything still in the autosave debounce
      // would be missing from it - same reason as the PDF export.
      if (!(await flush())) {
        toast.error("Couldn't save your latest changes - template not updated");
        return;
      }
      await updateTemplateFromPage({ data: { pageId } });
      setLibrary(null);
      toast.success(`"${sourceTemplate.name}" updated`, {
        description: "Every new job that starts from it gets this version.",
        action: {
          label: "Open Templates",
          onClick: () => void navigate({ to: "/templates", search: { tab: "documents" } }),
        },
      });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update template");
    }
  }

  return (
    <DropdownMenu onOpenChange={(o) => o && void ensureLibrary()}>
      <DropdownMenuTrigger asChild>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="More actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        {/*
                  Both verbs, said plainly.

                  There used to be one, "Save as a New Template", and it reads
                  like the way to save this document - which it is not, the
                  document autosaves. So a crew that improved a template while
                  filling it in had no way to keep the improvement except adding
                  a second template beside the first, and a crew that merely
                  wanted to save their work added one by accident. Both are the
                  duplication the client reported.
                */}
        {sourceTemplate && (
          <>
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Made from {sourceTemplate.name}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={handleUpdateTemplate}>
              <Layers className="mr-2 h-4 w-4 text-primary" />
              <span>
                <span className="block font-bold">Update that template</span>
                <span className="block text-xs text-muted-foreground">
                  Improves the one you already have instead of adding another.
                </span>
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={handleSaveAsTemplate}>
          <LayoutTemplate className="mr-2 h-4 w-4" />
          <span>
            <span className="block font-bold">Save as a template</span>
            <span className="block text-xs text-muted-foreground">
              Goes in your company templates for future jobs. This document is already saved.
            </span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

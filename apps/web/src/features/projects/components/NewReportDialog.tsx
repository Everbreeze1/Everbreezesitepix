import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Camera,
  Check,
  FileText,
  Footprints,
  LayoutTemplate,
  Layers,
  Loader2,
  Lock,
  PenLine,
  Search,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/everlumen/client";
import { useAuth } from "@/hooks/use-auth";
import { clampPhotosPerPage, useProfile } from "@/hooks/use-profile";
import { useSubscription } from "@/hooks/use-subscription";
import { useCompanySetup } from "@/hooks/use-company-setup";
import { toast } from "sonner";
import {
  parseReportTemplateStructure,
  relativeTime,
  REPORT_STARTERS,
  reportTemplateList,
  type ReportTemplateChoice,
  type SavedReportTemplate,
} from "@everlumen/shared";
import { makeCategoryRank } from "@/lib/template-categories";
import {
  generateComprehensiveReport,
  generateProjectPage,
  listDocumentTemplates,
} from "@/lib/project-pages.functions";
import { markNewReport } from "@/features/projects/utils/new-report";
import { createReportFromWalkthrough } from "@/lib/walkthroughs.functions";
import { PhotosPerPagePicker } from "@/features/projects/components/PhotosPerPagePicker";
import { SelectPhotosForPageDialog } from "@/features/projects/components/SelectPhotosForPageDialog";
import { UseTemplateDialog } from "@/features/projects/components/UseTemplateDialog";
import { useTemplateGate } from "@/features/projects/components/use-template-gate";
import {
  ATTACHED_SECTION_TITLE,
  createBuiltReport,
  type AttachedReportPhoto,
  type BuiltReportStart,
} from "@/features/projects/components/create-built-report";
import { cn } from "@/lib/utils";

/** What the AI reads before it writes. */
type AiSource = "job" | "photos" | "walkthrough";

interface RecordedWalkthrough {
  id: string;
  title: string | null;
  created_at: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectId: string;
  projectName?: string | null;
  /** Photos already picked. They go into the report, or are what the AI reads. */
  attachPhotos?: AttachedReportPhoto[];
  onCreated?: () => void;
}

/**
 * The one way to start a report: write it yourself, or have AI draft it.
 *
 * There used to be six, spread over two tabs and the photo bar, and which one
 * you had used decided whether the report showed up in Reports at all. Every
 * New report button opens this.
 *
 * Templates are Pro and Team. Starter sees them locked and starts blank.
 */
export function NewReportDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  attachPhotos,
  onCreated,
}: Props) {
  const { user } = useAuth();
  const { profile } = useProfile();
  const navigate = useNavigate();
  const { isStarter, canUseAutoReports, autoReportsLimit, autoReportsRemaining, refresh } =
    useSubscription();
  const { locked: templatesLocked, promptUpgrade } = useTemplateGate();
  const { profile: company } = useCompanySetup();

  const attached = useMemo(() => attachPhotos ?? [], [attachPhotos]);
  const hasPhotos = attached.length > 0;

  const [templates, setTemplates] = useState<ReportTemplateChoice[]>([]);
  const [walkthroughs, setWalkthroughs] = useState<RecordedWalkthrough[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<AiSource>("job");
  const [walkthroughId, setWalkthroughId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [photosPerPage, setPhotosPerPage] = useState<1 | 2 | 3 | 4>(2);

  const savedDensity = clampPhotosPerPage(profile?.report_photos_per_page);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearch("");
    setSource(hasPhotos ? "photos" : "job");
    setWalkthroughId(null);
    setPhotosPerPage(savedDensity);
    setLoading(true);
    (async () => {
      const rank = makeCategoryRank(company.industry, company.trades);
      const [docs, saved, walks] = await Promise.all([
        listDocumentTemplates()
          .then((r) => r.templates)
          .catch(() => []),
        loadSavedTemplates().catch(() => []),
        loadWalkthroughs(projectId, user?.id).catch(() => []),
      ]);
      if (cancelled) return;
      setTemplates(
        reportTemplateList({
          documents: docs,
          saved,
          starters: REPORT_STARTERS,
          rank,
          withPhotos: hasPhotos,
        }),
      );
      setWalkthroughs(walks);
      setWalkthroughId(walks[0]?.id ?? null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // The company's trades only order the list, so they do not reload it.
  }, [open, projectId, user?.id, hasPhotos, savedDensity]);

  const query = search.trim().toLowerCase();
  const visible = query
    ? templates.filter((t) => `${t.name} ${t.group}`.toLowerCase().includes(query))
    : templates;

  function finish(to: "page" | "built", id: string, isNew = true) {
    // Its editor asks "save or discard" on the way out.
    if (isNew) markNewReport(id);
    setTemplateId(null);
    setPickingPhotos(false);
    onOpenChange(false);
    onCreated?.();
    if (to === "page")
      navigate({
        to: "/projects/$projectId/pages/$pageId",
        params: { projectId, pageId: id },
      });
    else
      navigate({
        to: "/projects/$projectId/reports/$reportId",
        params: { projectId, reportId: id },
      });
  }

  async function startBuilt(key: string, start: Omit<BuiltReportStart, "photos">) {
    if (!user || busy) return;
    setBusy(key);
    try {
      const { reportId, sectionsError } = await createBuiltReport(projectId, user.id, {
        ...start,
        photos: attached,
      });
      if (sectionsError)
        toast.warning(
          hasPhotos
            ? "Report created, but its sections and photos did not save"
            : "Report created, but its sections did not save",
          { description: sectionsError },
        );
      finish("built", reportId);
    } catch (e: any) {
      toast.error("Couldn't create report", { description: e?.message });
    } finally {
      setBusy(null);
    }
  }

  function pickTemplate(t: ReportTemplateChoice) {
    if (templatesLocked) return promptUpgrade();
    if (t.start.kind === "document") return setTemplateId(t.start.templateId);
    const { photosPerPage: density, subtitle, cover, sections } = t.start;
    void startBuilt(t.key, {
      title: titled(projectName, t.name),
      subtitle,
      photosPerPage: density ?? savedDensity,
      cover,
      sections,
    });
  }

  /** Every AI report ends the same way, whatever it read. */
  async function draft(run: () => Promise<{ to: "page" | "built"; id: string; isNew?: boolean }>) {
    setBusy("ai");
    try {
      const { to, id, isNew } = await run();
      void refresh();
      finish(to, id, isNew);
    } catch (e: any) {
      toast.error(e?.message ?? "Could not write the report");
    } finally {
      setBusy(null);
    }
  }

  function writeDraft() {
    if (source === "photos") return setPickingPhotos(true);
    if (source === "job")
      return void draft(async () => {
        const res = await generateComprehensiveReport({ data: { projectId } });
        if (res.aiFailed) toast.warning("Created without AI text", { description: res.aiFailed });
        else toast.success(`Report written from ${res.photoCount} photos`);
        return { to: "page", id: res.page.id };
      });
    if (!walkthroughId) return;
    void draft(async () => {
      const res = await createReportFromWalkthrough({
        data: { walkthroughId, photosPerPage: savedDensity },
      });
      if (!res.reportId) throw new Error("Could not write the report");
      if (res.alreadyExisted) toast.message("This walkthrough already has a report");
      return { to: "built", id: res.reportId, isNew: !res.alreadyExisted };
    });
  }

  const walkthroughsLocked = !canUseAutoReports;
  const usedUp = autoReportsLimit > 0 && autoReportsRemaining <= 0;
  const canDraft = !busy && !usedUp && (source !== "walkthrough" || !!walkthroughId);

  return (
    <>
      <Dialog
        open={open && !pickingPhotos && !templateId}
        onOpenChange={(v) => !busy && onOpenChange(v)}
      >
        <DialogContent className="max-h-[92vh] max-w-4xl gap-0 overflow-y-auto p-0">
          <DialogHeader className="px-6 pb-4 pt-6 text-left">
            <DialogTitle>New report</DialogTitle>
            <DialogDescription>
              How do you want to make it?
              {hasPhotos &&
                ` Your ${attached.length} selected photo${attached.length > 1 ? "s" : ""} will be used.`}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 px-6 pb-6 md:grid-cols-2">
            <section className="flex min-w-0 flex-col rounded-xl border border-border p-4">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <PenLine className="h-4 w-4 text-primary" /> Write it myself
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {hasPhotos
                  ? `Start blank or from a template. Your photos go in under "${ATTACHED_SECTION_TITLE}".`
                  : "Start blank or from a report template. The job's name, address and client are filled in."}
              </p>

              <div className="mt-3">
                <Choice
                  icon={<FileText className="h-4 w-4" />}
                  title="Blank report"
                  busy={busy === "blank"}
                  disabled={!!busy}
                  onClick={() =>
                    void startBuilt("blank", {
                      title: titled(projectName, "Report"),
                      photosPerPage: savedDensity,
                      sections: [],
                    })
                  }
                />
              </div>

              <div className="relative mt-3">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find a report template"
                  aria-label="Find a report template"
                  className="h-9 pl-8"
                />
              </div>

              <div className="mt-2 max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
                {loading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : visible.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No report templates match.
                  </p>
                ) : (
                  visible.map((t, i) => (
                    <div key={t.key}>
                      {t.group !== visible[i - 1]?.group && (
                        <p className="pb-1 pt-2 text-[11px] font-semibold text-muted-foreground">
                          {t.group}
                        </p>
                      )}
                      <Choice
                        icon={<LayoutTemplate className="h-4 w-4" />}
                        title={t.name}
                        locked={templatesLocked}
                        busy={busy === t.key}
                        disabled={!!busy}
                        onClick={() => pickTemplate(t)}
                      />
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="flex min-w-0 flex-col rounded-xl border border-border p-4">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Sparkles className="h-4 w-4 text-primary" /> Write it for me
                <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                  AI
                </Badge>
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                AI writes the first draft, you check and edit it. What should it read?
              </p>

              <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="What AI should read">
                <Choice
                  radio
                  icon={<Layers className="h-4 w-4" />}
                  title="The whole job"
                  detail="Every photo, label and note on this project"
                  active={source === "job"}
                  disabled={!!busy}
                  onClick={() => setSource("job")}
                />
                <Choice
                  radio
                  icon={<Camera className="h-4 w-4" />}
                  title="Photos I pick"
                  detail={hasPhotos ? "The photos you selected, to check first" : "Up to 50 photos"}
                  active={source === "photos"}
                  disabled={!!busy}
                  onClick={() => setSource("photos")}
                />
                <Choice
                  radio
                  icon={<Footprints className="h-4 w-4" />}
                  title="A walkthrough"
                  detail={
                    !walkthroughsLocked && !loading && walkthroughs.length === 0
                      ? "You have not recorded one on this job yet"
                      : "What you said and the photos you took"
                  }
                  locked={walkthroughsLocked}
                  active={source === "walkthrough"}
                  disabled={!!busy || (!walkthroughsLocked && walkthroughs.length === 0)}
                  onClick={() =>
                    walkthroughsLocked
                      ? toast.message("Walkthroughs are on Pro and Team", {
                          action: {
                            label: "See plans",
                            onClick: () => navigate({ to: "/pricing" }),
                          },
                        })
                      : setSource("walkthrough")
                  }
                />
              </div>

              {source === "walkthrough" && walkthroughs.length > 0 && (
                <label className="mt-3 block text-xs font-semibold text-muted-foreground">
                  Which walkthrough
                  <select
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                    value={walkthroughId ?? ""}
                    onChange={(e) => setWalkthroughId(e.target.value)}
                  >
                    {walkthroughs.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title || "Walkthrough"} · {relativeTime(w.created_at)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button onClick={writeDraft} disabled={!canDraft}>
                  {busy === "ai" ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1.5 h-4 w-4" />
                  )}
                  {busy === "ai"
                    ? "Writing…"
                    : source === "photos"
                      ? "Choose photos"
                      : "Write the draft"}
                </Button>
                {(isStarter || usedUp) && Number.isFinite(autoReportsLimit) && (
                  <span className="text-xs text-muted-foreground">
                    {autoReportsRemaining} of {autoReportsLimit} AI reports left this month
                  </span>
                )}
              </div>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      <SelectPhotosForPageDialog
        open={open && pickingPhotos}
        projectId={projectId}
        templateLabel="Your report"
        outputNoun="report"
        generating={busy === "ai"}
        initialSelected={attached.map((p) => p.id)}
        options={
          <PhotosPerPagePicker
            label="Photos per page"
            hint={false}
            value={photosPerPage}
            onChange={setPhotosPerPage}
          />
        }
        onCancel={() => setPickingPhotos(false)}
        onGenerate={(photoIds) =>
          void draft(async () => {
            const res = await generateProjectPage({
              data: { projectId, folderId: null, template: "report", photoIds, photosPerPage },
            });
            if (res.aiFailed)
              toast.warning("Created without AI text", { description: res.aiFailed });
            else toast.success("Report written");
            return { to: "page", id: res.page.id };
          })
        }
      />

      <UseTemplateDialog
        templateId={open ? templateId : null}
        project={{ id: projectId, name: null }}
        noun="report"
        onOpenChange={(o) => !o && setTemplateId(null)}
        onCreated={(_projectId, pageId) => finish("page", pageId)}
      />
    </>
  );
}

function titled(projectName: string | null | undefined, name: string): string {
  return projectName ? `${projectName} - ${name}` : name;
}

/** Report layouts the company wrote in Templates > Reports. */
async function loadSavedTemplates(): Promise<SavedReportTemplate[]> {
  const { data } = await (supabase as any)
    .from("report_templates")
    .select("id, name, subtitle, sections, archived")
    .order("updated_at", { ascending: false });
  return ((data as any[]) ?? [])
    .filter((r) => !r.archived)
    .map((r) => {
      const parsed = parseReportTemplateStructure(r.sections);
      return {
        id: r.id as string,
        name: (r.name as string) ?? "Untitled template",
        subtitle: (r.subtitle as string | null) ?? null,
        sections: parsed.items.map((i) => ({ title: i.heading, body: i.body ?? "" })),
        photosPerPage: parsed.photosPerPage ?? null,
      };
    })
    .filter((t) => t.sections.length > 0);
}

/** Only your own: the server writes a report for the person who recorded it. */
async function loadWalkthroughs(
  projectId: string,
  userId: string | undefined,
): Promise<RecordedWalkthrough[]> {
  if (!userId) return [];
  const { data } = await (supabase as any)
    .from("walkthroughs")
    .select("id, title, created_at, source")
    .eq("project_id", projectId)
    .eq("created_by", userId)
    .order("created_at", { ascending: false });
  return ((data as any[]) ?? []).filter((w) => w.source !== "summary");
}

function Choice({
  icon,
  title,
  detail,
  active,
  locked,
  busy,
  disabled,
  radio,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail?: string;
  active?: boolean;
  locked?: boolean;
  busy?: boolean;
  disabled?: boolean;
  radio?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={radio ? "radio" : undefined}
      aria-checked={radio ? !!active : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
        active ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
      )}
    >
      <span className="shrink-0 text-primary">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </span>
      {locked ? (
        <Badge variant="secondary" className="h-5 shrink-0 gap-1 px-1.5 text-[10px]">
          <Lock className="h-3 w-3" /> Pro
        </Badge>
      ) : active ? (
        <Check className="h-4 w-4 shrink-0 text-primary" />
      ) : null}
    </button>
  );
}

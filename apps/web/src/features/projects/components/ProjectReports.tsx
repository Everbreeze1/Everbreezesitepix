import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ClipboardList, Plus, FileSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { SURFACE_CARD } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import {
  builtReportMaking,
  relativeTime,
  REPORT_MAKING_LABEL,
  titleWithinProject,
  type ReportMaking,
} from "@everlumen/shared";
import { BlueprintItemBadge } from "./BlueprintItemBadge";
import type { ItemOrigin } from "@/hooks/use-project-blueprint-origin";
import { NewReportDialog } from "@/features/projects/components/NewReportDialog";
import type { DocumentTreePage } from "@/lib/project-pages.functions";

/** A report from the report builder: written by hand, or from a walkthrough. */
export interface BuiltReportRow {
  id: string;
  title: string;
  summary: string | null;
  updated_at: string;
}

/**
 * Every report on the job, newest first, each marked with how it was made.
 *
 * Reports are stored two ways, and this tab used to list only one of them, so
 * the ones built by hand and the ones a walkthrough wrote went missing from
 * the website. AI Summaries stay under Walkthroughs and the Daily Log stays in
 * the Capture flow: neither is a report.
 *
 * Deliberately not a copy of ProjectDocuments. A report is finished output you
 * open and send; it is never filed into a folder.
 */
export function ProjectReports({
  projectId,
  projectName,
  pages,
  built,
  loading,
  onChanged,
  originOf,
}: {
  projectId: string;
  projectName: string;
  /** Pages the server classified into the report bucket - see page-filing.ts. */
  pages: DocumentTreePage[];
  built: BuiltReportRow[];
  loading?: boolean;
  onChanged?: () => void;
  /** Recorded blueprint origin for one row, by its own id. */
  originOf?: (itemId: string, sourceTemplateId?: string | null) => ItemOrigin;
}) {
  const [creating, setCreating] = useState(false);
  const rows = useMemo(
    () =>
      [
        ...pages.map((p) => ({
          id: p.id,
          title: p.title,
          at: p.updatedAt,
          making: p.making,
          to: "/projects/$projectId/pages/$pageId",
          params: { projectId, pageId: p.id } as Record<string, string>,
        })),
        ...built.map((r) => ({
          id: r.id,
          title: r.title,
          at: r.updated_at,
          making: builtReportMaking(r.summary) as ReportMaking | undefined,
          to: "/projects/$projectId/reports/$reportId",
          params: { projectId, reportId: r.id } as Record<string, string>,
        })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1)),
    [pages, built, projectId],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight">Reports</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Every report for this job, written by hand or by AI.
          </p>
        </div>
        <Button size="sm" className="rounded-lg" onClick={() => setCreating(true)}>
          <Plus className="mr-1.5 h-4 w-4" />
          New report
        </Button>
      </div>

      {loading && rows.length === 0 ? (
        <div className={cn(SURFACE_CARD, "p-10 text-center text-sm text-muted-foreground")}>
          Loading reports…
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={FileSearch}
          title="No reports yet"
          description="Write one yourself from a template, or have AI write the first draft from your photos."
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              New report
            </Button>
          }
        />
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => {
            return (
              <li key={r.id}>
                <Link
                  to={r.to}
                  params={r.params as never}
                  className={cn(
                    SURFACE_CARD,
                    "flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:border-primary/30",
                  )}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600">
                    <ClipboardList className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">
                      {titleWithinProject(r.title, projectName)}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {relativeTime(r.at)}
                    </span>
                  </span>
                  {/* Which project template put this report here, if any. */}
                  <span className="flex shrink-0 items-center gap-2">
                    <BlueprintItemBadge origin={originOf?.(r.id)} />
                    {r.making && (
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          r.making === "hand"
                            ? "bg-muted text-muted-foreground"
                            : "bg-primary/10 text-primary",
                        )}
                      >
                        {REPORT_MAKING_LABEL[r.making]}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <NewReportDialog
        open={creating}
        onOpenChange={setCreating}
        projectId={projectId}
        projectName={projectName}
        onCreated={onChanged}
      />
    </div>
  );
}

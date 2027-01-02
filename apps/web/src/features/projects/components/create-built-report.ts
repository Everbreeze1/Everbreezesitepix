import { supabase } from "@/integrations/everlumen/client";
import { sanitizeCaption, type ReportStarter } from "@everlumen/shared";

/** A photo the caller wants filed into the report it is about to create. */
export interface AttachedReportPhoto {
  id: string;
  caption?: string | null;
}

/** Heading the attached photos are filed under. Renameable in the builder. */
export const ATTACHED_SECTION_TITLE = "Photos";

export interface BuiltReportStart {
  title: string;
  subtitle?: string | null;
  photosPerPage: 1 | 2 | 3 | 4;
  /** Leave out for the full cover. */
  cover?: ReportStarter["cover"];
  sections: Array<{ title: string; body: string }>;
  photos: AttachedReportPhoto[];
}

/**
 * Create a hand-written report and its first sections.
 *
 * Attached photos land in one section after whatever the template brings; the
 * PDF paginates that section at `photos_per_page`, so nothing is chunked here.
 *
 * A failed section insert leaves a usable, empty report, so it comes back as
 * `sectionsError` rather than being thrown.
 */
export async function createBuiltReport(
  projectId: string,
  userId: string,
  start: BuiltReportStart,
): Promise<{ reportId: string; sectionsError: string | null }> {
  const { data, error } = await (supabase as any)
    .from("project_reports")
    .insert({
      project_id: projectId,
      created_by: userId,
      title: start.title,
      subtitle: start.subtitle?.trim() || null,
      summary: null,
      photo_ids: [],
      include_project_info: true,
      allow_download: true,
      photos_per_page: start.photosPerPage,
      cover_enabled: start.cover?.enabled ?? true,
      cover_show_project_name: start.cover?.showProjectName ?? true,
      cover_show_address: start.cover?.showAddress ?? true,
      cover_show_date: start.cover?.showDate ?? true,
      cover_show_author: start.cover?.showAuthor ?? true,
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("Could not create report");
  const reportId = data.id as string;

  const sections = start.sections.map((s) => ({
    ...s,
    photos: [] as Array<{ photo_id: string; caption: string }>,
  }));
  if (start.photos.length) {
    sections.push({
      title: ATTACHED_SECTION_TITLE,
      body: "",
      photos: start.photos.map((p) => ({
        photo_id: p.id,
        caption: sanitizeCaption(p.caption ?? null),
      })),
    });
  }
  if (!sections.length) return { reportId, sectionsError: null };

  const { error: secErr } = await (supabase as any)
    .from("project_report_sections")
    .insert(sections.map((s, i) => ({ report_id: reportId, position: i, ...s })));
  return { reportId, sectionsError: secErr?.message ?? null };
}

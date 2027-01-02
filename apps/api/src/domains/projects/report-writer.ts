import {
  consolidateReportSections,
  MAX_AUTO_REPORT_PHOTO_SECTIONS,
  normalizeDashesTrimmed,
} from "@everlumen/shared";

/**
 * From what the AI drafted to a report you can open and edit.
 *
 * Every AI report is the same document: a title page, an Introduction, a few
 * sections holding photos, a Conclusion. What differs is only what the AI read
 * (the whole job, picked photos or a walkthrough), so the steps after the
 * draft live here once.
 */

export interface AiReportSection {
  title: string;
  body: string;
  photo_indices: number[];
}

export interface AiReportShape {
  title: string;
  subtitle: string;
  introduction: string;
  sections: AiReportSection[];
  conclusion: string;
}

export type PhotosPerPage = 1 | 2 | 3 | 4;

/** A photo the draft may place, by its position in the list the AI was given. */
export interface ReportPhoto {
  photo_id: string;
  caption: string;
}

/** The model's answer, checked. Null when it is not a report. */
export function parseAiReport(
  raw: string,
  photoCount: number,
  fallbackTitle: string,
): AiReportShape | null {
  let parsed: any;
  try {
    parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.sections)) return null;
  /*
   * Every string the model returns is folded through `normalizeDashesTrimmed`
   * here, at the one point model output becomes our data. Models write long
   * dashes by reflex, and this text is stored verbatim.
   */
  return {
    title: normalizeDashesTrimmed(parsed.title) || fallbackTitle,
    subtitle: normalizeDashesTrimmed(parsed.subtitle),
    introduction: normalizeDashesTrimmed(parsed.introduction),
    sections: parsed.sections.map((s: any) => ({
      title: normalizeDashesTrimmed(s?.title) || "Section",
      body: normalizeDashesTrimmed(s?.body),
      photo_indices: Array.isArray(s?.photo_indices)
        ? s.photo_indices.filter((n: any) => Number.isInteger(n) && n >= 0 && n < photoCount)
        : [],
    })),
    conclusion: normalizeDashesTrimmed(parsed.conclusion),
  };
}

/**
 * How many sections may carry photos.
 *
 * The report gives each section its own page and then batches its photos, so a
 * section holding one photo is a page holding one photo whatever density was
 * chosen. The model is told this number and `reportSections` enforces it.
 */
export function photoSectionBudget(
  photoCount: number,
  photosPerPage: PhotosPerPage,
  cap = MAX_AUTO_REPORT_PHOTO_SECTIONS,
): number {
  return Math.max(1, Math.min(cap, Math.ceil(photoCount / photosPerPage)));
}

/** The draft as report sections. Every photo is placed exactly once. */
export function reportSections(
  ai: AiReportShape,
  photos: ReportPhoto[],
  opts: { photosPerPage: PhotosPerPage; maxPhotoSections: number },
): Array<{ title: string; body: string; photos: ReportPhoto[] }> {
  const used = new Set<number>();
  const sections: Array<{ title: string; body: string; photos: ReportPhoto[] }> = [];

  if (ai.introduction?.trim()) {
    sections.push({ title: "Introduction", body: ai.introduction, photos: [] });
  }
  for (const s of ai.sections) {
    const placed: ReportPhoto[] = [];
    for (const i of s.photo_indices) {
      if (used.has(i)) continue;
      used.add(i);
      placed.push(photos[i]);
    }
    if (!placed.length && !s.body.trim()) continue;
    sections.push({ title: s.title, body: s.body, photos: placed });
  }
  const leftover = photos.filter((_, i) => !used.has(i));
  if (leftover.length) {
    sections.push({
      title: sections.some((s) => s.photos.length) ? "Additional photos" : "Photos",
      body: "",
      photos: leftover,
    });
  }

  // Before the Conclusion goes on, so the closing prose is never merged into.
  const out = consolidateReportSections(sections, opts);
  if (ai.conclusion?.trim()) {
    out.push({ title: "Conclusion", body: ai.conclusion, photos: [] });
  }
  return out;
}

/** Store the report with its title page on, and its sections. */
export async function insertAiReport(
  client: any,
  args: {
    projectId: string;
    userId: string;
    title: string;
    subtitle: string;
    /** Hidden note of what wrote it, such as `wid:<walkthrough id>` or `ai:job`. */
    marker: string;
    photos: ReportPhoto[];
    photosPerPage: PhotosPerPage;
    sections: Array<{ title: string; body: string; photos: ReportPhoto[] }>;
  },
): Promise<string> {
  const { data: inserted, error } = await client
    .from("project_reports")
    .insert({
      project_id: args.projectId,
      created_by: args.userId,
      title: args.title,
      summary: `${args.subtitle || ""}\n\n<!-- ${args.marker} -->`.trim(),
      photo_ids: args.photos.map((p) => p.photo_id),
      include_project_info: true,
      allow_download: true,
      photos_per_page: args.photosPerPage,
      cover_enabled: true,
      cover_show_project_name: true,
      cover_show_address: true,
      cover_show_date: true,
      cover_show_author: true,
      cover_photo_ids: args.photos.slice(0, 3).map((p) => p.photo_id),
    })
    .select("id")
    .single();
  if (error || !inserted) throw new Error(error?.message ?? "Failed to create report");
  const reportId = inserted.id as string;

  if (args.sections.length) {
    const { error: secErr } = await client.from("project_report_sections").insert(
      args.sections.map((s, i) => ({
        report_id: reportId,
        position: i,
        title: s.title,
        body: s.body,
        photos: s.photos,
      })),
    );
    if (secErr) {
      // An empty report would look finished and still cost one of the month's.
      await client.from("project_reports").delete().eq("id", reportId);
      throw new Error(secErr.message);
    }
  }
  return reportId;
}

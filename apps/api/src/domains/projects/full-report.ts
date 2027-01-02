import { z } from "zod";
import { cleanCaption, normalizeDashesTrimmed } from "@everlumen/shared";
import type { AuthedContext } from "../../lib/user-context";
import { chatCompleteJson, WORK_VOICE_RULES } from "../ai/service";
import { releaseAutoReport, reserveAutoReport } from "../walkthroughs/auto-report-quota";
import {
  digestPhotos,
  flattenHeadings,
  longDate,
  readJobMaterial,
  summaryProse,
} from "./comprehensive-report";
import { existingPageTitles, projectDocumentTitle, uniqueDocumentTitle } from "./page-title";
import {
  insertAiReport,
  parseAiReport,
  photoSectionBudget,
  reportSections,
  type AiReportShape,
  type PhotosPerPage,
} from "./report-writer";

/**
 * The AI report, from the whole job or from picked photos.
 *
 * The same document a walkthrough report is: title page, Introduction, sections
 * holding photos, Conclusion, all of it editable in the report builder. These
 * two used to come out as a different kind of page each, and which one you got
 * depended on what the AI had read.
 */
export const fullReportInputSchema = z.object({
  projectId: z.string().uuid(),
  /** Leave out to read the whole job. */
  photoIds: z.array(z.string().uuid()).min(1).max(50).optional(),
  photosPerPage: z.number().int().min(1).max(4).optional(),
});

/** A whole job covers more ground than one visit, so it may have more sections. */
const MAX_JOB_PHOTO_SECTIONS = 6;
const MAX_NOTE_CHARS = 400;

const FULL_REPORT_SYSTEM =
  "You are Everlumen AI writing a formal, client-facing REPORT on work at a job site. " +
  "You output only valid JSON that matches the requested schema, never commentary outside the JSON. " +
  "You cannot see the photographs: you have only the notes, labels and dates given. " +
  WORK_VOICE_RULES +
  " STYLE RULES: neutral, factual, professional prose. Never call anything 'critical', a 'code violation' or a " +
  "'safety hazard' unless a note uses those words. Never invent defects, findings, recommendations, risks or next " +
  "steps. Do not recite photo counts or label counts. Say less rather than padding. " +
  "Never write an em dash; use a comma, a colon or a plain hyphen.";

export interface FullReportPromptPhoto {
  note: string;
  phase: string | null;
  tags: string[];
  takenAt: string | null;
}

export function buildFullReportPrompt(args: {
  source: "job" | "photos";
  projectName: string | null;
  address: string;
  clientName: string | null;
  period: string;
  /** The work ran over more than one day, so each item needs its date. */
  severalDays: boolean;
  photos: FullReportPromptPhoto[];
  writeUps: string[];
  photosPerPage: PhotosPerPage;
  maxPhotoSections: number;
}): string {
  const lines = args.photos
    .map((p, i) => {
      const phase = (p.phase ?? "").trim().toLowerCase();
      return [
        `- Photo index ${i}`,
        longDate(p.takenAt),
        phase && phase !== "untagged" ? `[${phase}]` : "",
        p.tags.length ? `labels: ${p.tags.join(", ")}` : "",
        p.note ? `note: ${p.note}` : "no note",
      ]
        .filter(Boolean)
        .join(" - ");
    })
    .join("\n");

  return `Write the report for ${args.source === "job" ? "this whole job" : "the work shown in these selected photos"}.

Project: ${args.projectName ?? "(unnamed)"}
${args.address ? `Address: ${args.address}\n` : ""}${args.clientName ? `Client: ${args.clientName}\n` : ""}${args.period ? `Dates on site: ${args.period}\n` : ""}
STRUCTURE (this decides how the pages are laid out, follow it exactly):
- At most ${args.maxPhotoSections} section(s). Group by area, system, trade or stage of the work. Never one section per photo.
- Every section carries at least ${Math.min(args.photos.length, args.photosPerPage)} photo(s), unless there are not that many left.
- Headings are short noun phrases, such as "Condenser replacement" or "Interior, second floor". Not sentences.
- Section bodies: short prose, or tight bullets (<ul><li>) naming a component and what was done to it. ${args.severalDays ? "Add the date where one is given." : "All of it was on one day, so the introduction gives the date and nothing else repeats it."} Do not describe the photos one by one: each prints with its own note under it.
- Put a photo in a section only when its note, labels or stage show that it belongs there. Leave the rest out of every section: they are added at the end as further photos.

OUTPUT:
- Body fields are safe HTML using only <p>, <br/>, <strong>, <em>, <ul>, <ol>, <li>, <h3>.
- Each photo index (0..${Math.max(0, args.photos.length - 1)}) appears in at most one section.

Return JSON:
{
  "title": "short report title naming the work and the place, no date",
  "subtitle": "one short sentence",
  "introduction": "<p>2-4 sentences: what work was carried out, on what, and when</p>",
  "sections": [{ "title": "Heading", "body": "<p>...</p>", "photo_indices": [0, 1] }],
  "conclusion": "<p>3-6 sentences restating what was completed and naming the components, plus any next steps the notes state</p>"
}

Photos, oldest first, with what was noted on site:
${lines}
${
  args.writeUps.length
    ? `
Write-ups of the walkthroughs on this job. SOURCE MATERIAL: take the work, the components and the dates from them. Never reproduce one, never give a visit its own section, and never refer the reader to one.
${args.writeUps.join("\n\n")}
`
    : ""
}`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The half of "who it is for" that the title page has nowhere to put. */
function detailsHtml(rows: Array<[string, string | null | undefined]>): string {
  const lines = rows
    .filter(([, v]) => (v ?? "").trim())
    .map(([label, v]) => `<strong>${label}:</strong> ${escapeHtml(v!.trim())}`);
  return lines.length ? `<p>${lines.join("<br/>")}</p>` : "";
}

const NO_WORK =
  /The (?:field |available )?notes(?: on file)? do not describe (?:the |any )?(?:specific )?work[^.<]*\.\s*/gi;

/**
 * "The notes on file do not describe the work performed", kept once and only in
 * a report that says nothing else. The prompt asks for that; see no-work-line.
 */
export function tidyNoWork(ai: AiReportShape): AiReportShape {
  const clean = (html: string) =>
    html
      .replace(NO_WORK, "")
      .replace(/<(p|li|h3)>\s*<\/\1>/g, "")
      .replace(/<(ul|ol)>\s*<\/\1>/g, "");
  const out = {
    ...ai,
    introduction: clean(ai.introduction),
    sections: ai.sections.map((s) => ({ ...s, body: clean(s.body) })),
    conclusion: clean(ai.conclusion),
  };
  const prose = [out.introduction, ...out.sections.map((s) => s.body), out.conclusion].join("");
  if (!/[a-z0-9]/i.test(prose.replace(/<[^>]*>/g, ""))) {
    out.introduction = "<p>The notes on file do not describe the work performed.</p>";
  }
  return out;
}

async function spokenNotes(ctx: AuthedContext, photoIds: string[]): Promise<Map<string, string>> {
  const { data } = await (ctx.supabase as any)
    .from("walkthrough_photos")
    .select("photo_id, spoken_note")
    .in("photo_id", photoIds);
  const out = new Map<string, string>();
  for (const row of (data as any[]) ?? []) {
    const note = String(row.spoken_note ?? "").trim();
    if (note) out.set(row.photo_id, note);
  }
  return out;
}

async function takenTitles(ctx: AuthedContext, projectId: string): Promise<string[]> {
  const [pages, { data }] = await Promise.all([
    existingPageTitles(ctx, projectId),
    (ctx.supabase as any).from("project_reports").select("title").eq("project_id", projectId),
  ]);
  return [...pages, ...((data as { title: string }[]) ?? []).map((r) => r.title)];
}

export async function generateFullReportService(
  ctx: AuthedContext,
  data: z.infer<typeof fullReportInputSchema>,
) {
  const source = data.photoIds ? "photos" : "job";
  const material = await readJobMaterial(ctx, data.projectId, data.photoIds);
  const { project, address } = material;

  const spoken = await spokenNotes(
    ctx,
    material.photos.map((p) => p.id),
  );
  const noted = material.photos.map((p) => ({
    ...p,
    note: normalizeDashesTrimmed(cleanCaption(p.caption) || spoken.get(p.id) || ""),
  }));
  const photos = noted.map((p) => ({ photo_id: p.id, caption: p.note }));

  const { data: profile } = await (ctx.supabase as any)
    .from("profiles")
    .select("*")
    .eq("id", ctx.userId)
    .maybeSingle();
  const photosPerPage = Math.min(
    4,
    Math.max(
      1,
      Math.round(Number(data.photosPerPage ?? profile?.report_photos_per_page ?? 2) || 2),
    ),
  ) as PhotosPerPage;
  const maxPhotoSections = photoSectionBudget(
    photos.length,
    photosPerPage,
    source === "job" ? MAX_JOB_PHOTO_SECTIONS : undefined,
  );

  const digest = digestPhotos(material.photos);
  const first = longDate(digest.firstAt);
  const last = longDate(digest.lastAt);
  const period = first && last && first !== last ? `${first} to ${last}` : first;
  const plainTitle = projectDocumentTitle(project.name, "Report");

  // Counted before the model is asked, and handed back below if it fails.
  const { reservationId } = await reserveAutoReport(
    ctx.supabase,
    null,
    ctx.userId,
    source === "job" ? "project" : "photos",
  );

  let ai: AiReportShape | null = null;
  let aiFailed: string | null = null;
  try {
    const { text } = await chatCompleteJson(
      FULL_REPORT_SYSTEM,
      [
        {
          role: "user",
          content: buildFullReportPrompt({
            source,
            projectName: project.name ?? null,
            address,
            clientName: project.client_name ?? null,
            period,
            severalDays: digest.days > 1,
            photos: noted.map((p) => ({ ...p, note: p.note.slice(0, MAX_NOTE_CHARS) })),
            writeUps: material.writeUps.map((w) => {
              const when = longDate(w.documentedAt);
              return `${when ? `${when}:\n` : ""}${flattenHeadings(summaryProse(w.markdown))}`;
            }),
            photosPerPage,
            maxPhotoSections,
          }),
        },
      ],
      "fullReport",
    );
    ai = parseAiReport(text, photos.length, plainTitle);
    if (!ai) throw new Error("The AI's answer could not be read");
  } catch (e: any) {
    await releaseAutoReport(reservationId);
    if (e?.status === 403) throw e;
    aiFailed = e?.message ?? "AI unavailable";
    console.error("[full-report] AI draft failed", { message: aiFailed });
  }

  const draft = ai
    ? tidyNoWork(ai)
    : { title: plainTitle, subtitle: "", introduction: "", sections: [], conclusion: "" };
  const introduction =
    detailsHtml([
      ["Client", project.client_name],
      ["Contact", project.client_contact],
      ["Job number", project.project_number],
      ["Dates on site", period],
    ]) + draft.introduction;

  let reportId: string;
  try {
    reportId = await insertAiReport(ctx.supabase, {
      projectId: data.projectId,
      userId: ctx.userId,
      title: uniqueDocumentTitle(draft.title.slice(0, 180), await takenTitles(ctx, data.projectId)),
      subtitle: draft.subtitle,
      marker: `ai:${source}`,
      photos,
      photosPerPage,
      sections: reportSections({ ...draft, introduction }, photos, {
        photosPerPage,
        maxPhotoSections,
      }),
    });
  } catch (e) {
    if (ai) await releaseAutoReport(reservationId);
    throw e;
  }

  return { reportId, aiFailed, photoCount: photos.length };
}

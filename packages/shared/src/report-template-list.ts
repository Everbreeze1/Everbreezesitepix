import type { ReportStarter } from "./report-starters";
import type { TemplateFiling } from "./template-filing";
import { COMPANY_TEMPLATES } from "./template-library";

/** A document template, as much of it as the list needs. */
interface DocumentTemplateRow {
  id: string;
  name: string;
  category: string | null;
  isExample: boolean;
  /** Absent from an older API, where nearly everything was a report. */
  filesUnder?: TemplateFiling;
}

/** A report layout the company wrote in Templates > Reports. */
export interface SavedReportTemplate {
  id: string;
  name: string;
  subtitle: string | null;
  sections: Array<{ title: string; body: string }>;
  /** Null when the template has not chosen one. */
  photosPerPage: 1 | 2 | 3 | 4 | null;
}

export interface ReportTemplateChoice {
  key: string;
  name: string;
  /** Heading it is listed under: the company's own, or the sample's trade. */
  group: string;
  start:
    | { kind: "document"; templateId: string }
    | {
        kind: "built";
        subtitle: string | null;
        photosPerPage: 1 | 2 | 3 | 4 | null;
        cover?: ReportStarter["cover"];
        sections: Array<{ title: string; body: string }>;
      };
}

/**
 * Every template a report can start from, as one list.
 *
 * They are stored in three places for reasons nobody choosing one cares about:
 * documents that file under Reports, layouts saved by the company, and the
 * built-in starters. The company's own come first, then samples by trade with
 * the company's trade leading. Where a starter and a sample document share a
 * name, the document is the one kept, since it fills in the job's details.
 *
 * The website and the app both show this list.
 *
 * With photos already picked, documents are left out: they have no place to
 * put the photos.
 */
export function reportTemplateList({
  documents,
  saved,
  starters,
  rank,
  withPhotos,
}: {
  documents: readonly DocumentTemplateRow[];
  saved: readonly SavedReportTemplate[];
  starters: readonly ReportStarter[];
  rank: (category: string) => number;
  withPhotos: boolean;
}): ReportTemplateChoice[] {
  const docs = withPhotos ? [] : documents.filter((t) => (t.filesUnder ?? "report") === "report");
  const fromDoc = (t: DocumentTemplateRow, group: string): ReportTemplateChoice => ({
    key: `doc-${t.id}`,
    name: t.name,
    group,
    start: { kind: "document", templateId: t.id },
  });

  const own = [
    ...docs.filter((t) => !t.isExample).map((t) => fromDoc(t, COMPANY_TEMPLATES)),
    ...saved.map(
      (t): ReportTemplateChoice => ({
        key: `saved-${t.id}`,
        name: t.name,
        group: COMPANY_TEMPLATES,
        start: {
          kind: "built",
          subtitle: t.subtitle,
          photosPerPage: t.photosPerPage,
          sections: t.sections,
        },
      }),
    ),
  ].sort((a, b) => a.name.localeCompare(b.name));

  const samples = docs.filter((t) => t.isExample).map((t) => fromDoc(t, t.category ?? "General"));
  const taken = new Set(samples.map((t) => t.name.trim().toLowerCase()));
  for (const s of starters) {
    if (taken.has(s.name.trim().toLowerCase())) continue;
    samples.push({
      key: `starter-${s.id}`,
      name: s.name,
      group: s.category,
      start: {
        kind: "built",
        subtitle: null,
        photosPerPage: s.photosPerPage,
        cover: s.cover,
        sections: s.sections.map((title) => ({ title, body: "" })),
      },
    });
  }
  samples.sort(
    (a, b) =>
      rank(a.group) - rank(b.group) ||
      a.group.localeCompare(b.group) ||
      a.name.localeCompare(b.name),
  );
  return [...own, ...samples];
}

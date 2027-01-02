/**
 * The report builder's rules, free of React and the network so they can be
 * tested.
 *
 * The web builder (`ReportBuilderPage`) edits a report as a cover page plus an
 * ordered list of sections, each with a body and captioned photos. The PDF and
 * the public page are rendered from those rows, so the phone has to write them
 * in exactly the shape the web does: positions that never collide, photo
 * arrays of `{ photo_id, caption }`, and section bodies as HTML.
 */

export type SectionPhoto = { photo_id: string; caption: string };

export type ReportSection = {
  id: string;
  report_id: string;
  position: number;
  title: string;
  body: string | null;
  photos: SectionPhoto[];
};

export type CoverOptions = {
  cover_enabled: boolean;
  cover_show_project_name: boolean;
  cover_show_address: boolean;
  cover_show_date: boolean;
  cover_show_author: boolean;
};

export type PhotosPerPage = 1 | 2 | 3 | 4;

/** The server accepts 1 to 4. Anything else is read as the default of 2. */
export function clampPhotosPerPage(value: unknown): PhotosPerPage {
  const n = typeof value === "number" ? Math.round(value) : Number.NaN;
  if (!Number.isFinite(n)) return 2;
  return Math.min(4, Math.max(1, n)) as PhotosPerPage;
}

/** What the photos-per-page choice means on paper, in the web's own words. */
export function photosPerPageHint(value: PhotosPerPage): string {
  return value === 1
    ? "One photo per page, each with its own heading and space to write under it."
    : `${value} photos across, grouped under one "Photographic record" heading.`;
}

/** Whatever the jsonb column holds, as a clean photo list. */
export function normaliseSectionPhotos(raw: unknown): SectionPhoto[] {
  if (!Array.isArray(raw)) return [];
  const out: SectionPhoto[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = (item as { photo_id?: unknown }).photo_id;
    if (typeof id !== "string" || !id) continue;
    const caption = (item as { caption?: unknown }).caption;
    out.push({ photo_id: id, caption: typeof caption === "string" ? caption : "" });
  }
  return out;
}

/** A string-array jsonb column (cover photos), whatever it holds. */
export function normaliseIdList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
}

/**
 * The position for a new section: one past the highest in use.
 *
 * Not `sections.length`. Deleting a section leaves a gap and never renumbers,
 * so counting survivors would reuse a position somebody still holds and the
 * two would sort arbitrarily in the builder and in the exported PDF.
 */
export function nextSectionPosition(sections: ReadonlyArray<{ position: number }>): number {
  return sections.reduce((max, s) => Math.max(max, s.position), -1) + 1;
}

/** Move one item; out of range returns the same array so an end arrow is inert. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list as T[];
  }
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Renumber from zero, which is what the web writes after every reorder. */
export function renumberSections<T extends { position: number }>(list: readonly T[]): T[] {
  return list.map((section, index) => ({ ...section, position: index }));
}

/** Add photos to a list, skipping ones already there and keeping existing captions. */
export function addPhotos(existing: SectionPhoto[], ids: readonly string[]): SectionPhoto[] {
  const have = new Set(existing.map((p) => p.photo_id));
  const added = ids.filter((id) => !have.has(id)).map((id) => ({ photo_id: id, caption: "" }));
  return [...existing, ...added];
}

export function removePhoto(existing: SectionPhoto[], photoId: string): SectionPhoto[] {
  return existing.filter((p) => p.photo_id !== photoId);
}

export function setPhotoCaption(
  existing: SectionPhoto[],
  photoId: string,
  caption: string,
): SectionPhoto[] {
  return existing.map((p) => (p.photo_id === photoId ? { ...p, caption } : p));
}

/*
 * Section bodies are HTML written by the web's rich text editor, and are
 * edited on the phone in that same format by `FormattedTextEditor` (see
 * `rich-doc.ts`), which keeps anything it cannot edit exactly as it was.
 */

/* -------------------------------------------------------- plan gating ---- */

/**
 * Whether templates are locked for this workspace, as the web's
 * `useTemplateGate` decides it: Pro and Team (or an internal team) get them,
 * Starter sees them with a padlock. Unknown (still loading, or the call
 * failed) is treated as unlocked, because the server is the enforcing
 * authority and locking a paying crew out on a slow network is the worse miss.
 */
export function templatesLockedFor(
  team: { plan?: string | null; isActive?: boolean; isInternal?: boolean } | null | undefined,
): boolean {
  if (!team) return false;
  if (team.isInternal) return false;
  const pro = team.plan === "pro" || team.plan === "team";
  return !(team.isActive && pro);
}

/* ------------------------------------------------- the generate menu ---- */

export type GenerateKind =
  | "new_report"
  | "blank_report"
  | "report_template"
  | "full_report"
  | "photo_report"
  | "walkthrough_report"
  | "summary"
  | "template"
  | "blank_page";

export type GenerateOption = {
  kind: GenerateKind;
  group: string;
  title: string;
  description: string;
  /** Needs Pro or Team; shown with a padlock when locked. */
  pro: boolean;
};

/**
 * "reports" is New report: write it myself, or have AI write it. "all" is a
 * project's Create menu, where a report is one entry that leads there.
 * "photos" is what a photo selection can make besides a report.
 */
export type GenerateScope = "reports" | "all" | "photos";

const REPORT_OPTIONS: GenerateOption[] = [
  {
    kind: "blank_report",
    group: "Write it myself",
    title: "Blank report",
    description: "A cover page, then add your own sections",
    pro: false,
  },
  {
    kind: "report_template",
    group: "Write it myself",
    title: "From a report template",
    description: "The job's name, address and client are filled in",
    pro: true,
  },
  {
    kind: "full_report",
    group: "Write it for me, with AI",
    title: "The whole job",
    description: "Reads every photo, label and note on this project",
    pro: false,
  },
  {
    kind: "photo_report",
    group: "Write it for me, with AI",
    title: "Photos I pick",
    description: "Reads up to 50 photos",
    pro: false,
  },
  {
    kind: "walkthrough_report",
    group: "Write it for me, with AI",
    title: "A walkthrough",
    description: "Reads what you said and the photos you took",
    pro: true,
  },
];

const OTHER_OPTIONS: GenerateOption[] = [
  {
    kind: "summary",
    group: "Saved under Walkthroughs",
    title: "AI Summary",
    description: "Short shareable brief from photos you already have",
    pro: false,
  },
  {
    kind: "template",
    group: "Saved under Documents",
    title: "Use a template",
    description: "Contracts, invoices, timesheets and forms",
    pro: true,
  },
  {
    kind: "blank_page",
    group: "Saved under Documents",
    title: "Blank page",
    description: "Start from scratch",
    pro: false,
  },
];

export function generateOptions(scope: GenerateScope): GenerateOption[] {
  if (scope === "reports") return REPORT_OPTIONS;
  if (scope === "photos") return OTHER_OPTIONS;
  return [
    {
      kind: "new_report",
      group: "Saved under Reports",
      title: "New report",
      description: "Write it yourself or have AI write it",
      pro: false,
    },
    ...OTHER_OPTIONS,
  ];
}

/** The server takes 1 to 50 photos for any AI document. */
export const MAX_GENERATE_PHOTOS = 50;

export function generatePhotoError(count: number): string | null {
  if (count < 1) return "Choose at least one photo.";
  if (count > MAX_GENERATE_PHOTOS) return `Choose ${MAX_GENERATE_PHOTOS} photos or fewer.`;
  return null;
}

/** Split a list in two for a tablet: wide enough for a list and an open report side by side. */
export const TWO_PANE_MIN_WIDTH = 768;

export function isTwoPane(width: number): boolean {
  return width >= TWO_PANE_MIN_WIDTH;
}

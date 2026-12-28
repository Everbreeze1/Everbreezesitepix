/**
 * Finding a project by what is written on it: its name, client, address,
 * labels and tags.
 *
 * Import-free so a test can hold the matching still. The search page and the
 * Projects tab both use it, so the same words find the same jobs in either.
 */

export type SearchableProject = {
  name: string;
  client?: string | null;
  address?: string | null;
  labels?: readonly string[] | null;
  tags?: readonly string[] | null;
};

/**
 * Lower case, with hyphens and underscores read as spaces.
 *
 * A tag is stored hyphenated ("kitchen-sink") and a label as typed ("Kitchen
 * sink"), and nobody searching should have to know which one they made. A
 * leading "#" is dropped for the same reason.
 */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/#/g, " ")
    .replace(/[-_\s]+/g, " ")
    .trim();
}

function searchWords(query: string): string[] {
  const text = normalizeSearch(query);
  return text ? text.split(" ") : [];
}

/**
 * How well a project answers the search, lowest first, or null for no match.
 *
 * Every word has to appear somewhere, but not all in one place: "roof
 * sacramento" finds the Sacramento job labelled Roof. The whole phrase in the
 * name ranks first, then in a label or tag, then everything else.
 */
export function projectSearchRank(project: SearchableProject, query: string): number | null {
  const words = searchWords(query);
  if (words.length === 0) return 0;

  const name = normalizeSearch(project.name);
  const marks = [...(project.labels ?? []), ...(project.tags ?? [])].map(normalizeSearch);
  const fields = [
    name,
    normalizeSearch(project.client ?? ""),
    normalizeSearch(project.address ?? ""),
    ...marks,
  ];
  if (!words.every((word) => fields.some((field) => field.includes(word)))) return null;

  const phrase = words.join(" ");
  if (name.includes(phrase)) return 0;
  if (marks.some((mark) => mark.includes(phrase))) return 1;
  return 2;
}

/** The labels or tags a search hit, so a result can show why it is there. */
export function matchingMarks(marks: readonly string[], query: string): string[] {
  const words = searchWords(query);
  return marks.filter((mark) => {
    const text = normalizeSearch(mark);
    return words.some((word) => text.includes(word));
  });
}

export type SearchMark = { name: string; kind: "label" | "tag" };

/**
 * The labels and tags in use, most used first, offered before anything is
 * typed. A name that is both a label and a tag appears once, as the label: a
 * tap searches the words, which finds both.
 */
export function commonMarks(
  projects: readonly { labels?: readonly string[] | null; tags?: readonly string[] | null }[],
  limit: number,
): SearchMark[] {
  const found = new Map<string, SearchMark & { count: number }>();
  for (const project of projects) {
    const seen = new Set<string>();
    const add = (name: string, kind: SearchMark["kind"]) => {
      const key = normalizeSearch(name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const entry = found.get(key);
      if (!entry) found.set(key, { name: name.trim(), kind, count: 1 });
      else {
        entry.count += 1;
        if (kind === "label" && entry.kind === "tag") {
          entry.kind = "label";
          entry.name = name.trim();
        }
      }
    };
    for (const label of project.labels ?? []) add(label, "label");
    for (const tag of project.tags ?? []) add(tag, "tag");
  }
  return [...found.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ name, kind }) => ({ name, kind }));
}

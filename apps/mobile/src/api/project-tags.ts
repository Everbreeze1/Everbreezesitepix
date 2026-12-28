import { supabase } from "@/lib/supabase";

const PAGE = 1000;
/** Newest tagged photos read, in pages: enough for a busy year, bounded on site data. */
const PHOTO_PAGES = 10;
const JOIN_PAGES = 10;

/**
 * Every project's tag names, for the project search.
 *
 * Two places hold them. The website copies a photo's tag onto its project
 * (`project_tags`); the app writes the tag on the photo only. Reading just the
 * first would miss every job tagged on a phone, so both are read and merged.
 *
 * A plain object, not a Map: query results are saved as JSON between launches.
 */
export async function listProjectTagNames(): Promise<Record<string, string[]>> {
  const [joined, tagged] = await Promise.all([readProjectTags(), readPhotoTags()]);

  const byProject = new Map<string, Map<string, string>>();
  for (const { projectId, name } of [...joined, ...tagged]) {
    const clean = name.trim();
    if (!clean) continue;
    const names = byProject.get(projectId) ?? new Map<string, string>();
    byProject.set(projectId, names);
    const key = clean.toLowerCase();
    if (!names.has(key)) names.set(key, clean);
  }

  const out: Record<string, string[]> = {};
  for (const [projectId, names] of byProject) out[projectId] = [...names.values()].sort();
  return out;
}

type TagOnProject = { projectId: string; name: string };

async function readProjectTags(): Promise<TagOnProject[]> {
  const out: TagOnProject[] = [];
  for (let page = 0; page < JOIN_PAGES; page += 1) {
    const { data, error } = await supabase
      .from("project_tags")
      .select("project_id, tag:tags(name)")
      .order("project_id", { ascending: true })
      .order("tag_id", { ascending: true })
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data as unknown as { project_id: string; tag: { name: string } | null }[]) ?? [];
    for (const row of rows) {
      if (row.tag?.name) out.push({ projectId: row.project_id, name: row.tag.name });
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

async function readPhotoTags(): Promise<TagOnProject[]> {
  const out: TagOnProject[] = [];
  for (let page = 0; page < PHOTO_PAGES; page += 1) {
    const { data, error } = await supabase
      .from("photos")
      .select("project_id, tags")
      .is("deleted_at", null)
      // Drops the untagged ones, null included: `not (null = '{}')` is not true.
      .not("tags", "eq", "{}")
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data as unknown as { project_id: string; tags: string[] | null }[]) ?? [];
    for (const row of rows) {
      for (const name of row.tags ?? []) out.push({ projectId: row.project_id, name });
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

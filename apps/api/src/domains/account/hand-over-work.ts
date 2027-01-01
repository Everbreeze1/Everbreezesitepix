import { chunk } from "../../lib/chunked-in";
import type { getSupabaseAdmin } from "../../lib/supabase";

/**
 * Leaving a company's work behind when one of its people deletes their login.
 *
 * Nearly every table keys its creator to `auth.users` with ON DELETE CASCADE,
 * `projects.created_by` included. So deleting a crew member used to delete every
 * job they had set up, with everybody else's photos inside it. The work belongs
 * to the company, so before the login goes it is put in the owner's name.
 *
 * **Which company is read from the record, not from the person.** A job carries
 * `team_id`, so somebody who left the team first and closed their account second
 * still leaves the old company's jobs with the old company. Only records with no
 * team of their own fall back to the team the person is on now. Getting that the
 * wrong way round would hand one company's records to another company's owner.
 *
 * Work in a workspace the person owns themselves has nobody to go to and is left
 * alone, which means it is deleted with them, as before.
 *
 * Personal rows (comments, notes, notifications, conversations) are deliberately
 * not here. Putting somebody's words in the owner's name would be worse than
 * removing them.
 *
 * Not atomic: PostgREST gives one statement per request. Any failure throws, the
 * caller deletes nothing, and running it again finishes the job.
 */

type Scope =
  /** Names its job directly. */
  | { kind: "project" }
  /** Hangs off a row that names the job. */
  | { kind: "via"; column: string; table: string }
  /** Company-wide, with a `team_id` that may be null. */
  | { kind: "team" }
  /** Company-wide, with no `team_id` column at all. */
  | { kind: "member" };

export const HANDED_OVER: { table: string; column: string; scope: Scope; patch?: object }[] = [
  { table: "project_checklists", column: "created_by", scope: { kind: "project" } },
  { table: "project_workflows", column: "created_by", scope: { kind: "project" } },
  { table: "tasks", column: "created_by", scope: { kind: "project" } },
  { table: "project_reports", column: "created_by", scope: { kind: "project" } },
  { table: "project_documents", column: "uploaded_by", scope: { kind: "project" } },
  { table: "project_document_folders", column: "created_by", scope: { kind: "project" } },
  { table: "project_pages", column: "created_by", scope: { kind: "project" } },
  { table: "walkthroughs", column: "created_by", scope: { kind: "project" } },
  { table: "walkthrough_summaries", column: "created_by", scope: { kind: "project" } },
  {
    table: "walkthrough_photos",
    column: "created_by",
    scope: { kind: "via", column: "walkthrough_id", table: "walkthroughs" },
  },
  {
    table: "auto_report_generations",
    column: "created_by",
    scope: { kind: "via", column: "walkthrough_id", table: "walkthroughs" },
  },
  {
    table: "photo_shares",
    column: "created_by",
    scope: { kind: "via", column: "photo_id", table: "photos" },
  },
  { table: "labels", column: "created_by", scope: { kind: "team" } },
  { table: "label_sets", column: "created_by", scope: { kind: "team" } },
  {
    table: "project_templates",
    column: "created_by",
    scope: { kind: "team" },
    // One default per category per creator: the owner's own default stands.
    patch: { default_for_category: false },
  },
  { table: "report_templates", column: "created_by", scope: { kind: "team" } },
  { table: "document_templates", column: "created_by", scope: { kind: "team" } },
  { table: "text_snippets", column: "created_by", scope: { kind: "team" } },
  { table: "project_boards", column: "created_by", scope: { kind: "team" } },
  { table: "showcases", column: "created_by", scope: { kind: "team" } },
  { table: "team_invites", column: "invited_by", scope: { kind: "team" } },
  { table: "subcontractors", column: "invited_by", scope: { kind: "team" } },
  { table: "checklist_templates", column: "created_by", scope: { kind: "member" } },
  { table: "workflow_templates", column: "created_by", scope: { kind: "member" } },
  { table: "walkthrough_templates", column: "created_by", scope: { kind: "member" } },
  { table: "project_groups", column: "owner_id", scope: { kind: "member" } },
];

const PAGE = 1000;

type DbError = { message: string; code?: string } | null;
type Row = Record<string, string | null>;

/** The database does not have this table, so there is nothing in it to move. */
function tableMissing(error: DbError): boolean {
  return error?.code === "PGRST205" || error?.code === "42P01";
}

/**
 * The team somebody works on but does not own, or null. Throws on a failed
 * read, because that looks like "on no team" and would delete company jobs.
 */
export async function employerTeamId(
  client: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (client as any)
    .from("team_members")
    .select("team_id, role")
    .eq("user_id", userId);
  if (error) throw new Error(`team_members: ${error.message}`);
  const rows = (data ?? []) as { team_id: string; role: string }[];
  return rows.find((row) => row.role !== "owner")?.team_id ?? null;
}

export async function handOverCompanyWork(
  client: ReturnType<typeof getSupabaseAdmin>,
  userId: string,
  memberTeamId: string | null,
): Promise<{ projects: number }> {
  // Table names are data here, which the generated types cannot follow.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = client as any;

  const owners = new Map<string, string | null>();
  /** Who owns that team, or null when it is nobody or the person leaving. */
  async function ownerOf(teamId: string | null): Promise<string | null> {
    if (!teamId) return null;
    if (!owners.has(teamId)) {
      const { data, error } = await db
        .from("teams")
        .select("owner_id")
        .eq("id", teamId)
        .maybeSingle();
      if (error) throw new Error(`teams: ${error.message}`);
      const owner = (data?.owner_id as string | undefined) ?? null;
      owners.set(teamId, owner === userId ? null : owner);
    }
    return owners.get(teamId) ?? null;
  }

  async function theirs(table: string, column: string, columns: string): Promise<Row[]> {
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from(table)
        .select(columns)
        .eq(column, userId)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) {
        if (tableMissing(error)) return [];
        throw new Error(`${table}: ${error.message}`);
      }
      rows.push(...((data as Row[] | null) ?? []));
      if (!data || data.length < PAGE) return rows;
    }
  }

  async function byId(table: string, ids: string[], columns: string): Promise<Map<string, Row>> {
    const found = new Map<string, Row>();
    for (const batch of chunk([...new Set(ids)])) {
      const { data, error } = await db.from(table).select(columns).in("id", batch);
      if (error) throw new Error(`${table}: ${error.message}`);
      for (const row of (data as Row[] | null) ?? []) found.set(row.id!, row);
    }
    return found;
  }

  async function give(
    table: string,
    column: string,
    ids: string[],
    owner: string,
    patch: object = {},
  ): Promise<void> {
    for (const batch of chunk(ids)) {
      const { error } = await db
        .from(table)
        .update({ ...patch, [column]: owner })
        .in("id", batch);
      if (!error) continue;
      if (error.code !== "23505") throw new Error(`${table}: ${error.message}`);
      /*
       * The owner already has one by that name (a label, say). Go one at a time
       * so the clash costs only the duplicate and not the rest of the batch.
       */
      for (const id of batch) {
        const { error: single } = await db
          .from(table)
          .update({ ...patch, [column]: owner })
          .eq("id", id);
        if (single && single.code !== "23505") throw new Error(`${table}: ${single.message}`);
      }
    }
  }

  async function giveEach(
    rows: Row[],
    heir: (row: Row) => Promise<string | null>,
    table: string,
    column: string,
    patch?: object,
  ): Promise<number> {
    const byOwner = new Map<string, string[]>();
    for (const row of rows) {
      const owner = await heir(row);
      if (!owner) continue;
      byOwner.set(owner, [...(byOwner.get(owner) ?? []), row.id!]);
    }
    let count = 0;
    for (const [owner, ids] of byOwner) {
      await give(table, column, ids, owner, patch);
      count += ids.length;
    }
    return count;
  }

  /** A record's own team decides; the person's team only when it has none. */
  const heirOfTeam = (teamId: string | null) => ownerOf(teamId ?? memberTeamId);

  // Jobs first: everything hanging off one is placed by looking at the job.
  const projects = await giveEach(
    await theirs("projects", "created_by", "id, team_id"),
    (row) => heirOfTeam(row.team_id),
    "projects",
    "created_by",
  );

  for (const { table, column, scope, patch } of HANDED_OVER) {
    if (scope.kind === "team" || scope.kind === "member") {
      const rows = await theirs(table, column, scope.kind === "team" ? "id, team_id" : "id");
      await giveEach(rows, (row) => heirOfTeam(row.team_id ?? null), table, column, patch);
      continue;
    }

    const link = scope.kind === "via" ? scope.column : "project_id";
    const rows = await theirs(table, column, `id, ${link}`);
    if (!rows.length) continue;

    const linkIds = rows.map((row) => row[link]).filter((id): id is string => Boolean(id));
    const parents =
      scope.kind === "via" ? await byId(scope.table, linkIds, "id, project_id") : null;
    const projectIdOf = (row: Row) => {
      const id = row[link];
      if (!id) return null;
      return parents ? (parents.get(id)?.project_id ?? null) : id;
    };
    const jobs = await byId(
      "projects",
      rows.map(projectIdOf).filter((id): id is string => Boolean(id)),
      "id, team_id, created_by",
    );

    await giveEach(
      rows,
      async (row) => {
        const job = jobs.get(projectIdOf(row) ?? "");
        if (!job) return null;
        // No team on the job: whoever's job it is. The jobs that are staying
        // already carry their new owner by this point.
        return (await ownerOf(job.team_id)) ?? (job.created_by === userId ? null : job.created_by);
      },
      table,
      column,
      patch,
    );
  }

  return { projects };
}

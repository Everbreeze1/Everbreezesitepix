import { describe, expect, it } from "vitest";
import {
  employerTeamId,
  handOverCompanyWork,
} from "../apps/api/src/domains/account/hand-over-work";

/*
 * Deleting a crew member's login must leave the company's jobs behind, and must
 * never hand one company's records to another company's owner.
 *
 * Run against a small in-memory stand-in for the database client, because the
 * result that matters is whose name is on each row afterwards.
 */

type Row = Record<string, string | boolean | null>;
type Db = Record<string, Row[]>;

function fakeClient(db: Db, opts: { failOn?: string; clash?: string } = {}) {
  const from = (table: string) => {
    const tests: ((row: Row) => boolean)[] = [];
    let patch: Row | null = null;
    let window: [number, number] | null = null;

    const run = () => {
      if (!db[table]) return { data: null, error: { code: "PGRST205", message: "no table" } };
      const hits = db[table].filter((row) => tests.every((test) => test(row)));
      if (patch) {
        if (opts.failOn === table) return { data: null, error: { code: "500", message: "down" } };
        if (hits.some((row) => row.id === opts.clash)) {
          return { data: null, error: { code: "23505", message: "duplicate" } };
        }
        hits.forEach((row) => Object.assign(row, patch));
        return { data: null, error: null };
      }
      return { data: window ? hits.slice(window[0], window[1] + 1) : hits, error: null };
    };

    const query = {
      select: () => query,
      update: (next: Row) => ((patch = next), query),
      eq: (column: string, value: string) => (tests.push((r) => r[column] === value), query),
      in: (column: string, values: string[]) => (
        tests.push((r) => values.includes(r[column] as string)),
        query
      ),
      order: () => query,
      range: (a: number, b: number) => ((window = [a, b]), query),
      maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return query;
  };
  return { from } as never;
}

const teams = () => [
  { id: "team-a", owner_id: "owner-a" },
  { id: "team-b", owner_id: "owner-b" },
  { id: "team-own", owner_id: "crew" },
];

const nameOn = (rows: Row[], id: string, column = "created_by") =>
  rows.find((row) => row.id === id)?.[column];

describe("handOverCompanyWork", () => {
  it("puts a member's jobs, and what hangs off them, in the owner's name", async () => {
    const db: Db = {
      teams: teams(),
      projects: [
        { id: "job", team_id: "team-a", created_by: "crew" },
        { id: "older-job", team_id: null, created_by: "crew" },
        { id: "mates-job", team_id: "team-a", created_by: "mate" },
      ],
      tasks: [
        { id: "t1", project_id: "job", created_by: "crew" },
        { id: "t2", project_id: "mates-job", created_by: "crew" },
      ],
      project_documents: [{ id: "d1", project_id: "job", uploaded_by: "crew" }],
      walkthroughs: [{ id: "w1", project_id: "job", created_by: "crew" }],
      walkthrough_photos: [{ id: "wp1", walkthrough_id: "w1", created_by: "crew" }],
      checklist_templates: [{ id: "c1", created_by: "crew" }],
    };

    const result = await handOverCompanyWork(fakeClient(db), "crew", "team-a");

    expect(result.projects).toBe(2);
    expect(nameOn(db.projects, "job")).toBe("owner-a");
    expect(nameOn(db.projects, "older-job")).toBe("owner-a");
    expect(nameOn(db.projects, "mates-job")).toBe("mate");
    expect(nameOn(db.tasks, "t1")).toBe("owner-a");
    expect(nameOn(db.tasks, "t2")).toBe("owner-a");
    expect(nameOn(db.project_documents, "d1", "uploaded_by")).toBe("owner-a");
    expect(nameOn(db.walkthrough_photos, "wp1")).toBe("owner-a");
    expect(nameOn(db.checklist_templates, "c1")).toBe("owner-a");
  });

  it("leaves the old company's jobs with it when the person already left", async () => {
    const db: Db = {
      teams: teams(),
      projects: [{ id: "job", team_id: "team-a", created_by: "crew" }],
      tasks: [{ id: "t1", project_id: "job", created_by: "crew" }],
    };
    await handOverCompanyWork(fakeClient(db), "crew", null);
    expect(nameOn(db.projects, "job")).toBe("owner-a");
    expect(nameOn(db.tasks, "t1")).toBe("owner-a");
  });

  it("never gives one company's records to another company's owner", async () => {
    const db: Db = {
      teams: teams(),
      projects: [
        { id: "a", team_id: "team-a", created_by: "crew" },
        { id: "b", team_id: "team-b", created_by: "crew" },
      ],
      tasks: [{ id: "ta", project_id: "a", created_by: "crew" }],
      labels: [{ id: "la", team_id: "team-a", created_by: "crew" }],
    };
    await handOverCompanyWork(fakeClient(db), "crew", "team-b");
    expect(nameOn(db.projects, "a")).toBe("owner-a");
    expect(nameOn(db.projects, "b")).toBe("owner-b");
    expect(nameOn(db.tasks, "ta")).toBe("owner-a");
    expect(nameOn(db.labels, "la")).toBe("owner-a");
  });

  it("leaves a sole owner's own work alone, to be deleted with them", async () => {
    const db: Db = {
      teams: teams(),
      projects: [{ id: "mine", team_id: "team-own", created_by: "crew" }],
      tasks: [{ id: "t", project_id: "mine", created_by: "crew" }],
    };
    const result = await handOverCompanyWork(fakeClient(db), "crew", null);
    expect(result.projects).toBe(0);
    expect(nameOn(db.projects, "mine")).toBe("crew");
    expect(nameOn(db.tasks, "t")).toBe("crew");
  });

  it("throws when a move fails, so nothing is deleted", async () => {
    const db: Db = {
      teams: teams(),
      projects: [{ id: "job", team_id: "team-a", created_by: "crew" }],
    };
    await expect(
      handOverCompanyWork(fakeClient(db, { failOn: "projects" }), "crew", "team-a"),
    ).rejects.toThrow("projects");
  });

  it("lets one duplicate label go without losing the rest", async () => {
    const db: Db = {
      teams: teams(),
      projects: [],
      labels: [
        { id: "dup", team_id: null, created_by: "crew" },
        { id: "ok", team_id: null, created_by: "crew" },
      ],
    };
    await handOverCompanyWork(fakeClient(db, { clash: "dup" }), "crew", "team-a");
    expect(nameOn(db.labels, "ok")).toBe("owner-a");
    expect(nameOn(db.labels, "dup")).toBe("crew");
  });

  it("moves more than one page of jobs", async () => {
    const db: Db = {
      teams: teams(),
      projects: Array.from({ length: 1203 }, (_, i) => ({
        id: `p${i}`,
        team_id: "team-a",
        created_by: "crew",
      })),
    };
    const result = await handOverCompanyWork(fakeClient(db), "crew", "team-a");
    expect(result.projects).toBe(1203);
    expect(db.projects.every((row) => row.created_by === "owner-a")).toBe(true);
  });
});

describe("employerTeamId", () => {
  it("is the team they work on, never one they own", async () => {
    const db: Db = {
      team_members: [
        { id: "1", user_id: "crew", team_id: "team-own", role: "owner" },
        { id: "2", user_id: "crew", team_id: "team-a", role: "standard" },
        { id: "3", user_id: "boss", team_id: "team-a", role: "owner" },
      ],
    };
    expect(await employerTeamId(fakeClient(db), "crew")).toBe("team-a");
    expect(await employerTeamId(fakeClient(db), "boss")).toBeNull();
  });

  it("throws on a failed read instead of answering no team", async () => {
    await expect(employerTeamId(fakeClient({}), "crew")).rejects.toThrow("team_members");
  });
});

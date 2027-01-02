import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  team: {} as Record<string, unknown>,
  members: [] as string[],
  used: [] as string[],
  admin: false,
  ledgerRefuses: false,
  inserts: [] as Array<Record<string, unknown>>,
}));

/** Just enough of PostgREST for the quota: members, the team, and the ledger. */
function client() {
  const from = (table: string) => {
    let by: string[] | null = null;
    let insert: Record<string, unknown> | null = null;
    let remove = false;
    const answer = (): unknown => {
      if (table === "teams") return { data: world.team };
      if (table === "team_members") return { data: world.members.map((user_id) => ({ user_id })) };
      if (insert) {
        if (world.ledgerRefuses) return { data: null, error: { message: "null walkthrough_id" } };
        world.inserts.push(insert);
        world.used.push(insert.created_by as string);
        return { data: { id: "r1" }, error: null };
      }
      if (remove) {
        world.used.pop();
        return { error: null };
      }
      return { count: world.used.filter((u) => by?.includes(u)).length };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      in: (_c: string, ids: string[]) => ((by = ids), q),
      insert: (row: Record<string, unknown>) => ((insert = row), q),
      delete: () => ((remove = true), q),
      maybeSingle: async () => (table === "team_members" ? { data: { team_id: "t" } } : answer()),
      single: async () => answer(),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(answer()).then(ok),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: world.admin }) };
}

vi.mock("../apps/api/src/lib/supabase", () => ({ getSupabaseAdmin: () => client() }));

import { reserveAutoReport } from "../apps/api/src/domains/walkthroughs/auto-report-quota";

const reserve = (source: "project" | "photos" | "walkthrough", user = "a") =>
  reserveAutoReport(client() as never, source === "walkthrough" ? "w" : null, user, source);

beforeEach(() => {
  Object.assign(world, {
    team: { plan: "starter", subscription_status: "active" },
    members: ["a", "b"],
    used: [],
    admin: false,
    ledgerRefuses: false,
    inserts: [],
  });
});

describe("AI reports a month", () => {
  it("gives a Starter company 3 between everyone, whatever they are written from", async () => {
    await reserve("project", "a");
    await reserve("photos", "b");
    await reserve("project", "a");
    await expect(reserve("photos", "b")).rejects.toMatchObject({ status: 403 });
    expect(world.inserts).toHaveLength(3);
  });

  it("keeps walkthrough reports on Pro and Team", async () => {
    await expect(reserve("walkthrough")).rejects.toThrow(/Pro and Team/);
  });

  it("counts Pro per person and never caps Team", async () => {
    world.team = { plan: "pro", subscription_status: "active" };
    world.used = Array(100).fill("a");
    await expect(reserve("project", "a")).rejects.toMatchObject({ status: 403 });
    await expect(reserve("project", "b")).resolves.toBeTruthy();
    world.team = { plan: "team", subscription_status: "active" };
    await expect(reserve("project", "a")).resolves.toBeTruthy();
  });

  it("refuses without a plan, except for platform admins", async () => {
    world.team = { plan: "starter", subscription_status: "canceled" };
    await expect(reserve("project")).rejects.toMatchObject({ status: 403 });
    world.admin = true;
    await expect(reserve("project")).resolves.toBeTruthy();
  });

  it("still writes the report while the ledger cannot take it yet", async () => {
    world.ledgerRefuses = true;
    await expect(reserve("project")).resolves.toMatchObject({ reservationId: null });
  });
});

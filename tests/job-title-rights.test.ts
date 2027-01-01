import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canSetOwnJobTitle } from "@everlumen/shared/team-permissions";
import { memberDetail } from "../apps/mobile/src/api/team-roster";

/*
 * Aj, 2027-01-01, signed in as a standard member: they "should not be able to
 * pick their position. That should be done by the manager or the one that
 * opened their account."
 */

const STATE = vi.hoisted(() => ({
  members: [] as Array<{ id: string; user_id: string; team_id: string; role: string }>,
  writes: [] as Array<{ id: unknown; patch: Record<string, unknown> }>,
}));

vi.mock("../apps/api/src/lib/supabase", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: (column: "id" | "user_id", value: string) => ({
          maybeSingle: async () => ({
            data: STATE.members.find((m) => m[column] === value) ?? null,
          }),
        }),
      }),
      update: (patch: Record<string, unknown>) => ({
        eq: (_column: string, id: string) => ({
          select: async () => {
            expect(table).toBe("profiles");
            STATE.writes.push({ id, patch });
            return { data: [{ id }], error: null };
          },
        }),
      }),
    }),
  }),
}));

const { updateMemberJobTitleService } = await import("../apps/api/src/domains/teams/service");
const setTitle = (userId: string, memberId: string, jobTitle: string | null = " Lead tech ") =>
  updateMemberJobTitleService({ userId } as never, { memberId, jobTitle });

beforeEach(() => {
  STATE.writes = [];
  STATE.members = [
    { id: "m-owner", user_id: "owner", team_id: "t1", role: "owner" },
    { id: "m-manager", user_id: "manager", team_id: "t1", role: "manager" },
    { id: "m-jackson", user_id: "jackson", team_id: "t1", role: "standard" },
    { id: "m-crew", user_id: "crew", team_id: "t1", role: "restricted" },
    { id: "m-other", user_id: "other", team_id: "t2", role: "owner" },
  ];
});

describe("who types their own job title", () => {
  it("is owners, admins, managers and solo accounts", () => {
    for (const role of ["owner", "admin", "manager", null]) {
      expect(canSetOwnJobTitle(role), String(role)).toBe(true);
    }
  });

  it("is never a team member, nor anybody whose role is not known yet", () => {
    for (const role of ["standard", "member", "restricted", undefined]) {
      expect(canSetOwnJobTitle(role), String(role)).toBe(false);
    }
  });

  it("is held by the database too", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20270103210000_job_title_by_managers.sql"),
      "utf8",
    );
    expect(sql).toContain("NOT IN ('owner', 'admin', 'manager')");
    expect(sql).toContain("BEFORE INSERT OR UPDATE ON public.profiles");
  });
});

describe("setting a teammate's job title", () => {
  it("works for the owner and for a manager over their crew", async () => {
    await setTitle("owner", "m-jackson");
    await setTitle("manager", "m-crew", "  ");
    expect(STATE.writes).toEqual([
      { id: "jackson", patch: { job_title: "Lead tech" } },
      { id: "crew", patch: { job_title: null } },
    ]);
  });

  it("refuses a team member, for themselves or anybody else", async () => {
    await expect(setTitle("jackson", "m-jackson")).rejects.toMatchObject({ status: 403 });
    await expect(setTitle("jackson", "m-crew")).rejects.toMatchObject({ status: 403 });
    await expect(setTitle("manager", "m-owner")).rejects.toMatchObject({ status: 403 });
    expect(STATE.writes).toEqual([]);
  });

  it("does not reach into another company", async () => {
    await expect(setTitle("other", "m-jackson")).rejects.toMatchObject({ status: 404 });
    expect(STATE.writes).toEqual([]);
  });
});

describe("the phone's roster row", () => {
  it("leads with the job title when there is one", () => {
    const profile = { email: "j@site.test", full_name: "Jackson", avatar_url: null };
    expect(memberDetail({ profile: { ...profile, job_title: "Lead tech" } })).toBe(
      "Lead tech · j@site.test",
    );
    expect(memberDetail({ profile })).toBe("j@site.test");
    expect(memberDetail({ profile: null })).toBeUndefined();
  });
});

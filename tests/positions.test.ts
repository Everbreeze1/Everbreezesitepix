import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  POSITION_PERMISSIONS,
  can,
  canManageMember,
  canTrash,
  iCan,
  permissionsOf,
  positionAccess,
  positionJobTitle,
  positionOptions,
  type TeamRole,
} from "@everlumen/shared/team-permissions";
import { accessOfRow } from "../apps/api/src/lib/member-access";
import { isPositionRefusal } from "../apps/mobile/src/api/task-status";

const sql = readFileSync(
  join(__dirname, "../supabase/migrations/20270104000000_team_positions.sql"),
  "utf8",
);
const quoted = (text: string) => [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();

describe("the database and the apps hold one table", () => {
  it("built_in_permissions is the shared matrix", () => {
    const body = sql.slice(sql.indexOf("FUNCTION public.built_in_permissions"));
    const list = (role: TeamRole) =>
      role === "standard"
        ? body.match(/ELSE ARRAY\[([^\]]+)\]/)![1]
        : body.match(new RegExp(`WHEN '${role}' THEN ARRAY\\[([^\\]]+)\\]`))![1];
    for (const role of ["owner", "admin", "manager", "standard", "restricted"] as const) {
      expect(quoted(list(role)), role).toEqual([...permissionsOf(role)].sort());
    }
  });

  it("a position can hold exactly the switches the editor shows", () => {
    const check = sql.match(/permissions <@ ARRAY\[([^\]]+)\]/)![1];
    expect(quoted(check)).toEqual([...POSITION_PERMISSIONS].sort());
  });

  it("no switch reaches billing, company details, admins or deleting for good", () => {
    for (const never of ["billing", "manage_users", "destructive_actions"]) {
      expect(POSITION_PERMISSIONS).not.toContain(never);
    }
  });
});

describe("a custom position", () => {
  const lead = { id: "p1", name: "Lead tech", permissions: ["view_all_projects", "assign_tasks"] };
  const row = { role: "standard", position_id: "p1" };

  it("decides instead of the role, on the Team plan only", () => {
    expect(can(accessOfRow(row, [lead], "team"), "assign_tasks")).toBe(true);
    expect(can(accessOfRow(row, [lead], "team"), "share_links")).toBe(false);
    // Off the plan they are a technician again.
    expect(can(accessOfRow(row, [lead], "pro"), "assign_tasks")).toBe(false);
    expect(can(accessOfRow(row, [lead], "pro"), "share_links")).toBe(true);
  });

  it("keeps somebody limited to their jobs when the plan lapses", () => {
    const access = accessOfRow({ role: "restricted", position_id: "p1" }, [], "pro");
    expect(can(access, "view_all_projects")).toBe(false);
  });

  it("never changes an owner, admin or manager", () => {
    const access = accessOfRow({ role: "manager", position_id: "p1" }, [lead], "team");
    expect(can(access, "manage_templates")).toBe(true);
  });

  it("limits to assigned jobs when it cannot see them all", () => {
    expect(positionAccess(["share_links"])).toEqual({
      role: "restricted",
      permissions: ["share_links", "assigned_projects_only"],
    });
  });

  it("prints as the job title", () => {
    expect(positionJobTitle({ role: "standard", position: lead })).toBe("Lead tech");
    expect(positionJobTitle({ role: "standard" })).toBe("Technician");
    expect(positionJobTitle({ role: "owner" })).toBeNull();
  });
});

describe("handing positions out", () => {
  const recruiter = positionAccess(["view_all_projects", "manage_own_crew"]);

  it("nobody gives out more than they have", () => {
    expect(canManageMember(recruiter, positionAccess(["view_all_projects"]))).toBe(true);
    expect(canManageMember(recruiter, positionAccess(["send_contracts"]))).toBe(false);
    expect(canManageMember("manager", positionAccess([...POSITION_PERMISSIONS]))).toBe(true);
  });

  it("only an owner or admin reaches managers and admins", () => {
    expect(canManageMember("manager", "manager")).toBe(false);
    expect(canManageMember("admin", "manager")).toBe(true);
    expect(canManageMember("admin", "owner")).toBe(false);
  });

  it("falls back to the plan's roles on a server older than positions", () => {
    const roles = (team: Parameters<typeof positionOptions>[0]) =>
      positionOptions(team).map((o) => o.role);
    expect(roles({ myRole: "owner", plan: "starter" })).toEqual(["admin", "standard"]);
    expect(roles({ myRole: "manager", plan: "team" })).toEqual(["standard", "restricted"]);
    expect(roles({ myRole: "standard", plan: "team" })).toEqual([]);
  });
});

describe("moving things to Trash", () => {
  it("is their own for a technician, anybody's for a manager", () => {
    expect(canTrash({ myRole: "standard" }, "me", "me")).toBe(true);
    expect(canTrash({ myRole: "standard" }, "them", "me")).toBe(false);
    expect(canTrash({ myRole: "manager" }, "them", "me")).toBe(true);
    // Two unknowns are not a match.
    expect(canTrash({ myRole: "standard" }, undefined, undefined)).toBe(false);
  });

  it("the phone stops retrying what a position may not do", () => {
    const refusals = [...sql.matchAll(/RAISE EXCEPTION '([^']+)'/g)]
      .map((m) => m[1])
      .filter((text) => !text.startsWith("That position"));
    expect(refusals.length).toBeGreaterThan(3);
    for (const text of refusals) expect(isPositionRefusal(text), text).toBe(true);
  });
});

it("a solo account may do everything, and no answer yet is a no", () => {
  expect(iCan({ myRole: null }, "destructive_actions")).toBe(true);
  expect(iCan(undefined, "share_links")).toBe(false);
});

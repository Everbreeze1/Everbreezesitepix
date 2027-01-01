import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pickableAssignees, taskEditRights } from "@everlumen/shared/team-permissions";
import { isTaskRuleRefusal } from "../apps/mobile/src/api/task-status";

/*
 * Aj, signed in as a standard member: "only owners and managers can assign a
 * task", and "protect the jobs they create".
 */

const ME = "u-jackson";
const BOSS = "u-aj";
const member = { userId: ME, role: "standard" };
const task = (over: object = {}) => ({
  created_by: BOSS,
  assignee_user_id: null,
  assignee_email: null,
  assigned_by: null,
  ...over,
});

describe("who may assign and edit a task", () => {
  it("leaves owners, admins, managers and solo accounts in full control", () => {
    for (const role of ["owner", "admin", "manager", null]) {
      const rights = taskEditRights({ userId: BOSS, role }, task({ created_by: ME }));
      expect(rights).toEqual({ canAssign: true, canEdit: true, canTake: true, canGiveBack: true });
    }
  });

  it("never lets a team member assign, nor anybody whose role is not known yet", () => {
    for (const role of ["standard", "member", "restricted", undefined]) {
      expect(taskEditRights({ userId: ME, role }, null).canAssign).toBe(false);
    }
  });

  it("lets a team member edit only what they created", () => {
    expect(taskEditRights(member, null).canEdit).toBe(true);
    expect(taskEditRights(member, task({ created_by: ME })).canEdit).toBe(true);
    expect(taskEditRights(member, task()).canEdit).toBe(false);
    expect(taskEditRights(member, task({ created_by: undefined })).canEdit).toBe(false);
  });

  it("lets them take a free task, and give back only one they took", () => {
    expect(taskEditRights(member, task()).canTake).toBe(true);
    expect(taskEditRights(member, task({ assignee_user_id: "u-nathan" })).canTake).toBe(false);
    expect(taskEditRights(member, task({ assignee_email: "sub@site.test" })).canTake).toBe(false);

    const held = (over: object) =>
      taskEditRights(member, task({ assignee_user_id: ME, ...over })).canGiveBack;
    expect(held({ assigned_by: ME })).toBe(true);
    expect(held({ created_by: ME })).toBe(true);
    expect(held({ assigned_by: BOSS, created_by: ME })).toBe(false);
    expect(held({})).toBe(false);
  });

  it("offers a team member only themselves, and whoever already holds it", () => {
    const people = [BOSS, ME, "u-nathan"];
    const pick = (viewer: typeof member, t: ReturnType<typeof task> | null) =>
      pickableAssignees(people, (p) => p, taskEditRights(viewer, t), viewer, t?.assignee_user_id);
    expect(pick(member, null)).toEqual([ME]);
    expect(pick(member, task({ assignee_user_id: "u-nathan" }))).toEqual(["u-nathan"]);
    expect(pick({ userId: BOSS, role: "manager" }, null)).toEqual(people);
  });
});

describe("the database refusal", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/20270101000000_task_assign_managers_only.sql"),
    "utf8",
  );

  it("names the same roles and runs on every write", () => {
    expect(sql).toContain("NOT IN ('owner', 'admin', 'manager')");
    expect(sql).toContain("BEFORE INSERT OR UPDATE ON public.tasks");
  });

  it("is final on the phone, so a refused edit is not retried for an hour", () => {
    const messages = [...sql.matchAll(/'(Only [^']+\.)'/g)].map((m) => m[1]);
    expect(messages).toHaveLength(3);
    for (const message of messages) expect(isTaskRuleRefusal(message), message).toBe(true);
  });
});

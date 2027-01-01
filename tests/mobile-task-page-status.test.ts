import { describe, expect, it } from "vitest";
import { completionRights, taskDoneConfirm } from "../apps/mobile/src/api/record-edit-rules";

const none = { total: 0, remaining: 0 };
const ask = (over: Partial<Parameters<typeof taskDoneConfirm>[0]>) =>
  taskDoneConfirm({ title: "Clean up", who: "Jackson", isOverride: false, photos: none, ...over });

describe("who may mark a task done from its page", () => {
  const task = { assignedTo: "jackson", assignedBy: "aj" };

  it("lets a crew member finish a task assigned to them", () => {
    const rights = completionRights(task, { userId: "jackson", isManager: false });
    expect(rights).toMatchObject({ canComplete: true, isOverride: false });
  });

  it("tells another crew member whose task it is", () => {
    const rights = completionRights(task, { userId: "sam", isManager: false }, "Jackson");
    expect(rights.canComplete).toBe(false);
    expect(rights.reason).toContain("Only Jackson");
  });
});

describe("taskDoneConfirm", () => {
  it("asks nothing on your own task with no photos, or with one", () => {
    expect(ask({})).toBeNull();
    expect(ask({ photos: { total: 1, remaining: 1 } })).toBeNull();
    expect(ask({ photos: { total: 3, remaining: 0 } })).toBeNull();
  });

  it("says how many photos finishing the task also finishes", () => {
    expect(ask({ photos: { total: 3, remaining: 2 } })?.description).toContain("2 of its 3 photos");
  });

  it("names whose task it is when closing somebody else's", () => {
    const copy = ask({ isOverride: true, photos: { total: 1, remaining: 1 } });
    expect(copy?.title).toBe("Complete this for Jackson?");
    expect(copy?.description).toContain("Its photo will be marked done too.");
  });
});

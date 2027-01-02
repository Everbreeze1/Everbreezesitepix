import { describe, expect, it, vi } from "vitest";
import { ReportUndo, saveQuestion } from "@everlumen/shared";

/** Records each write in order; `fail` makes the named one come back refused. */
function client(fail?: string) {
  const calls: unknown[] = [];
  const answer = (call: unknown[]) => {
    calls.push(call);
    return Promise.resolve({ error: call[0] === fail ? { message: "no" } : null });
  };
  return {
    calls,
    from: (table: string) => ({
      delete: () => ({ in: (_c: string, ids: string[]) => answer(["delete", ids]) }),
      upsert: (rows: unknown) => answer(["upsert", rows]),
      update: (patch: unknown) => ({
        eq: (_c: string, id: string) => answer([`update ${table}`, id, patch]),
      }),
    }),
  };
}
const section = (id: string, position = 0) => ({ id, position, title: id, body: "old" });

describe("putting a report back", () => {
  it("returns each thing touched to its first value, and nothing else", async () => {
    const undo = new ReportUndo();
    undo.noteReport({ title: "A", photos_per_page: 2 }, { title: "B" });
    undo.noteReport({ title: "B", photos_per_page: 2 }, { title: "C" });
    undo.noteSection(section("s1"), { body: "new" });
    const db = client();
    await undo.revert(db, "r");
    expect(db.calls).toEqual([
      ["update project_report_sections", "s1", { body: "old" }],
      ["update project_reports", "r", { title: "A" }],
    ]);
    expect(undo.changed).toBe(false);
  });

  it("removes added sections and brings deleted ones back as they were", async () => {
    const undo = new ReportUndo();
    undo.noteAdded("new");
    undo.noteSection(section("new"), { title: "x" });
    undo.noteSection(section("s1", 1), { body: "changed" });
    undo.noteRemoved({ ...section("s1", 1), body: "changed" } as { id: string });
    undo.noteAdded("brief");
    undo.noteRemoved({ id: "brief" });
    const db = client();
    await undo.revert(db, "r");
    expect(db.calls).toEqual([
      ["delete", ["new"]],
      ["upsert", [section("s1", 1)]],
    ]);
  });

  it("never turns the public link on or off", () => {
    const undo = new ReportUndo();
    undo.noteReport({ revoked_at: null, allow_download: true }, { revoked_at: "x" });
    expect(undo.changed).toBe(false);
  });

  it("waits for a write on its way, and lets nothing follow it", async () => {
    const undo = new ReportUndo();
    undo.noteReport({ title: "A" }, { title: "B" });
    let land = () => {};
    void undo.track(new Promise<void>((resolve) => (land = resolve)));
    const db = client();
    const done = undo.revert(db, "r");
    await Promise.resolve();
    expect(undo.stopped).toBe(true);
    expect(db.calls).toEqual([]);
    land();
    await done;
    expect(db.calls).toHaveLength(1);
  });

  it("keeps the changes to try again when putting them back fails", async () => {
    const undo = new ReportUndo();
    undo.noteReport({ title: "A" }, { title: "B" });
    await expect(undo.revert(client("update project_reports"), "r")).rejects.toThrow("no");
    expect([undo.changed, undo.stopped]).toEqual([true, false]);
  });

  it("starts again from what was saved by hand", () => {
    const onChange = vi.fn();
    const undo = new ReportUndo(onChange);
    undo.noteReport({ title: "A" }, { title: "B" });
    undo.accept();
    expect(undo.changed).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe("the question", () => {
  it("names what was made, or the changes", () => {
    expect(saveQuestion("report").title).toBe("Save this report?");
    expect(saveQuestion("document").body).toContain("Documents");
    expect(saveQuestion(null).discard).toBe("Discard changes");
  });
});

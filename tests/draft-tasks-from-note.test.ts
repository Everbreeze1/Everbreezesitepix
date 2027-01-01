import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildDraftTasksMessage,
  draftTasksFromNoteInputSchema,
  parseDraftTasks,
} from "../apps/api/src/domains/ai/draft-tasks";
import { rpcRegistry } from "../apps/api/src/domains/rpc/registry";

/*
 * A note sorted into draft tasks (Aj, 2027-01-01: "keep AI for tasks smaller").
 *
 * The promises: nothing is saved and nobody is assigned until a person says so,
 * and a made-up priority or date never reaches the database. The switch and the
 * monthly limit are shared with templates and held by template-ai-edit.test.ts.
 */

const input = draftTasksFromNoteInputSchema.parse({
  note: "Drain is clogged, needs doing by Friday",
  today: "2027-01-01",
});
const parse = (tasks: unknown, reply = "") =>
  parseDraftTasks(JSON.stringify({ reply, tasks }), input);

describe("reading the model's answer", () => {
  it("turns it into drafts", () => {
    expect(
      parse([
        {
          title: "Clear  clogged drain",
          details: "Attic unit",
          priority: "high",
          due: "2027-01-08",
        },
      ]),
    ).toEqual({
      reply: "",
      tasks: [
        {
          title: "Clear clogged drain",
          description: "Attic unit",
          priority: "high",
          due_date: "2027-01-08",
        },
      ],
    });
  });

  it("drops a made-up priority, a date that is not one, and a day that has passed", () => {
    const { tasks } = parse([
      { title: "A", priority: "medium", due: "Friday" },
      { title: "B", priority: "low", due: "2027-02-31" },
      { title: "C", due: "2026-12-25" },
      { title: "D", due: "2027-01-01" },
      { title: "  " },
    ]);
    expect(tasks.map((t) => [t.title, t.priority, t.due_date])).toEqual([
      ["A", "normal", null],
      ["B", "low", null],
      ["C", "normal", null],
      ["D", "normal", "2027-01-01"],
    ]);
  });

  it("never carries a person, even if the model picks one", () => {
    const { tasks } = parse([{ title: "Replace belt", assignee: "Mike", assignee_user_id: "u1" }]);
    expect(Object.keys(tasks[0]).sort()).toEqual(["description", "due_date", "priority", "title"]);
  });

  it("says so when there is no work in the note, and refuses a broken answer", () => {
    expect(parse([], "That note is about lunch.").reply).toBe("That note is about lunch.");
    expect(parse(null).reply).toMatch(/no work/);
    expect(() => parseDraftTasks("Sure!", input)).toThrow(/Try again/);
  });
});

it("gives the model the weekday, so Friday can be worked out", () => {
  expect(buildDraftTasksMessage(input)).toContain("Today is Friday, 2027-01-01.");
});

it("is registered, and replays a retried request instead of paying twice", () => {
  expect(rpcRegistry.draftTasksFromNote).toMatchObject({ idempotent: true });
});

it("starts every draft unassigned", () => {
  const src = readFileSync(
    join(__dirname, "../apps/web/src/features/projects/components/TasksFromNote.tsx"),
    "utf8",
  );
  expect(src).toContain("assigneeUserId: null }))");
});

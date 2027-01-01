import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildChecklistEditMessage,
  editChecklistWithAiInputSchema,
  parseChecklistEdit,
} from "../apps/api/src/domains/ai/checklist-edit";
import { rpcRegistry } from "../apps/api/src/domains/rpc/registry";
import {
  assembleChecklist,
  firstChangedLine,
  itemsGone,
  lineState,
  linesToRows,
  startLines,
  type ChecklistAiItem,
} from "../apps/web/src/lib/checklist-ai";

/*
 * AI for checklist templates (Aj, 2027-01-01).
 *
 * The promises: an item nobody mentioned stays the same saved row, a made-up
 * answer type or unit never reaches the database, and what is new, changed or
 * gone is told truthfully. The switch and the monthly limit are shared with
 * documents and held by template-ai-edit.test.ts.
 */

const item = (label: string, over: Partial<ChecklistAiItem> = {}): ChecklistAiItem => ({
  label,
  item_type: "checkbox",
  required: false,
  unit: null,
  photo_required: false,
  ...over,
});
const LIST = [
  item("Filter condition", { item_type: "condition" }),
  item("Supply air temperature", { item_type: "numeric", unit: "°F" }),
  item("Coil cleaned"),
];
const input = (over: Record<string, unknown> = {}) =>
  editChecklistWithAiInputSchema.parse({ request: "Change it", name: "PM", items: LIST, ...over });
const answer = (items: unknown, over: Record<string, unknown> = {}) =>
  JSON.stringify({ reply: "Done.", name: null, items, ...over });
const parse = (items: unknown, over = {}, data = {}) =>
  parseChecklistEdit(answer(items, over), input(data));

describe("reading the model's answer", () => {
  it("writes a list from scratch, with a name", () => {
    const res = parse(
      [
        { label: "Filters replaced", type: "checkbox", photo: true, required: true },
        { label: "Return  air temperature", type: "numeric", unit: "°F" },
      ],
      { name: "RTU Spring Maintenance" },
      { items: [], name: undefined },
    );
    expect(res.name).toBe("RTU Spring Maintenance");
    expect(res.pieces).toEqual([
      { item: item("Filters replaced", { photo_required: true, required: true }) },
      { item: item("Return air temperature", { item_type: "numeric", unit: "°F" }) },
    ]);
  });

  it("keeps by number, and changes only the properties given", () => {
    const { pieces } = parse([{ keep: "1-2" }, { change: 3, photo: true }, { label: "Notes" }]);
    expect(pieces).toEqual([
      { keep: 0 },
      { keep: 1 },
      { item: item("Coil cleaned", { photo_required: true }), from: 2 },
      { item: item("Notes") },
    ]);
  });

  it("applies one property to a range, but never one wording", () => {
    const { pieces } = parse([{ change: "1-3", required: true }]);
    expect(pieces?.map((p) => "item" in p && p.item.label)).toEqual(LIST.map((i) => i.label));
    expect(() => parse([{ change: "1-3", label: "Same" }])).toThrow(/Try again/);
  });

  it("falls back to a tick for a made-up type, and drops a unit that has no number", () => {
    const { pieces } = parse([
      { keep: "1-3" },
      { label: "A", type: "photo", unit: "psi" },
      { label: "B", type: "numeric", unit: "a very long unit of measurement" },
      { label: "C", required: "yes" },
    ]);
    const made = pieces?.slice(3).map((p) => (p as { item: ChecklistAiItem }).item);
    expect(made?.[0]).toEqual(item("A"));
    expect(made?.[1].unit?.length).toBeLessThanOrEqual(16);
    expect(made?.[2]).toEqual(item("C"));
  });

  it("clears the unit when a number becomes something else", () => {
    const { pieces } = parse([{ keep: 1 }, { change: 2, type: "pass_fail" }, { keep: 3 }]);
    expect(pieces?.[1]).toMatchObject({ item: { item_type: "pass_fail", unit: null } });
  });

  it("refuses numbers that do not exist or come twice", () => {
    expect(() => parse([{ keep: "1-9" }])).toThrow(/Try again/);
    expect(() => parse([{ keep: "1-3" }, { change: 2, photo: true }])).toThrow(/Try again/);
    expect(() => parseChecklistEdit("Sure!", input())).toThrow(/Try again/);
  });

  it("treats no list, or the same list, as a reply only, and a rename as a change", () => {
    expect(parse(null, { reply: "Which unit?" }).pieces).toBeNull();
    expect(parse([{ keep: "1-3" }]).pieces).toBeNull();
    expect(parse([{ change: 1, type: "condition" }, { keep: "2-3" }]).pieces).toBeNull();
    expect(parse([{ keep: "1-3" }], { name: "Spring PM" })).toMatchObject({
      name: "Spring PM",
      pieces: [{ keep: 0 }, { keep: 1 }, { keep: 2 }],
    });
  });

  it("tells the model the items, the trade and the request", () => {
    const message = buildChecklistEditMessage(input({ trade: "HVAC" }));
    expect(message).toContain("[2] Supply air temperature (numeric, unit °F)");
    expect(message).toContain("Trade: HVAC");
    expect(message).toMatch(/REQUEST\nChange it$/);
  });
});

describe("putting the list together", () => {
  const rows = LIST.map((i, n) => ({ ...i, id: `row-${n}`, description: `help ${n}` }));
  const blank = (i: ChecklistAiItem) => ({ ...i, id: "", description: "" });

  it("keeps the saved rows, and says what is new, changed and gone", () => {
    const lines = assembleChecklist(
      [{ keep: 2 }, { item: item("Filter replaced"), from: 0 }, { item: item("Notes") }],
      startLines(rows),
    );
    expect(lines.map((l) => lineState(l, rows))).toEqual(["same", "changed", "new"]);
    expect(itemsGone(lines, rows)).toEqual(["Supply air temperature"]);
    expect(linesToRows(lines, rows, blank)).toEqual([
      rows[2],
      { ...rows[0], ...item("Filter replaced") },
      blank(item("Notes")),
    ]);
  });

  it("goes to the first item that changed, or where one was taken out", () => {
    const at = (pieces: Parameters<typeof assembleChecklist>[0]) =>
      firstChangedLine(assembleChecklist(pieces, startLines(rows)), rows);
    expect(at([{ keep: 0 }, { item: item("X"), from: 1 }, { keep: 2 }])).toBe(1);
    expect(at([{ keep: 0 }, { keep: 2 }])).toBe(1);
    expect(at([{ keep: 0 }, { keep: 1 }])).toBe(1);
  });

  it("still knows the original rows after a second request", () => {
    const first = assembleChecklist([{ item: item("New one") }, { keep: 1 }], startLines(rows));
    const second = assembleChecklist([{ keep: 1 }, { item: item("Newer"), from: 0 }], first);
    expect(second.map((l) => l.origin)).toEqual([1, null]);
    expect(itemsGone(second, rows)).toEqual(["Filter condition", "Coil cleaned"]);
  });
});

describe("where it is used", () => {
  it("is registered, and replays a retried request instead of paying twice", () => {
    expect(rpcRegistry.editChecklistWithAi?.idempotent).toBe(true);
  });

  it("is in both checklist editors, and both ask before leaving after an AI change", () => {
    for (const path of [
      "components/ChecklistLibraryContent.tsx",
      "pages/ChecklistTemplatesPage.tsx",
    ]) {
      const src = readFileSync(join(__dirname, "../apps/web/src/features/settings", path), "utf8");
      expect(src).toContain("<ChecklistAiReview");
      expect(src).toContain("<AiExitDialog");
      expect(src).toMatch(/if \(ai\.proposal \|\| \(ai\.keptAny &&/);
    }
  });
});

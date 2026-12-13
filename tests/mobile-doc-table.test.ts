import { describe, expect, it } from "vitest";
import { parseDoc } from "../apps/mobile/src/api/rich-doc";
import {
  cellInputKind,
  cellPrompt,
  nextEditableCell,
  parseDocTable,
  setTableCellText,
} from "../apps/mobile/src/lib/doc-table";

/*
 * Filling in a document's table boxes in the app. Jon, on an Android tablet
 * with a Service Call document, could not fill in any of the highlighted
 * boxes, because every table was a locked card. The tables below are the
 * shapes the trade templates use once their [Bracket] blanks are fields.
 */

const CUSTOMER =
  '<table><tbody><tr><th><p>Customer</p></th><th><p>Contact</p></th><th><p>Work order #</p></th></tr>' +
  '<tr><td><p><span data-fill-field="" data-label="Customer name"></span></p></td>' +
  '<td><p><span data-fill-field="" data-label="Phone"></span></p></td>' +
  '<td><p><span data-fill-field="" data-label="WO number"></span></p></td></tr></tbody></table>';

const READINGS =
  "<table><tbody><tr><th><p>Reading</p></th><th><p>Value</p></th><th><p>Notes</p></th></tr>" +
  "<tr><td><p>Compressor amps (A)</p></td><td><p></p></td><td><p></p></td></tr>" +
  "<tr><td><p><strong>Technician</strong></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>";

describe("parseDocTable", () => {
  it("reads blanks, empty cells and fixed labels", () => {
    const t = parseDocTable(CUSTOMER)!;
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0].every((c) => c.header && !c.editable)).toBe(true);
    expect(t.rows[1].map((c) => [c.kind, c.label])).toEqual([
      ["field", "Customer name"],
      ["field", "Phone"],
      ["field", "WO number"],
    ]);
    const r = parseDocTable(READINGS)!;
    expect(r.rows[1].map((c) => c.kind)).toEqual(["plain", "plain", "plain"]);
    expect(r.rows[2][0]).toMatchObject({ kind: "fixed", text: "Technician", editable: false });
  });

  it("leaves a table inside a table locked", () => {
    const nested = "<table><tr><td><table><tr><td></td></tr></table></td></tr></table>";
    expect(parseDocTable(nested)).toBe(null);
    expect(parseDocTable("<p>not a table</p>")).toBe(null);
  });

  it("finds the tables the app used to lock", () => {
    const blocks = parseDoc(`<h2>Visit</h2>${CUSTOMER}${READINGS}`);
    const raws = blocks.filter((b) => b.kind === "raw");
    expect(raws.length).toBe(2);
    for (const b of raws) expect(parseDocTable((b as { html: string }).html)).not.toBe(null);
  });
});

describe("setTableCellText", () => {
  it("fills a blank and keeps it a blank for the web", () => {
    const next = setTableCellText(CUSTOMER, 1, 0, "Jake & Sons");
    expect(next).toContain(
      '<span data-fill-field="" data-label="Customer name">Jake &amp; Sons</span>',
    );
    expect(parseDocTable(next)!.rows[1][0].text).toBe("Jake & Sons");
    // Nothing else moved.
    expect(next.replace("Jake &amp; Sons", "")).toBe(CUSTOMER);
  });

  it("fills an empty cell and can change it again", () => {
    const once = setTableCellText(READINGS, 1, 1, "12.5");
    expect(once).toContain("<td><p>12.5</p></td>");
    const twice = setTableCellText(once, 1, 1, "13");
    expect(parseDocTable(twice)!.rows[1][1].text).toBe("13");
    expect(setTableCellText(twice, 1, 1, "")).toBe(READINGS);
  });

  it("refuses a fixed or missing cell", () => {
    expect(setTableCellText(READINGS, 2, 0, "x")).toBe(READINGS);
    expect(setTableCellText(READINGS, 0, 0, "x")).toBe(READINGS);
    expect(setTableCellText(READINGS, 9, 9, "x")).toBe(READINGS);
  });
});

describe("prompts and order", () => {
  it("names each box and picks its keyboard", () => {
    const c = parseDocTable(CUSTOMER)!;
    expect(cellPrompt(c, c.rows[1][1])).toBe("Phone");
    expect(cellInputKind("Phone")).toBe("phone");
    const r = parseDocTable(READINGS)!;
    expect(cellPrompt(r, r.rows[1][1])).toBe("Value, Compressor amps (A)");
    expect(cellInputKind(cellPrompt(r, r.rows[1][1]))).toBe("number");
    expect(cellPrompt(r, r.rows[2][2])).toBe("Notes, Technician");
    expect(cellInputKind("Notes, Compressor amps (A)")).toBe("long");
    expect(cellInputKind("Customer name")).toBe("text");
  });

  it("walks across then down", () => {
    const r = parseDocTable(READINGS)!;
    expect(nextEditableCell(r, r.rows[1][2])).toMatchObject({ row: 2, col: 1 });
    expect(nextEditableCell(r, r.rows[2][2])).toBe(null);
  });
});

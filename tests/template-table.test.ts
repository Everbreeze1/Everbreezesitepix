import { describe, expect, it } from "vitest";
import { tableHtml } from "../apps/web/src/lib/template-table";

const count = (html: string, tag: string) => html.split(`<${tag}>`).length - 1;

describe("tables are added at the size asked for", () => {
  // "i am limited to only two items. that should be adjustable"
  it("gives a table its rows and columns, plus a header row", () => {
    const html = tableHtml("table", 7, 4);
    expect(count(html, "tr")).toBe(8);
    expect(count(html, "th")).toBe(4);
    expect(count(html, "td")).toBe(28);
  });

  it("numbers line items", () => {
    const html = tableHtml("items", 12);
    expect(count(html, "tr")).toBe(13);
    expect(html).toContain("<th>Qty</th>");
    expect(html).toContain("<td>12</td>");
  });
});

export const MAX_TABLE_ROWS = 30;
export const MAX_TABLE_COLUMNS = 8;

const ITEM_COLUMNS = ["#", "Item", "Qty", "Price"];

/** A blank table, or a numbered list of line items, with a header row on top. */
export function tableHtml(kind: "table" | "items", rows: number, columns = 3): string {
  const heads =
    kind === "items" ? ITEM_COLUMNS : Array.from({ length: columns }, (_, i) => `Column ${i + 1}`);
  const header = `<tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>`;
  const body = Array.from({ length: rows }, (_, r) => {
    const cells = heads.map((_h, c) => `<td>${kind === "items" && c === 0 ? r + 1 : ""}</td>`);
    return `<tr>${cells.join("")}</tr>`;
  }).join("");
  const title = kind === "items" ? "<h3>Line items</h3>" : "";
  return `${title}<table><tbody>${header}${body}</tbody></table><p></p>`;
}

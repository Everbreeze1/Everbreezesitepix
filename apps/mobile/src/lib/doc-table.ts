import { decodeHtmlText, encodeHtmlText, visibleText } from "../api/rich-doc";

/**
 * A document's table, read so its boxes can be filled in on the phone.
 *
 * Jon, on an Android tablet with a Service Call document: the highlighted
 * boxes (Customer, Phone, Work order #, readings, sign-off) could not be
 * filled in, because the app showed every table as a locked "change it on the
 * web" card. Those boxes are table cells: some hold a template blank
 * (`<span data-fill-field data-label="Customer name">`), most are an empty
 * `<p></p>`.
 *
 * This reads a table's cells and writes one cell's text back, touching
 * nothing else in the table's HTML, so the web, the PDF and the share link
 * see exactly the document they saw before, with the value in place. A table
 * this cannot read safely (a table inside a table) stays locked.
 *
 * Plain module, no React Native, so it can be tested on its own.
 */

export type TableCellKind =
  /** A template blank: the value goes inside the blank, which stays a blank on the web. */
  | "field"
  /** An empty or plain-text cell: the value replaces its one paragraph. */
  | "plain"
  /** Anything richer (bold row labels, photos): shown, not edited here. */
  | "fixed";

export type TableCell = {
  row: number;
  col: number;
  header: boolean;
  kind: TableCellKind;
  /** What the cell shows now. */
  text: string;
  /** A blank's own name ("Customer name"), when it has one. */
  label: string | null;
  editable: boolean;
};

export type DocTable = { rows: TableCell[][] };

type Located = TableCell & {
  /** Where the cell's content starts and ends in the table's HTML. */
  start: number;
  end: number;
};

const FIELD_CELL =
  /^(\s*<p\b[^>]*>\s*<span\b([^>]*\sdata-fill-field\b[^>]*)>)([^<]*)(<\/span>\s*<\/p>\s*)$/i;
const PLAIN_CELL = /^\s*(?:<p\b([^>]*)>([^<]*)<\/p>)?\s*$/i;

function attr(attrs: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i").exec(attrs);
  return m ? (decodeHtmlText(m[1]) ?? m[1]) : null;
}

function locate(html: string): Located[][] | null {
  if (!/^\s*<table\b/i.test(html)) return null;
  // One table only: a cell holding a table would end at the inner </td>.
  if ((html.match(/<table\b/gi) ?? []).length !== 1) return null;

  const rows: Located[][] = [];
  const re = /<tr\b[^>]*>|<(td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (!m[1]) {
      rows.push([]);
      continue;
    }
    const row = rows[rows.length - 1];
    if (!row) return null;
    const header = m[1].toLowerCase() === "th";
    const inner = m[2];
    const start = m.index + m[0].lastIndexOf("</") - inner.length;
    const end = start + inner.length;
    const base = { row: rows.length - 1, col: row.length, header, start, end };

    const field = FIELD_CELL.exec(inner);
    const fieldText = field ? decodeHtmlText(field[3]) : null;
    if (field && fieldText !== null && !header) {
      row.push({
        ...base,
        kind: "field",
        text: fieldText,
        label: attr(field[2], "data-label"),
        editable: true,
      });
      continue;
    }
    const plain = PLAIN_CELL.exec(inner);
    const plainText = plain ? decodeHtmlText(plain[2] ?? "") : null;
    if (plain && plainText !== null && !header) {
      row.push({ ...base, kind: "plain", text: plainText, label: null, editable: true });
      continue;
    }
    row.push({ ...base, kind: "fixed", text: visibleText(inner), label: null, editable: false });
  }
  const usable = rows.filter((r) => r.length > 0);
  return usable.length ? usable : null;
}

function strip(cell: Located): TableCell {
  return {
    row: cell.row,
    col: cell.col,
    header: cell.header,
    kind: cell.kind,
    text: cell.text,
    label: cell.label,
    editable: cell.editable,
  };
}

/** The table's cells, or null when this HTML is not a table that can be filled in here. */
export function parseDocTable(html: string): DocTable | null {
  const rows = locate(html);
  if (!rows) return null;
  if (!rows.some((r) => r.some((c) => c.editable))) return null;
  return { rows: rows.map((r) => r.map(strip)) };
}

/** The table's HTML with one cell's text replaced. Unchanged if that cell cannot be edited. */
export function setTableCellText(html: string, row: number, col: number, text: string): string {
  const rows = locate(html);
  const cell = rows?.[row]?.[col];
  if (!cell || !cell.editable) return html;
  const inner = html.slice(cell.start, cell.end);
  const value = encodeHtmlText(text.replace(/\s*\n\s*/g, " ").trim());
  let next: string;
  if (cell.kind === "field") {
    const m = FIELD_CELL.exec(inner)!;
    next = `${m[1]}${value}${m[4]}`;
  } else {
    const attrs = PLAIN_CELL.exec(inner)?.[1] ?? "";
    next = `<p${attrs}>${value}</p>`;
  }
  return html.slice(0, cell.start) + next + html.slice(cell.end);
}

/**
 * What to call a cell when asking for its value: the blank's own name, else
 * the column heading and the row's label ("Value, Compressor amps (A)").
 */
export function cellPrompt(table: DocTable, cell: TableCell): string {
  if (cell.label) return cell.label;
  const heading = table.rows[0]?.[cell.col];
  const column = heading && heading.header && heading.text ? heading.text : "";
  const first = table.rows[cell.row]?.[0];
  const rowLabel = cell.col > 0 && first && first.text && !first.editable ? first.text : "";
  const rowText =
    !rowLabel && cell.col > 0 && first && first.kind === "plain" && first.text ? first.text : "";
  return [column, rowLabel || rowText].filter(Boolean).join(", ") || "Fill in";
}

/** The next cell to fill after this one, reading across then down. */
export function nextEditableCell(table: DocTable, cell: TableCell): TableCell | null {
  for (const row of table.rows) {
    for (const c of row) {
      if (!c.editable) continue;
      if (c.row > cell.row || (c.row === cell.row && c.col > cell.col)) return c;
    }
  }
  return null;
}

export type CellInput = "text" | "long" | "number" | "phone";

/** Which keyboard a cell should bring up, read from its name and column. */
export function cellInputKind(prompt: string): CellInput {
  const l = prompt.toLowerCase();
  if (/\b(phone|tel|mobile|cell)\b/.test(l)) return "phone";
  if (
    /\b(notes?|description|findings?|recommendations?|recommended action|comments?)\b/.test(l)
  ) {
    return "long";
  }
  if (
    /\b(qty|quantity|count|amount|cost|price|total|psi|amps?|volts?|voltage|cfm|ppm|reading|temp|temperature)\b/.test(
      l,
    ) ||
    /[$%°µ]/.test(l)
  ) {
    return "number";
  }
  return "text";
}

import { SIGNATURE_SLOT_SRC, INITIALS_SLOT_SRC } from "./signature";

/**
 * Fields somebody fills in on a document: a check box, a date, a text box,
 * initials or a signature, each marked with whose it is.
 *
 * The first three are the blank the editors already have
 * (`<span data-fill-field data-label="...">`) with two more attributes:
 * `data-kind` says what it is and `data-for` who fills it in. Everything that
 * already stores, copies, empties or edits a blank therefore handles these too,
 * the phone app included. A ticked box holds the text "X", so it still reads as
 * ticked anywhere that only understands text.
 *
 * Initials and signatures are pictures (see signature.ts). Their `alt`,
 * "Customer initials", says whose.
 */

export type FormFieldKind = "check" | "date" | "text";
export type DocumentFieldKind = FormFieldKind | "initials" | "signature";

/** What a ticked box holds. */
export const CHECKED_TEXT = "X";

/** Offered first when choosing who fills a field in. */
export const DEFAULT_SIGNERS = ["Customer", "Technician"];

export const MAX_SIGNER_NAME = 40;

export function isFormFieldKind(value: unknown): value is FormFieldKind {
  return value === "check" || value === "date" || value === "text";
}

const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const LABELS: Record<FormFieldKind, string> = { check: "Check box", date: "Date", text: "Text" };

/** The markup for one new, empty field. */
export function documentFieldHtml(kind: DocumentFieldKind, who: string, label?: string): string {
  const name = escapeAttr(who.trim().slice(0, MAX_SIGNER_NAME) || DEFAULT_SIGNERS[0]);
  if (kind === "signature") {
    return `<img src="${SIGNATURE_SLOT_SRC}" width="280" height="84" alt="${name} signature">`;
  }
  if (kind === "initials") {
    return `<img src="${INITIALS_SLOT_SRC}" width="120" height="44" alt="${name} initials">`;
  }
  const text = escapeAttr(label ?? LABELS[kind]);
  return `<span data-fill-field="" data-label="${text}" data-kind="${kind}" data-for="${name}"></span>`;
}

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Everyone a document has a field for, in the order they first appear. */
export function documentSigners(html: string): string[] {
  const names: string[] = [];
  for (const m of html.matchAll(
    /\sdata-for="([^"]+)"|<img\b[^>]*\salt="([^"]+?) (?:signature|initials)"/gi,
  )) {
    const name = decode(m[1] ?? m[2]).trim();
    if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

const check = (who: string, label: string) => documentFieldHtml("check", who, label);
const row = (...cells: string[]) =>
  `<tr>${cells.map((c, i) => (i % 2 ? `<td><p>${c}</p></td>` : `<th><p>${c}</p></th>`)).join("")}</tr>`;
const signOff = (who: string) =>
  `<table><tbody>` +
  row(
    `${who} signature`,
    `<img src="${SIGNATURE_SLOT_SRC}" width="100%" height="96" alt="${who} signature">`,
  ) +
  row("Name", documentFieldHtml("text", who, "Name")) +
  row("Date", documentFieldHtml("date", who, "Date signed")) +
  `</tbody></table><p></p>`;

/**
 * Ready-made sections for the two sign-offs that lean on job photos. `photos`
 * is a row of empty photo spots, which each editor draws its own way.
 *
 * Plain statements of what is being approved, and no contract terms: those are
 * the contractor's own to add.
 */
export function changeOrderSectionHtml(photos: string): string {
  return (
    `<h2>Change order</h2>` +
    `<table><tbody>` +
    row("What we found", "[What we found]") +
    row("Work to add or change", "[Work to add or change]") +
    row("Change in price", "[Change in price]") +
    row("Change in schedule", "[Change in schedule]") +
    `</tbody></table>` +
    `<h3>Photos of the issue</h3>${photos}` +
    `<h3>Customer approval</h3>` +
    `<p>${check("Customer", "Seen the photos")} I have seen the photos above.</p>` +
    `<p>${check("Customer", "Approves the change")} I approve the work and the price change described above.</p>` +
    signOff("Customer")
  );
}

export function completionSectionHtml(photos: string): string {
  return (
    `<h2>Completion sign-off</h2>` +
    `<p>Work completed: [Work completed]</p>` +
    `<h3>Before and after</h3>${photos}` +
    `<h3>Customer sign-off</h3>` +
    `<p>${check("Customer", "Work is finished")} The work described above is finished.</p>` +
    `<p>${check("Customer", "Area left clean")} The work area was left clean.</p>` +
    `<p>${check("Customer", "Walked through")} The technician walked me through the finished work.</p>` +
    `<p>Anything left to do: ${documentFieldHtml("text", "Customer", "Anything left to do")}</p>` +
    signOff("Customer")
  );
}

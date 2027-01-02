import { CHECKED_TEXT, isFormFieldKind, type DocumentFieldKind } from "./document-fields";
import { isSignatureSlot, isSigned } from "./signature";

/**
 * Filling in a document that was sent for signature.
 *
 * A field is known by its place in the document: the first is 0, the next 1.
 * The document is frozen when it is sent, so the numbers the signer's page and
 * the server count are always the same. The server fills in only the fields
 * that belong to the person signing, whatever it is asked to do.
 */

export interface SigningField {
  index: number;
  kind: DocumentFieldKind;
  /** Whose it is, as the document says. */
  who: string;
  label: string;
  filled: boolean;
  /** Has to be filled in before they can finish. Always true of a signature. */
  required: boolean;
}

/** What someone has to agree to before they can sign. Kept with the signature. */
export const SIGNING_CONSENT =
  "I agree to sign this document electronically. I understand that my electronic signature counts the same as one on paper, and that I can ask for a paper copy instead.";

/** Long enough for a signature drawn at SIGNATURE_SIZE, and for nothing much bigger. */
export const MAX_SIGNATURE_CHARS = 300_000;
export const MAX_ANSWER_CHARS = 1000;

const FIELD_RE = /<span\b[^>]*\sdata-fill-field\b[^>]*>([\s\S]*?)<\/span>|<img\b[^>]*>/gi;
const PNG_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const encode = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (tag: string, name: string) =>
  decode(new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1] ?? "");

function readField(tag: string, inner: string | undefined, index: number): SigningField | null {
  if (inner === undefined) {
    const alt = attr(tag, "alt").trim();
    const image = { src: attr(tag, "src"), alt, photoId: attr(tag, "data-photo-id") };
    const m = /^(.*?)\s*\b(signature|initials)$/i.exec(alt);
    if (!m || !(isSignatureSlot(image) || isSigned(image))) return null;
    const kind = m[2].toLowerCase() as "signature" | "initials";
    return { index, kind, who: m[1].trim(), label: alt, filled: isSigned(image), required: true };
  }
  const open = tag.slice(0, tag.indexOf(">") + 1);
  const kind = attr(open, "data-kind");
  const who = attr(open, "data-for").trim();
  if (!isFormFieldKind(kind) || !who) return null;
  const filled = inner.replace(/<[^>]*>/g, "").trim() !== "";
  const required = attr(open, "data-required") === "true";
  return { index, kind, who, label: attr(open, "data-label"), filled, required };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Every field with the markup it was read from, for pdf-boxes.ts. */
export function signingFieldTags(
  html: string,
): { field: SigningField; attr: (name: string) => string; value: string }[] {
  const out: { field: SigningField; attr: (name: string) => string; value: string }[] = [];
  for (const m of html.matchAll(FIELD_RE)) {
    const field = readField(m[0], m[1], out.length);
    if (!field) continue;
    const open = m[0].slice(0, m[0].indexOf(">") + 1);
    const value =
      m[1] !== undefined
        ? decode(m[1].replace(/<[^>]*>/g, "")).trim()
        : field.filled
          ? attr(open, "src")
          : "";
    out.push({ field, attr: (name) => attr(open, name), value });
  }
  return out;
}

/** Every field marked with who fills it in, in order. */
export function signingFields(html: string): SigningField[] {
  return signingFieldTags(html).map((t) => t.field);
}

/** What somebody still has to sign or initial. */
export function missingSignatures(html: string, who: string): SigningField[] {
  return missingAnswers(html, who).filter((f) => f.kind === "signature" || f.kind === "initials");
}

/** A person is not done until everything they must sign or fill in is there. */
export function missingAnswers(html: string, who: string): SigningField[] {
  return signingFields(html).filter((f) => same(f.who, who) && !f.filled && f.required);
}

/**
 * The document with one person's answers in it. Throws on an answer to a field
 * that is not theirs, is already filled in, or does not fit the field.
 */
export function fillSigningFields(
  html: string,
  who: string,
  answers: Record<number, string>,
): string {
  const left = new Set(Object.keys(answers));
  let next = 0;
  const out = html.replace(FIELD_RE, (tag: string, inner: string | undefined) => {
    const field = readField(tag, inner, next);
    if (!field) return tag;
    next += 1;
    const key = String(field.index);
    if (!left.delete(key)) return tag;
    const value = answers[field.index].trim();
    if (!value) return tag;
    if (!same(field.who, who)) throw new Error("That field belongs to someone else.");
    if (field.filled) throw new Error("That field is already filled in.");

    if (field.kind === "signature" || field.kind === "initials") {
      if (value.length > MAX_SIGNATURE_CHARS || !PNG_RE.test(value)) {
        throw new Error("That signature could not be read. Please sign again.");
      }
      return tag.replace(/(\ssrc=")[^"]*(")/i, (_m, a: string, b: string) => `${a}${value}${b}`);
    }
    if (value.length > MAX_ANSWER_CHARS) throw new Error("That answer is too long.");
    if (field.kind === "check" && value !== CHECKED_TEXT) {
      throw new Error("A check box can only be ticked or left empty.");
    }
    return `${tag.slice(0, tag.indexOf(">") + 1)}${encode(value)}</span>`;
  });
  if (left.size > 0) throw new Error("That field is not in this document.");
  return out;
}

/** Each field numbered in the markup (`data-field="0"`), for the signer's page to find. */
export function markSigningFields(html: string): string {
  let next = 0;
  return html.replace(/\sdata-field="[^"]*"/gi, "").replace(FIELD_RE, (tag, inner) => {
    if (!readField(tag, inner, next)) return tag;
    return tag.replace(/^<(\w+)/, `<$1 data-field="${next++}"`);
  });
}

/**
 * Signature spots in a document: a box somebody signs with a finger or mouse.
 *
 * One is an image, like a photo spot, so every place that stores, cleans,
 * shares or prints a document already carries it. Unsigned, it is the "Tap to
 * sign" art below. Signed, its picture is the drawing itself, kept inside the
 * document as a PNG, so a signature can never be separated from what was
 * signed or expire like a link. Its `alt` ("Customer signature") says whose.
 */

/** In the art's own markup, so an empty spot is known by its address alone. */
const MARK = "signature-slot";

const slotSvg = (text: string) =>
  `<svg xmlns='http://www.w3.org/2000/svg' id='${MARK}' width='100%' height='100%'>` +
  `<rect x='1' y='1' width='99%' height='97%' rx='8' fill='rgb(246,247,249)' ` +
  `stroke='rgb(160,168,182)' stroke-dasharray='6 5'/>` +
  `<line x1='8%' y1='76%' x2='92%' y2='76%' stroke='rgb(160,168,182)'/>` +
  `<text x='50%' y='56%' font-family='sans-serif' font-size='13' font-weight='700' ` +
  `fill='rgb(100,108,124)' text-anchor='middle'>${text}</text>` +
  `</svg>`;

const slotSrc = (text: string) => `data:image/svg+xml;utf8,${encodeURIComponent(slotSvg(text))}`;

export const SIGNATURE_SLOT_SRC = slotSrc("Tap to sign");
/** Initials are a small signature, with an `alt` ending in "initials". */
export const INITIALS_SLOT_SRC = slotSrc("Initials");

const isInitials = (alt: unknown) => /\binitials$/i.test(String(alt ?? "").trim());

/** The empty spot that goes with an `alt`. */
export function emptySlotFor(alt: unknown): string {
  return isInitials(alt) ? INITIALS_SLOT_SRC : SIGNATURE_SLOT_SRC;
}

/** A ruled line with room above it: what a reader gets where nobody has signed. */
const SIGNATURE_LINE_SRC =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAABaAQMAAAA4v/leAAAABlBMVEX///9rcoDh8W/rAAAAAnRSTlMA/1uRIrUAAAAjSURBVHja7dAxEQAACASg75/WBlrBVQ8ikAAAAI/0Rnk6ZABIzyXMn2OeJgAAAABJRU5ErkJggg==";

/** The drawing is saved at this size, and the PDF keeps its shape. */
export const SIGNATURE_SIZE = { width: 600, height: 180 };

type ImageAttrs = { src?: unknown; alt?: unknown; photoId?: unknown };

export function isSignatureSlot({ src }: ImageAttrs): boolean {
  const s = String(src ?? "");
  return s.startsWith("data:image/svg+xml") && s.includes(MARK);
}

/** A spot somebody has signed. Never a photo, which has an id. */
export function isSigned({ src, alt, photoId }: ImageAttrs): boolean {
  return (
    !photoId &&
    /\b(?:signature|initials)$/i.test(String(alt ?? "").trim()) &&
    String(src ?? "").startsWith("data:image/png")
  );
}

const IMG_RE = /<img\b[^>]*>/gi;
const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1] ?? "";
const read = (tag: string): ImageAttrs => ({
  src: attr(tag, "src"),
  alt: attr(tag, "alt"),
  photoId: attr(tag, "data-photo-id"),
});
const withSrc = (tag: string, src: string) => tag.replace(/(\ssrc=")[^"]*(")/i, `$1${src}$2`);

/** For a copy or a template: the spots stay, whoever signed them does not. */
export function clearSignatures(html: string): string {
  return html.replace(IMG_RE, (tag) =>
    isSigned(read(tag)) ? withSrc(tag, emptySlotFor(read(tag).alt)) : tag,
  );
}

/** For a shared page or a PDF: an unsigned spot is a line to sign on. */
export function signatureLines(html: string): string {
  return html.replace(IMG_RE, (tag) =>
    isSignatureSlot(read(tag)) ? withSrc(tag, SIGNATURE_LINE_SRC) : tag,
  );
}

const PEOPLE = ["Technician", "Customer"];
const row = (cell: (who: string) => string) => `<tr>${PEOPLE.map(cell).join("")}</tr>`;

/**
 * The panel the editor's Add section menu inserts. One thing to a row: the PDF
 * runs the words in a cell together and puts its picture after them.
 */
export const SIGNATURE_PANEL_HTML =
  `<h3>Signatures</h3><table><tbody>` +
  row((who) => `<th><p>${who}</p></th>`) +
  row(
    (who) =>
      `<td><p><img src="${SIGNATURE_SLOT_SRC}" width="100%" height="96" alt="${who} signature"></p></td>`,
  ) +
  row((who) => `<td><p>Name: [${who} name]</p></td>`) +
  row(() => `<td><p>Date: [Date]</p></td>`) +
  `</tbody></table><p></p>`;

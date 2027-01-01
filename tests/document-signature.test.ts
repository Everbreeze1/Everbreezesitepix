import { describe, expect, it } from "vitest";
import {
  clearSignatures,
  isSignatureSlot,
  isSigned,
  SIGNATURE_PANEL_HTML,
  SIGNATURE_SLOT_SRC,
} from "../packages/shared/src/index";
import { sanitizePageHtml } from "../apps/api/src/domains/projects/sanitize-page-html";
import { stripPhotoSlots } from "../apps/api/src/domains/projects/pages";
import { isPhotoSlot } from "../apps/web/src/lib/tiptap-project-image";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
const spot = (src: string, alt = "Customer signature") =>
  `<p><img src="${src}" width="100%" height="96" alt="${alt}"></p>`;
const SEEDED_PHOTO = `<p><img src="data:image/svg+xml;utf8,%3Csvg%3E" width="48%" height="260" alt="Before"></p>`;

describe("signature spots", () => {
  it("are not photo spots, signed or not", () => {
    expect(isSignatureSlot({ src: SIGNATURE_SLOT_SRC })).toBe(true);
    expect(isPhotoSlot({ src: SIGNATURE_SLOT_SRC })).toBe(false);
    expect(isPhotoSlot({ src: "data:image/svg+xml;utf8,%3Csvg%3E" })).toBe(true);
    expect(isSigned({ src: PNG, alt: "Customer signature" })).toBe(true);
    expect(isSigned({ src: PNG, alt: "Logo" })).toBe(false);
    expect(isSigned({ src: PNG, alt: "Customer signature", photoId: "x" })).toBe(false);
  });

  it("come through the cleaner unchanged", () => {
    const html = SIGNATURE_PANEL_HTML + spot(PNG);
    const clean = sanitizePageHtml(html);
    expect(clean.split(SIGNATURE_SLOT_SRC)).toHaveLength(3);
    expect(clean).toContain(PNG);
  });

  it("give a reader a line where nobody signed, and the signature where somebody did", () => {
    const out = stripPhotoSlots(spot(SIGNATURE_SLOT_SRC) + spot(PNG) + SEEDED_PHOTO);
    expect(out).not.toContain("svg");
    expect(out.match(/<img/g)).toHaveLength(2);
    expect(out).toContain(PNG);
  });

  it("are emptied in a copy or a template, leaving other pictures alone", () => {
    const logo = spot(PNG, "Logo");
    expect(clearSignatures(spot(PNG) + logo)).toBe(spot(SIGNATURE_SLOT_SRC) + logo);
  });
});

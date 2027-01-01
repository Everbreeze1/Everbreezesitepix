import { describe, expect, it } from "vitest";
import {
  changeOrderSectionHtml,
  clearSignatures,
  completionSectionHtml,
  documentFieldHtml,
  documentSigners,
  INITIALS_SLOT_SRC,
  isSignatureSlot,
} from "../packages/shared/src/index";
import { sanitizePageHtml } from "../apps/api/src/domains/projects/sanitize-page-html";
import { blankFillFields } from "../apps/api/src/domains/projects/page-templates";
import { renderPagePdf } from "../apps/api/src/domains/projects/page-pdf";
import { parseTemplateEdit } from "../apps/api/src/domains/ai/template-edit";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

describe("fields somebody fills in", () => {
  it("come through the cleaner with their kind and owner", () => {
    const clean = sanitizePageHtml(`<p>${documentFieldHtml("check", "Customer", "Approved")}</p>`);
    expect(clean).toContain('data-kind="check"');
    expect(clean).toContain('data-for="Customer"');
    expect(clean).toContain('data-label="Approved"');
  });

  it("cannot be broken out of by a name", () => {
    const html = documentFieldHtml("text", `A"><script>x</script>`, `"b"`);
    expect(html).not.toContain("<script>");
    expect(documentSigners(html)).toEqual([`A"><script>x</script>`]);
  });

  it("list everyone who has one, once, in order", () => {
    const html =
      documentFieldHtml("date", "Customer") +
      documentFieldHtml("signature", "Property manager") +
      documentFieldHtml("initials", "customer") +
      `<img src="x" alt="Front door">`;
    expect(documentSigners(html)).toEqual(["Customer", "Property manager"]);
  });

  it("are emptied when a document becomes a template", () => {
    const ticked = documentFieldHtml("check", "Customer").replace("></span>", ">X</span>");
    expect(blankFillFields(ticked)).toBe(documentFieldHtml("check", "Customer"));
    const initialed = `<p><img src="${PNG}" alt="Customer initials"></p>`;
    expect(clearSignatures(initialed)).toContain(INITIALS_SLOT_SRC);
    expect(isSignatureSlot({ src: INITIALS_SLOT_SRC })).toBe(true);
  });

  it("print in the ready-made sections", async () => {
    const html = sanitizePageHtml(changeOrderSectionHtml("") + completionSectionHtml(""));
    expect(documentSigners(html)).toEqual(["Customer"]);
    const ticked = html.replace(/(data-kind="check"[^>]*>)/, "$1X");
    await expect(renderPagePdf("Change order", ticked)).resolves.toBeTruthy();
  });

  it("can be added by AI, always empty and never of a made-up kind", () => {
    const html =
      `<p><span data-fill-field data-kind="check" data-for="Customer" data-label="Ok">X</span> Ok</p>` +
      `<p><span data-fill-field data-kind="stamp" data-for="Customer" data-label="Seal"></span></p>` +
      `<p><img src="initials" width="120" height="44" alt="Customer initials"></p>`;
    const { pieces } = parseTemplateEdit(JSON.stringify({ reply: "Done.", document: [{ html }] }), {
      request: "add a check box",
      blocks: [],
    });
    const out = (pieces?.[0] as { html: string }).html;
    expect(out).toMatch(/data-kind="check"[^>]*><\/span> Ok/);
    expect(out).not.toContain("stamp");
    expect(out).toContain('src="initials"');
  });
});

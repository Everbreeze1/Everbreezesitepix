import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFRawStream } from "pdf-lib";
import {
  documentFieldHtml,
  fillSigningFields,
  SIGNATURE_PANEL_HTML,
} from "../packages/shared/src/index";
import { renderPagePdf } from "../apps/api/src/domains/projects/page-pdf";
import { sanitizePageHtml } from "../apps/api/src/domains/projects/sanitize-page-html";
import { signatureBoxSize } from "../apps/web/src/lib/signature-resize";

/** A 2 by 1 picture, so the size it is drawn at shows which side held it. */
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAC0lEQVR4nGNgQAYAAA4AAamRc7EAAAAASUVORK5CYII=";
const spot = (w: string, h: string, alt = "Customer signature") =>
  `<img src="${PNG}" width="${w}" height="${h}" alt="${alt}">`;

/** The size in points of each picture drawn, in order. */
async function drawnSizes(html: string): Promise<[number, number][]> {
  const { pdfBase64 } = await renderPagePdf("Contract", sanitizePageHtml(html), null, null);
  const doc = await PDFDocument.load(Buffer.from(pdfBase64, "base64"));
  const sizes: [number, number][] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || String(obj.dict).includes("/Image")) continue;
    let text = "";
    try {
      text = inflateSync(obj.contents).toString("latin1");
    } catch {
      continue;
    }
    for (const m of text.matchAll(
      /([\d.]+) 0 0 ([\d.]+) 0 0 cm\s+(?:1 0 0 1 0 0 cm\s+)?\/Image/g,
    )) {
      sizes.push([Math.round(Number(m[1])), Math.round(Number(m[2]))]);
    }
  }
  return sizes;
}

describe("the size of a signature box", () => {
  it("follows the drag, within limits, and fills its column when dragged across", () => {
    expect(signatureBoxSize(320.4, 110.2, 680)).toEqual({ width: "320", height: "110" });
    expect(signatureBoxSize(5, 5, 680)).toEqual({ width: "80", height: "32" });
    expect(signatureBoxSize(900, 900, 680)).toEqual({ width: "100%", height: "300" });
  });

  it("is the size it prints at, alone or beside another", async () => {
    expect(await drawnSizes(`<p>${spot("400", "400")}</p>`)).toEqual([[300, 150]]);
    expect(await drawnSizes(`<p>${spot("200", "200")}</p>`)).toEqual([[150, 75]]);
    expect(await drawnSizes(`<p>${spot("200", "200")} ${spot("80", "80")}</p>`)).toEqual([
      [150, 75],
      [60, 30],
    ]);
  });

  it("is the size it prints at inside a table, and never wider than its cell", async () => {
    const table = (img: string) =>
      `<table><tbody><tr><td><p>${img}</p></td><td><p>Date</p></td></tr></tbody></table>`;
    expect(await drawnSizes(table(spot("160", "160")))).toEqual([[120, 60]]);
    const [[width]] = await drawnSizes(table(spot("2000", "300")));
    expect(width).toBeLessThan(256);
  });

  it("is kept when the customer signs", () => {
    const html = `<p>${documentFieldHtml("signature", "Customer")}</p>`
      .replace('width="280"', 'width="420"')
      .replace('height="84"', 'height="150"');
    const signed = fillSigningFields(sanitizePageHtml(html), "Customer", { 0: PNG });
    expect(signed).toContain(PNG);
    expect(signed).toContain('width="420" height="150"');
    expect(SIGNATURE_PANEL_HTML).toContain('width="100%"');
  });
});

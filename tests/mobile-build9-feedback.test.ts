import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDoc, rawImages, isTextBlock } from "../apps/mobile/src/api/rich-doc";

/* Aj, 2026-12-25, after trying build 9 on an iPhone. */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("a daily log opens to be read", () => {
  it("finds every photo in the strip a session writes, with its signed link", () => {
    const html =
      `<h2>09:29 - Photos captured</h2><ul><li><p>Arrived on site</p></li></ul>` +
      `<p><img data-photo-id="${A}" src="https://x.test/a?t=1&amp;u=2" width="180" height="135">` +
      `<img data-photo-id="${B}" src="" width="180" height="135"></p>`;
    const raw = parseDoc(html).filter((block) => !isTextBlock(block));
    expect(raw).toHaveLength(1);
    expect(raw[0].kind === "raw" ? rawImages(raw[0].html) : []).toEqual([
      { photoId: A, src: "https://x.test/a?t=1&u=2" },
      { photoId: B, src: null },
    ]);
  });

  it("finds none in a block without pictures", () => {
    expect(rawImages("<table><tr><td>1</td></tr></table>")).toEqual([]);
  });

  it("shows the reader first, with Edit to change it", () => {
    const page = read("apps/mobile/app/(app)/page/[pageId].tsx");
    expect(page).toContain('page.source_template === "daily_log" && !editing');
    expect(page).toContain("<DocReader");
    expect(page).toContain('label="Edit"');
  });
});

describe("a report from selected photos", () => {
  it("is on the fixed row, not in the part that scrolls sideways", () => {
    const bar = read("apps/mobile/src/components/PhotoBulkBar.tsx");
    const report = bar.indexOf('start("report")');
    expect(report).toBeGreaterThan(-1);
    expect(report).toBeLessThan(bar.indexOf("<ScrollView"));
  });
});

describe("annotating an upright photo", () => {
  it("turns the pixels upright before measuring or drawing the photo", () => {
    const src = read("apps/mobile/src/components/annotator/PhotoAnnotator.tsx");
    const load = src.slice(src.indexOf("// ---- load"), src.indexOf("// ---- layout"));
    expect(load.indexOf("uprightCopy(local)")).toBeGreaterThan(-1);
    expect(load.indexOf("uprightCopy(local)")).toBeLessThan(load.indexOf("imageSize(local)"));
  });
});

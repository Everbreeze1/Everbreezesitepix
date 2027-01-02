import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { photoEvidenceHtml } from "../apps/api/src/domains/projects/page-generate";
import {
  isTextBlock,
  opensToRead,
  parseDoc,
  rawFigures,
  rawImages,
} from "../apps/mobile/src/api/rich-doc";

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
    expect(opensToRead("daily_log", "")).toBe(true);
    expect(page).toContain("if (locked || (readsFirst && !editing)) {");
    expect(page).toContain("<DocReader");
    expect(page).toContain('label="Edit"');
  });
});

/* Aj, 2026-12-31: "the report gets generated, but I don't see any pictures". */
describe("a generated report opens with its photos", () => {
  const photos = [
    { id: A, caption: "Failed insulation", takenAt: "2026-12-31T12:00:00Z" },
    { id: B, caption: "Blower fan", takenAt: "2026-12-31T12:00:00Z" },
  ];

  it("reads every photo with its own caption, at any photos per page", () => {
    for (const perPage of [1, 2, 3, 4] as const) {
      const figures = parseDoc(photoEvidenceHtml(photos, perPage)).flatMap((block) =>
        isTextBlock(block) ? [] : rawFigures(block.html).figures,
      );
      expect(figures.map((f) => f.photoId)).toEqual([A, B]);
      expect(figures[0].caption).toContain("Failed insulation");
      expect(figures[0].caption).not.toContain("Blower fan");
      expect(figures[1].caption).toContain("Blower fan");
    }
  });

  it("opens to read only when there is a photo to show", () => {
    expect(opensToRead("report", photoEvidenceHtml(photos, 2))).toBe(true);
    expect(opensToRead("report", "<h2>Summary</h2><p>Words</p>")).toBe(false);
    expect(opensToRead(null, photoEvidenceHtml(photos, 2))).toBe(false);
  });

  it("leaves out empty template slots and keeps words above the photos", () => {
    const slot = '<img src="data:image/svg+xml;utf8,x">';
    expect(rawFigures(`<p>Before ${slot}</p><p><img data-photo-id="${A}" src=""></p>`)).toEqual({
      lead: "Before",
      figures: [{ photoId: A, src: null, caption: "" }],
    });
  });
});

describe("a report from selected photos", () => {
  it("is on the bar itself, and nothing on the bar scrolls sideways", () => {
    const bar = read("apps/mobile/src/components/PhotoBulkBar.tsx");
    expect(bar).toMatch(/start\("report"\)/);
    expect(bar).not.toMatch(/ScrollView/);
  });

  it("asks before the selected photos go to Trash", () => {
    const bar = read("apps/mobile/src/components/PhotoBulkBar.tsx");
    expect(bar).toMatch(/onPress=\{confirmTrash\}/);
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

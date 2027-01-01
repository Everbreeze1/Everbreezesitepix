import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { uncoveredPhotoIds } from "../packages/shared/src/photo-versions";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const copy = (id: string, annotated_from: string | null, covers_original: boolean) => ({
  id,
  annotated_from,
  covers_original,
});

describe("covering part of a photo keeps the original from customers", () => {
  it("leaves out the original and the copies that cover nothing", () => {
    const hidden = uncoveredPhotoIds([
      copy("covered", "original", true),
      copy("arrow", "original", false),
      copy("other-arrow", "other", false),
    ]);
    expect([...hidden].sort()).toEqual(["arrow", "original"]);
  });

  it("hides nothing for ordinary annotations", () => {
    expect(uncoveredPhotoIds([copy("arrow", "original", false)]).size).toBe(0);
    expect(uncoveredPhotoIds([copy("covered", null, true)]).size).toBe(0);
  });

  it("is applied to the public project link, and fails closed", () => {
    const src = read("apps/api/src/domains/projects/public-share.ts");
    expect(src).toContain("!uncovered.has(r.id)");
    expect(src).toContain("throw copies.error");
  });

  it("is recorded by both website save paths and the app", () => {
    for (const page of ["gallery/pages/GalleryPage", "projects/pages/ProjectDetailPage"]) {
      expect(read(`apps/web/src/features/${page}.tsx`)).toContain("linkAnnotatedCopy(copy.id,");
    }
    expect(read("apps/mobile/app/(app)/photo/[id]/annotate.tsx")).toContain(
      "coversOriginal: out.covers",
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  filterPhotos,
  normalizedPhase,
  phaseFilterLabel,
  photoGridColumns,
  photoTagCounts,
  toggleTag,
} from "../apps/mobile/src/api/photo-filter-view";
import { draftToPatch, labelsPatch } from "../apps/mobile/src/api/project-patch";

/*
 * The project screen's web-parity pieces: the grid's tag filter and the
 * label and stage rules on a project edit.
 */

const photo = (phase: string | null, tags: string[] | null) => ({ phase, tags });

describe("project photo filters", () => {
  const photos = [
    photo("before", ["roof", "leak"]),
    photo("after", ["roof"]),
    photo(null, null),
    photo("weird", ["leak"]),
  ];

  it("treats anything but before and after as untagged", () => {
    expect(normalizedPhase("weird")).toBe("untagged");
    expect(normalizedPhase(null)).toBe("untagged");
    expect(filterPhotos(photos, { phase: "untagged", tags: [], logic: "or" })).toHaveLength(2);
  });

  it("matches any tag with Or and every tag with And", () => {
    expect(
      filterPhotos(photos, { phase: "all", tags: ["roof", "leak"], logic: "or" }),
    ).toHaveLength(3);
    expect(
      filterPhotos(photos, { phase: "all", tags: ["roof", "leak"], logic: "and" }),
    ).toHaveLength(1);
  });

  it("counts tags most used first", () => {
    expect(photoTagCounts(photos)).toEqual([
      { tag: "leak", count: 2 },
      { tag: "roof", count: 2 },
    ]);
  });

  it("toggles a tag and counts the active filters", () => {
    expect(toggleTag(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleTag(["a", "b"], "a")).toEqual(["b"]);
    expect(activeFilterCount({ phase: "all", tags: [], media: "all" })).toBe(0);
    expect(activeFilterCount({ phase: "all", tags: ["a"], media: "videos" })).toBe(2);
    // The phase has no row of its own any more, so the dot menu has to count it.
    expect(activeFilterCount({ phase: "before", tags: [], media: "all" })).toBe(1);
    expect(phaseFilterLabel("before")).toBe("Before work");
  });
});

describe("project photo grid size", () => {
  it("draws two big photos across an upright phone, three on Small, one on Large", () => {
    // Content widths of an iPhone SE, 15 and 15 Pro Max, less the gutters.
    for (const width of [288, 361, 398]) {
      expect(photoGridColumns(width, "md", true)).toBe(2);
      expect(photoGridColumns(width, "sm", true)).toBe(3);
      expect(photoGridColumns(width, "lg", true)).toBe(1);
    }
  });

  it("fits more across a phone on its side and leaves tablets as they were", () => {
    expect(photoGridColumns(700, "md", true)).toBe(4);
    expect(photoGridColumns(788, "md", false)).toBe(7);
  });
});

describe("project labels and stage-owned status", () => {
  it("trims and de-duplicates labels case-insensitively", () => {
    expect(labelsPatch([" Roofing ", "roofing", "", "Warranty"])).toEqual({
      labels: ["Roofing", "Warranty"],
    });
  });

  it("leaves status out when a pipeline stage owns it", () => {
    const draft = {
      name: "Job",
      street: null,
      city: null,
      state: null,
      zip: null,
      client_name: null,
      status: "on_hold" as const,
    };
    expect("status" in draftToPatch(draft, { statusFromStage: true })).toBe(false);
    expect(draftToPatch(draft).status).toBe("on_hold");
    expect("description" in draftToPatch(draft)).toBe(false);
    expect(draftToPatch({ ...draft, description: "  " }).description).toBeNull();
  });
});

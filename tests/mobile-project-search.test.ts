import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  commonMarks,
  matchingMarks,
  normalizeSearch,
  projectSearchRank,
} from "../apps/mobile/src/api/project-search";

/*
 * Project search.
 *
 * Aj, 2026-12-28: "we should also have a search function anywhere on the app,
 * so we can search for any project based on their label or tags."
 */

const APP = "apps/mobile/app/(app)";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const job = {
  name: "70 Groth Circle",
  client: "Gift",
  address: "70 Groth Cir · Sacramento, CA · 95834",
  labels: ["Kitchen Remodel"],
  tags: ["water-damage"],
};

describe("what a search finds", () => {
  it("matches a label, a tag, the name, the client and the address", () => {
    for (const query of ["remodel", "water", "groth", "gift", "sacramento", "95834"]) {
      expect(projectSearchRank(job, query), query).not.toBeNull();
    }
    expect(projectSearchRank(job, "plumbing")).toBeNull();
  });

  it("ignores case, hyphens and a leading #", () => {
    expect(normalizeSearch("  #Water_Damage ")).toBe("water damage");
    for (const query of ["WATER DAMAGE", "water-damage", "#water-damage", "kitchen-remodel"]) {
      expect(projectSearchRank(job, query), query).toBe(1);
    }
  });

  it("needs every word, wherever each one is", () => {
    expect(projectSearchRank(job, "remodel sacramento")).toBe(2);
    expect(projectSearchRank(job, "remodel oakland")).toBeNull();
  });

  it("ranks the name above a label or tag", () => {
    expect(projectSearchRank({ name: "Roof repair" }, "roof")).toBe(0);
    expect(projectSearchRank({ name: "Main St", labels: ["Roof"] }, "roof")).toBe(1);
  });

  it("lets everything through when nothing is typed", () => {
    expect(projectSearchRank(job, "  ")).toBe(0);
    expect(matchingMarks(["Roof"], "")).toEqual([]);
  });

  it("copes with a project that has nothing filled in", () => {
    expect(projectSearchRank({ name: "A", labels: null }, "roof")).toBeNull();
  });
});

describe("the labels and tags offered first", () => {
  it("puts the most used first and lists a shared name once, as the label", () => {
    const marks = commonMarks(
      [
        { labels: ["Roof"], tags: ["roof", "leak"] },
        { labels: null, tags: ["leak"] },
        { labels: ["Urgent"], tags: ["leak"] },
      ],
      2,
    );
    expect(marks).toEqual([
      { name: "leak", kind: "tag" },
      { name: "Roof", kind: "label" },
    ]);
  });
});

describe("where the search is", () => {
  it("is beside the menu in every header that has one", () => {
    const menu = read("apps/mobile/src/components/AppMenu.tsx");
    expect(menu).toContain("{search ? <ProjectSearchButton /> : null}");
    for (const file of [
      `${APP}/(tabs)/index.tsx`,
      `${APP}/(tabs)/gallery.tsx`,
      `${APP}/pipelines.tsx`,
      "apps/mobile/src/components/ProjectSubPageHeader.tsx",
    ]) {
      expect(read(file), file).toContain("<ProjectSearchButton");
    }
    expect(read(`${APP}/project/[id]/index.tsx`)).toContain('router.push("/search")');
  });

  it("is not doubled up where the page's own search already finds projects", () => {
    // Jon, 2026-10-01: no duplicate search boxes on a page.
    const projects = read(`${APP}/(tabs)/projects.tsx`);
    expect(projects).not.toContain("ProjectSearchButton");
    expect(projects).toContain("projectSearchRank(");
    expect(read(`${APP}/search.tsx`)).toContain("withMenu(undefined, { search: false })");
  });

  it("reads tags put on photos by the app as well as the website's project tags", () => {
    const api = read("apps/mobile/src/api/project-tags.ts");
    expect(api).toContain('.from("project_tags")');
    expect(api).toContain('.from("photos")');
  });
});

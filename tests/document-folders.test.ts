import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  childFolders,
  folderPath,
  folderSummary,
  folderTargets,
  folderTrail,
} from "../apps/web/src/lib/document-folders";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const f = (id: string, name: string, parentId: string | null = null) => ({
  id,
  name,
  parentId,
  createdAt: "2026-12-31T00:00:00Z",
});

const TREE = [
  f("contracts", "Contracts"),
  f("permits", "Permits"),
  f("signed", "Signed", "contracts"),
  f("y2026", "2026", "signed"),
];

describe("document folders as a tree", () => {
  it("lists only what sits directly in a folder", () => {
    expect(childFolders(TREE, null).map((x) => x.id)).toEqual(["contracts", "permits"]);
    expect(childFolders(TREE, "contracts").map((x) => x.id)).toEqual(["signed"]);
    expect(childFolders(TREE, "y2026")).toEqual([]);
  });

  it("keeps a folder visible when its parent is missing", () => {
    expect(childFolders([f("a", "A", "gone")], null).map((x) => x.id)).toEqual(["a"]);
  });

  it("treats folders from an API without parentId as top level", () => {
    const old = [{ id: "a", name: "A", createdAt: "" }];
    expect(childFolders(old, null)).toHaveLength(1);
  });

  it("names the way down to a folder", () => {
    expect(folderTrail(TREE, "y2026").map((x) => x.id)).toEqual(["contracts", "signed", "y2026"]);
    expect(folderPath(TREE, "y2026")).toBe("Contracts / Signed / 2026");
    expect(folderTrail(TREE, null)).toEqual([]);
    expect(folderTrail(TREE, "gone")).toEqual([]);
  });

  it("does not hang on a loop", () => {
    expect(folderTrail([f("a", "A", "b"), f("b", "B", "a")], "a")).toHaveLength(2);
  });

  it("never offers a folder itself or anything beneath it as a destination", () => {
    expect(folderTargets(TREE, null, "contracts").map((t) => t.id)).toEqual(["permits"]);
    expect(folderTargets(TREE, "contracts", "signed").map((t) => t.id)).toEqual([null, "permits"]);
  });

  it("leaves out where a document already is", () => {
    expect(folderTargets(TREE, "signed").map((t) => t.label)).toEqual([
      "Top level",
      "Contracts",
      "Contracts / Signed / 2026",
      "Permits",
    ]);
  });

  it("says what a folder holds", () => {
    expect(folderSummary(0, 0)).toBe("Empty");
    expect(folderSummary(1, 3)).toBe("1 folder, 3 documents");
  });
});

describe("subfolders before their SQL has run", () => {
  it("the tree falls back to the old columns and says nesting is off", () => {
    const src = read("apps/api/src/domains/projects/pages.ts");
    expect(src).toMatch(/isMissingColumn\(nested\.error\)/);
    expect(src).toContain("subfolders: folderResult.subfolders");
  });

  it("the Documents tab only offers a subfolder when the server can make one", () => {
    const src = read("apps/web/src/features/projects/components/ProjectDocuments.tsx");
    expect(src).toContain("(currentFolderId === null || subfolders) && (");
  });
});

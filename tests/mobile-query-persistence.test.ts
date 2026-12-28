import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canPersistQuery } from "../apps/mobile/src/lib/query-persistence";

/*
 * The app keeps query results on the phone as JSON, and JSON turns a Map into
 * `{}`. The Walkthroughs list held its authors in one, so it opened the first
 * time and showed "Something broke" on every launch after (Aj, 2026-12-28).
 * The checklist screen held its photo counts the same way.
 */

const read = (path: string) => readFileSync(join(__dirname, "../apps/mobile", path), "utf8");

const query = (data: unknown, key = "anything", status = "success") => ({
  queryKey: [key],
  state: { status, data },
});

describe("what is kept on the phone", () => {
  it("keeps plain answers", () => {
    expect(canPersistQuery(query([{ id: "a" }]))).toBe(true);
    expect(canPersistQuery(query({ a: "b" }))).toBe(true);
    expect(canPersistQuery(query(null))).toBe(true);
  });

  it("never keeps a Map or a Set, which JSON empties", () => {
    expect(JSON.stringify(new Map([["a", 1]]))).toBe("{}");
    expect(canPersistQuery(query(new Map([["a", 1]])))).toBe(false);
    expect(canPersistQuery(query(new Set(["a"])))).toBe(false);
  });

  it("never keeps signed photo links or a failed read", () => {
    expect(canPersistQuery(query({}, "photo-urls"))).toBe(false);
    expect(canPersistQuery(query(undefined, "anything", "error"))).toBe(false);
  });

  it("is the rule the app uses", () => {
    expect(read("app/_layout.tsx")).toContain("shouldDehydrateQuery: canPersistQuery");
  });
});

describe("the two screens that broke read a plain object", () => {
  it("walkthrough authors", () => {
    expect(read("src/api/walkthroughs.ts")).toContain("Promise<Record<string, string>>");
    const screen = read("app/(app)/project/[id]/walkthroughs.tsx");
    expect(screen).toContain("authorsQuery.data?.[item.id]");
    expect(screen).not.toContain("authorsQuery.data?.get");
  });

  it("checklist photo counts", () => {
    const screen = read("app/(app)/checklist/[id].tsx");
    expect(screen).toContain("Object.fromEntries(addCounts(");
    expect(screen).toContain("new Map(Object.entries(photosQuery.data))");
  });
});

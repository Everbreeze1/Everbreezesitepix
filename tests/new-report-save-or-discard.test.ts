import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimNewReport,
  isNewReport,
  keepNewReport,
  markNewReport,
  releaseNewReport,
} from "../apps/mobile/src/lib/new-reports";

const admin = vi.hoisted(() => ({ deleted: [] as string[] }));
vi.mock("../apps/api/src/lib/supabase", async (original) => ({
  ...(await original<object>()),
  getSupabaseAdmin: () => ({
    from: () => ({
      delete: () => ({
        eq: (_c: string, id: string) => ({
          eq: async () => {
            admin.deleted.push(id);
            return { error: null };
          },
        }),
      }),
    }),
  }),
}));

const { deleteProjectPageService } = await import("../apps/api/src/domains/projects/pages");

const PAGE = "11111111-1111-4111-8111-111111111111";

/** A caller whose delete removes `removed` rows and who can read `page`. */
function caller(removed: number, page: { created_by: string; created_at: string } | null) {
  return {
    userId: "me",
    supabase: {
      from: () => ({
        delete: () => ({
          eq: () => ({
            select: async () => ({ data: Array(removed).fill({ id: PAGE }), error: null }),
          }),
        }),
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: page }) }) }),
      }),
    },
  } as never;
}

describe("discarding a page", () => {
  beforeEach(() => {
    admin.deleted = [];
  });
  const now = () => new Date().toISOString();

  it("leaves it to the caller's own permission when that works", async () => {
    await deleteProjectPageService(caller(1, null), { pageId: PAGE });
    expect(admin.deleted).toEqual([]);
  });

  it("lets restricted crew throw away a page they just made", async () => {
    await deleteProjectPageService(caller(0, { created_by: "me", created_at: now() }), {
      pageId: PAGE,
    });
    expect(admin.deleted).toEqual([PAGE]);
  });

  it.each([
    ["someone else's page", { created_by: "other", created_at: now() }],
    ["their own older page", { created_by: "me", created_at: "2026-01-01T00:00:00Z" }],
  ])("refuses %s, rather than saying it went", async (_what, page) => {
    await expect(deleteProjectPageService(caller(0, page), { pageId: PAGE })).rejects.toThrow(
      /permission/,
    );
    expect(admin.deleted).toEqual([]);
  });
});

describe("the phone's mark on a new report", () => {
  const reader = Symbol("reader");
  const editor = Symbol("editor");

  it("asks once, on the first screen to open it", () => {
    markNewReport("a");
    expect(claimNewReport("a", reader)).toBe(true);
    expect(claimNewReport("a", editor)).toBe(false);
    releaseNewReport("a", editor);
    expect(isNewReport("a")).toBe(true);
    releaseNewReport("a", reader);
    expect(isNewReport("a")).toBe(false);
  });

  it("does not ask about a saved report, or one opened from the list", () => {
    markNewReport("b");
    keepNewReport("b");
    expect(claimNewReport("b", reader)).toBe(false);
    expect(claimNewReport("from-the-list", reader)).toBe(false);
  });
});

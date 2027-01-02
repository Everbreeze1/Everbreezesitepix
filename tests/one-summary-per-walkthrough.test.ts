import { beforeEach, describe, expect, it, vi } from "vitest";

/* One summary per walkthrough: written once, then edited. */
const DB = { summaries: [] as any[], links: [] as any[], transcript: "", aiDown: false, writes: 0 };

const supabase = {
  from(table: string) {
    const filters: Array<[string, unknown]> = [];
    let patch: any = null;
    let insert: any = null;
    const result = () => {
      if (table === "walkthroughs")
        return {
          data: { id: "w1", project_id: "p1", title: "Attic", transcript: DB.transcript },
          error: null,
        };
      if (table === "projects") return { data: { id: "p1", name: "Oak Street" }, error: null };
      if (table === "walkthrough_photos") return { data: DB.links, error: null };
      if (table !== "walkthrough_summaries") return { data: [], error: null };
      if (insert) {
        const row = { id: `s${DB.summaries.length + 1}`, updated_at: "t0", ...insert };
        DB.summaries.unshift(row);
        return { data: row, error: null };
      }
      const rows = DB.summaries.filter((r) => filters.every(([c, v]) => r[c] === v));
      if (patch) rows.forEach((r) => Object.assign(r, patch, { updated_at: `${r.updated_at}+` }));
      return { data: rows, error: null };
    };
    const one = async () => {
      const r = result();
      return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
    };
    const chain: any = {
      select: () => chain,
      order: () => chain,
      limit: () => chain,
      in: () => chain,
      eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
      update: (p: any) => ((patch = p), chain),
      insert: (p: any) => ((insert = p), chain),
      single: one,
      maybeSingle: one,
      then: (ok: any, no: any) => Promise.resolve(result()).then(ok, no),
    };
    return chain;
  },
};

vi.mock("../apps/api/src/lib/supabase", () => ({ getSupabaseAdmin: () => supabase }));
vi.mock("../apps/api/src/domains/ai/service", async (importOriginal) => {
  const answer = async () => {
    DB.writes++;
    if (DB.aiDown) throw new Error("AI unavailable");
    return "## Overview\n\nCoil cleaned.";
  };
  return {
    ...((await importOriginal()) as object),
    chatComplete: answer,
  };
});

const { generateSummaryForWalkthroughService, updateWalkthroughSummaryService } =
  await import("../apps/api/src/domains/walkthroughs/summaries");

const ctx = { supabase, userId: "u1" } as any;
const generate = (force = false) =>
  generateSummaryForWalkthroughService(ctx, { walkthroughId: "w1", force } as any);
const snap = (id: string) => ({ photo_id: id, offset_seconds: 1, spoken_note: null, position: 0 });

beforeEach(() => {
  DB.summaries = [];
  DB.links = [snap("a")];
  DB.transcript = "I cleaned the coil.";
  DB.aiDown = false;
  DB.writes = 0;
});

describe("one summary per walkthrough", () => {
  it("is not written again, even when an older app asks for it", async () => {
    const first = await generate();
    expect(first.created).toBe(true);
    const spent = DB.writes;
    const again = await generate(true);
    expect(again).toMatchObject({ created: false, aiFailed: null });
    expect(again.summary.id).toBe(first.summary.id);
    expect(DB.summaries).toHaveLength(1);
    expect(DB.writes).toBe(spent);
  });

  it("never shows its hidden mark to a reader", async () => {
    expect((await generate()).summary.markdown).not.toContain("<!--");
  });

  it("takes in a late photo on the same page while nobody has edited it", async () => {
    const { summary } = await generate();
    DB.links.push(snap("b"));
    const next = await generate();
    expect(next.summary.id).toBe(summary.id);
    expect(next.summary.photoNotes.map((n: any) => n.photoId)).toEqual(["a", "b"]);
    expect(DB.summaries).toHaveLength(1);
  });

  it("leaves somebody's own words alone when a photo lands late", async () => {
    const { summary } = await generate();
    await updateWalkthroughSummaryService(ctx, { summaryId: summary.id, markdown: "My words." });
    DB.links.push(snap("b"));
    await generate(true);
    expect(DB.summaries[0].markdown).toBe("My words.");
  });

  it("can be tried again in place after the AI failed", async () => {
    DB.aiDown = true;
    const { summary } = await generate();
    expect(DB.summaries[0].status).toBe("failed");
    DB.aiDown = false;
    const next = await generate();
    expect(next.summary.id).toBe(summary.id);
    expect(DB.summaries[0].status).toBe("ready");
    expect(DB.summaries[0].markdown).toContain("Coil cleaned.");
  });
});

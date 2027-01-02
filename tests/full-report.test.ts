import { beforeEach, describe, expect, it, vi } from "vitest";
import { builtReportMaking, splitReportMark } from "@everlumen/shared";

/* The AI report from the whole job or picked photos, driven end to end. */
const DB = {
  photos: [] as any[],
  report: null as any,
  sections: [] as any[],
  answer: "",
  prompt: "",
  released: 0,
  sources: [] as string[],
};

vi.mock("../apps/api/src/domains/walkthroughs/auto-report-quota", () => ({
  reserveAutoReport: async (_s: unknown, _w: unknown, _u: unknown, source: string) => {
    DB.sources.push(source);
    return { reservationId: "r1" };
  },
  releaseAutoReport: async () => {
    DB.released++;
  },
}));
vi.mock("../apps/api/src/domains/ai/service", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  chatCompleteJson: async (_system: string, turns: Array<{ content: string }>) => {
    DB.prompt = turns[0].content;
    if (!DB.answer) throw new Error("AI unavailable");
    return { text: DB.answer };
  },
}));

const { generateFullReportService } = await import("../apps/api/src/domains/projects/full-report");

const supabase = {
  from(table: string) {
    let inserted: any = null;
    let ids: string[] | null = null;
    const result = () => {
      if (inserted) return { data: { id: "rep1" }, error: null };
      if (table === "projects")
        return {
          data: {
            id: "p1",
            name: "12 Oak Street",
            city: "Auburn",
            client_name: "Dana & Co",
            project_number: "J-9",
          },
          error: null,
        };
      if (table === "photos")
        return { data: DB.photos.filter((p) => !ids || ids.includes(p.id)), error: null };
      if (table === "profiles") return { data: { report_photos_per_page: 2 }, error: null };
      return { data: [], error: null };
    };
    const chain: any = {
      insert: (row: any) => {
        inserted = row;
        if (table === "project_reports") DB.report = row;
        if (table === "project_report_sections") DB.sections = row;
        return chain;
      },
      in: (_c: string, v: string[]) => {
        if (table === "photos") ids = v;
        return chain;
      },
      maybeSingle: async () => result(),
      single: async () => result(),
      then: (ok: any, no: any) => Promise.resolve(result()).then(ok, no),
    };
    for (const m of ["select", "eq", "is", "order", "limit"]) chain[m] = () => chain;
    return chain;
  },
};
const ctx = { supabase, userId: "u1" } as any;

const answer = (over = {}) =>
  JSON.stringify({
    title: "Condenser replacement",
    subtitle: "Work at Oak Street",
    introduction: "<p>The condenser was replaced.</p>",
    sections: [
      { title: "Condenser", body: "<p>Condenser replaced.</p>", photo_indices: [1, 1, 9] },
    ],
    conclusion: "<p>The unit was returned to service.</p>",
    ...over,
  });

beforeEach(() => {
  DB.photos = ["a", "b", "c", "d"].map((id, i) => ({
    id,
    caption: `Note ${id}`,
    tags: [],
    taken_at: `2026-08-0${i + 1}T09:00:00Z`,
  }));
  DB.released = 0;
  DB.sources = [];
  DB.answer = answer();
});

describe("the AI report", () => {
  it("is a title page report with every photo placed once", async () => {
    const res = await generateFullReportService(ctx, { projectId: "p1", photosPerPage: 1 });
    expect(res).toEqual({ reportId: "rep1", aiFailed: null, photoCount: 4 });
    expect(DB.report).toMatchObject({ cover_enabled: true, photos_per_page: 1 });
    expect(builtReportMaking(DB.report.summary)).toBe("job");
    expect(DB.sources).toEqual(["project"]);
    expect(DB.sections.map((s) => s.title)).toEqual([
      "Introduction",
      "Condenser",
      "Additional photos",
      "Conclusion",
    ]);
    const placed = DB.sections.flatMap((s) => s.photos.map((p: any) => p.photo_id));
    expect(placed.sort()).toEqual(["a", "b", "c", "d"]);
    expect(DB.sections[0].body).toContain("<strong>Client:</strong> Dana &amp; Co");
  });

  it("reads only the picked photos, in the order picked", async () => {
    DB.answer = answer({ sections: [] });
    await generateFullReportService(ctx, { projectId: "p1", photoIds: ["d", "b"] });
    expect(DB.report.photo_ids).toEqual(["d", "b"]);
    expect(builtReportMaking(DB.report.summary)).toBe("photos");
    expect(DB.prompt).not.toContain("Note a");
  });

  it("still lays the photos out, free of charge, when the AI fails", async () => {
    DB.answer = "";
    const res = await generateFullReportService(ctx, { projectId: "p1" });
    expect(res.aiFailed).toBeTruthy();
    expect(DB.released).toBe(1);
    expect(DB.sections.map((s) => s.title)).toEqual(["Introduction", "Photos"]);
  });

  it("drops the sentence that denies the rest of the report", async () => {
    DB.answer = answer({
      conclusion: "<p>The notes on file do not describe the work performed.</p>",
    });
    await generateFullReportService(ctx, { projectId: "p1" });
    expect(JSON.stringify(DB.sections)).not.toContain("do not describe");
  });
});

describe("the hidden note of what wrote a report", () => {
  it("is kept apart from the words", () => {
    expect(splitReportMark("Roof work\n\n<!-- ai:job -->")).toEqual({
      text: "Roof work",
      mark: "<!-- ai:job -->",
    });
    expect(splitReportMark(null)).toEqual({ text: "", mark: "" });
    expect(builtReportMaking("We used ai:job tools")).toBe("hand");
  });
});

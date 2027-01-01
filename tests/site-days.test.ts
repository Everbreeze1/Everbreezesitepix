import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  readSiteDays,
  siteDayLabel,
  siteDayMonths,
  siteDayPhotoFilter,
  siteDaysLine,
  siteDaysOf,
  type SiteDay,
} from "../packages/shared/src/site-days";
import { activeFilterCount } from "../apps/mobile/src/api/photo-filter-view";

/*
 * When a job was done, in place of the project's Calendar tab (Aj, 2027-01-01):
 * "that job maybe one or two days long but we have a whole calandar and we
 * have to find which days it was done."
 */

/** An instant at a local wall-clock time, so the tests hold in any timezone. */
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const shot = (taken: string | null, created = taken!) => ({ taken_at: taken, created_at: created });
const line = (days: SiteDay[]) => siteDaysLine(days, "en-US");

describe("the days on a job", () => {
  it("counts photos by the local day they were taken, first day first", () => {
    expect(
      siteDaysOf([
        shot(at(2026, 8, 7)),
        shot(at(2026, 8, 5, 0)),
        shot(at(2026, 8, 5, 23)),
        // Shot on the 7th with no signal, uploaded on the 9th.
        shot(at(2026, 8, 7), at(2026, 8, 9)),
        // No capture time at all: the upload is all there is.
        shot(null, at(2026, 8, 7)),
      ]),
    ).toEqual([
      { date: "2026-08-05", count: 2 },
      { date: "2026-08-07", count: 3 },
    ]);
  });

  it("reads every page of a big job", async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => shot(at(2026, 8, i < 2200 ? 7 : 5)));
    const asked: number[] = [];
    const days = await readSiteDays(async (from, to) => {
      asked.push(from);
      return rows.slice(from, to + 1);
    });
    expect(asked).toEqual([0, 1000, 2000]);
    expect(days).toEqual([
      { date: "2026-08-05", count: 100 },
      { date: "2026-08-07", count: 2200 },
    ]);
  });
});

describe("the On site line", () => {
  it("says one day, a stretch, and a stretch over New Year", () => {
    expect(line([])).toBeNull();
    expect(line([{ date: "2026-08-05", count: 1 }])).toBe("On site Aug 5, 2026 · 1 photo");
    expect(
      line([
        { date: "2026-08-05", count: 12 },
        { date: "2026-08-07", count: 16 },
      ]),
    ).toBe("On site Aug 5 to Aug 7, 2026 · 28 photos on 2 days");
    expect(
      line([
        { date: "2026-12-30", count: 2 },
        { date: "2027-01-02", count: 3 },
      ]),
    ).toBe("On site Dec 30, 2026 to Jan 2, 2027 · 5 photos on 2 days");
  });

  it("puts the year on a day only when the job crosses one", () => {
    const one = [{ date: "2026-08-05", count: 1 }];
    expect(siteDayLabel("2026-08-05", one, "en-US")).toBe("Aug 5");
    expect(siteDayLabel("2026-08-05", [...one, { date: "2027-08-05", count: 1 }], "en-US")).toBe(
      "Aug 5, 2026",
    );
  });
});

describe("a long job", () => {
  const run = (n: number) =>
    siteDaysOf(Array.from({ length: n }, (_, i) => shot(at(2026, 8, 25 + i))));

  it("stays in one row up to ten days, then groups by month", () => {
    expect(siteDayMonths(run(10))).toBeNull();
    const months = siteDayMonths(run(11), "en-US")!;
    expect(months.map((m) => [m.label, m.days.length])).toEqual([
      ["August 2026", 7],
      ["September 2026", 4],
    ]);
  });
});

describe("picking a day", () => {
  it("asks for exactly that local day, by capture time first", () => {
    const from = at(2026, 8, 5, 0);
    const to = at(2026, 8, 6, 0);
    expect(siteDayPhotoFilter("2026-08-05")).toBe(
      `and(taken_at.gte.${from},taken_at.lt.${to}),and(taken_at.is.null,created_at.gte.${from},created_at.lt.${to})`,
    );
    expect(siteDayPhotoFilter("nonsense")).toBeNull();
  });

  it("counts as a filter on the phone's dot menu", () => {
    const none = { phase: "all", tags: [], media: "all" } as const;
    expect(activeFilterCount({ ...none, tags: [], day: null })).toBe(0);
    expect(activeFilterCount({ ...none, tags: [], day: "2026-08-05" })).toBe(1);
  });
});

describe("the project page", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("has no Calendar tab on either surface", () => {
    const web = read("apps/web/src/features/projects/pages/ProjectDetailPage.tsx");
    const app = read("apps/mobile/app/(app)/project/[id]/index.tsx");
    for (const source of [web, app]) {
      expect(source).not.toMatch(/label: "Calendar"/);
      expect(source).toContain("siteDaysLine(");
    }
    expect(web).toContain("<ProjectSiteDays");
    expect(read("apps/mobile/src/components/PhotoFilterSheet.tsx")).toContain("<DayChoices");
  });
});

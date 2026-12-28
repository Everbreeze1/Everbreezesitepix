import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isTourCandidate,
  TOUR_NEW_ACCOUNT_DAYS,
  TOUR_SEEN_FIELD,
  tourSeenKey,
  tourSteps,
} from "../apps/mobile/src/lib/app-tour";
import { APP_MENU } from "../apps/mobile/src/lib/app-menu";

/*
 * Aj, 2026-12-28: "we should build a tour of the app as new user sign in".
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-28T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

describe("what the tour says", () => {
  it("is five screens for everybody, each with its own picture", () => {
    for (const audience of ["lead", "crew"] as const) {
      const scenes = tourSteps(audience, null).map((s) => s.scene);
      expect(scenes).toHaveLength(5);
      expect(new Set(scenes).size).toBe(5);
    }
  });

  it("greets by first name only when there is one", () => {
    expect(tourSteps("crew", "Sam")[0].title).toBe("Welcome to Everlumen, Sam");
    expect(tourSteps("crew", null)[0].title).toBe("Welcome to Everlumen");
  });

  it("never tells invited crew about the plan, the owner or inviting people", () => {
    const words = tourSteps("crew", null)
      .map((s) => `${s.title} ${s.body}`)
      .join(" ");
    expect(words).not.toMatch(/plan\b|billing|subscription|upgrade|owner|invite/i);
  });

  it("names buttons and tabs the app really has", () => {
    const lead = tourSteps("lead", null)
      .map((s) => s.body)
      .join(" ");
    expect(lead).toContain("New project");
    expect(read("apps/mobile/app/(app)/(tabs)/index.tsx")).toContain('text="New project"');
    const project = read("apps/mobile/app/(app)/project/[id]/index.tsx");
    expect(project).toContain('label: "Capture"');
    for (const tab of ["Walkthroughs", "Tasks", "Checklists"]) {
      expect(project).toContain(`label: "${tab}"`);
    }
    const menu = APP_MENU.flatMap((g) => g.items.map((i) => i.label));
    expect(menu).toEqual(expect.arrayContaining(["Projects", "Templates", "Teams"]));
  });
});

describe("who it opens for", () => {
  it("opens for a new account, once", () => {
    expect(isTourCandidate({ created_at: ago(0) }, NOW)).toBe(true);
    expect(
      isTourCandidate({ created_at: ago(0), user_metadata: { [TOUR_SEEN_FIELD]: ago(0) } }, NOW),
    ).toBe(false);
  });

  it("leaves people who already use the app alone", () => {
    expect(isTourCandidate({ created_at: ago(TOUR_NEW_ACCOUNT_DAYS + 1) }, NOW)).toBe(false);
    expect(isTourCandidate({}, NOW)).toBe(false);
  });

  it("remembers per person, for a phone two people share", () => {
    expect(tourSeenKey("a")).not.toBe(tourSeenKey("b"));
  });
});

describe("where it is wired", () => {
  it("wraps the signed-in app and can be replayed from Help", () => {
    expect(read("apps/mobile/app/(app)/_layout.tsx")).toContain("<TourProvider>");
    expect(read("apps/mobile/app/(app)/help.tsx")).toContain("onPress={replay}");
  });

  it("holds the setup wizard back until the tour has closed", () => {
    expect(read("apps/mobile/src/components/AccountSetup.tsx")).toContain(
      "if (!user?.id || !prompt || !tourSettled) return;",
    );
  });
});

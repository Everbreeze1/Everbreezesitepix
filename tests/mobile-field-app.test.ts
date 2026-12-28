import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_MENU, HOME_TOOLS } from "../apps/mobile/src/lib/app-menu";
import { FIELD_APP, fieldMenu, fieldProjectTabs } from "../apps/mobile/src/lib/field-app";

/*
 * Aj, 2026-12-25, chose "Trim the app we have": sign in, projects, camera,
 * walkthroughs, voice notes and alerts, with the other screens hidden rather
 * than deleted.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const APP = "apps/mobile/app/(app)";

describe("the tools on Home", () => {
  it("lead with walkthroughs and reports, then what sets a job up", () => {
    expect(HOME_TOOLS.map((tool) => tool.label)).toEqual([
      "Walkthroughs",
      "Reports",
      "Templates",
      "Checklists",
      "Documents",
    ]);
  });

  it("sit above the jobs, not at the foot of the page", () => {
    const home = read(`${APP}/(tabs)/index.tsx`);
    const tools = home.indexOf('<SectionTitle title="Tools" />');
    expect(tools).toBeGreaterThan(-1);
    expect(tools).toBeLessThan(home.indexOf('title="Recent jobs"'));
    expect(home).toContain("onPress={menu.openAllTools}");
  });
});

describe("the field app", () => {
  it("lists only the field rows in the menu", () => {
    const hrefs = fieldMenu(APP_MENU, true).flatMap((group) => group.items.map((i) => i.href));
    expect(hrefs).toEqual(["/", "/projects", "/gallery", "/account", "/report-issue"]);
  });

  it("leaves no empty group heading behind", () => {
    for (const group of fieldMenu(APP_MENU, true)) expect(group.items.length).toBeGreaterThan(0);
  });

  it("is off, so every screen is reachable", () => {
    // Aj, 2026-12-26: "so we can fully use the app".
    expect(FIELD_APP).toBe(false);
    expect(fieldMenu(APP_MENU)).toEqual(APP_MENU);
  });

  it("brings everything back when switched off", () => {
    expect(fieldMenu(APP_MENU, false)).toEqual(APP_MENU);
    const tabs = [{ id: "photos" }, { id: "documents" }, { id: "reports" }, { id: "walkthroughs" }];
    expect(fieldProjectTabs(tabs, false)).toEqual(tabs);
    expect(fieldProjectTabs(tabs, true)).toEqual([
      { id: "photos" },
      { id: "reports" },
      { id: "walkthroughs" },
    ]);
  });

  it("keeps the daily log on the Site logs page, not above the photos", () => {
    // Aj, 2026-12-28: it should be opened when needed, not take up the page.
    expect(read(`${APP}/project/[id]/index.tsx`)).not.toContain("<DailyLogCard");
    expect(read(`${APP}/project/[id]/site-logs.tsx`)).toContain("<DailyLogCard");
    expect(fieldProjectTabs([{ id: "site-logs" }], true)).toHaveLength(1);
  });

  it("is what the menu and the project page draw", () => {
    expect(read("apps/mobile/src/components/AppMenu.tsx")).toContain("fieldMenu(APP_MENU)");
    expect(read(`${APP}/project/[id]/index.tsx`)).toContain("fieldProjectTabs(");
  });

  it("keeps the alerts and the way out on Account", () => {
    const account = read(`${APP}/(tabs)/account.tsx`);
    for (const needle of ['title="Push notifications"', 'title="Upload queue"', 'label="Sign out"'])
      expect(account).toContain(needle);
  });
});

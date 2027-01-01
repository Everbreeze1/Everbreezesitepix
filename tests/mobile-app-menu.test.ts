import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_MENU, isMenuItemActive } from "../apps/mobile/src/lib/app-menu";

/*
 * The app menu.
 *
 * The owner tested the Android build on a tablet and found a wide dark rail
 * with four tabs on it, a Browse grid at the foot of Home, and far less on
 * offer than the website's sidebar. The menu is the answer to all three: one
 * list of every destination, grouped like the web, opened from a small button
 * and gone once a row is picked. These pin what it lists and how it opens.
 */

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const APP = "apps/mobile/app/(app)";

const items = APP_MENU.flatMap((group) => group.items);
const hrefs = items.map((item) => item.href);
const labels = items.map((item) => item.label);

describe("the menu's destinations", () => {
  it("groups them the way the web sidebar does", () => {
    expect(APP_MENU.map((group) => group.title)).toEqual([
      "Workspace",
      "Set up",
      "Client-facing",
      "All tools",
      null,
    ]);
  });

  it("leads with projects and photos, and folds the planning tools away", () => {
    // Aj, 2026-12-27: "not to confuse or make things crowded for users".
    const front = APP_MENU.filter((group) => !group.folded).flatMap((group) => group.items);
    const folded = APP_MENU.filter((group) => group.folded).flatMap((group) => group.items);
    expect(front.map((item) => item.label).slice(0, 4)).toEqual([
      "Overview",
      "Projects",
      "Tasks",
      "Photo Library",
    ]);
    expect(folded.map((item) => item.label).slice(0, 3)).toEqual(["Schedule", "Maps", "Pipelines"]);
    // These stay on their project.
    for (const label of ["Walkthroughs", "Reports"]) {
      expect(labels, label).not.toContain(label);
    }
  });

  it("folds the same tools on the website, and keeps Reports off its sidebar", () => {
    const sidebar = read("apps/web/src/components/AppSidebar.tsx");
    const tools = sidebar.slice(
      sidebar.indexOf("const toolItems"),
      sidebar.indexOf("];", sidebar.indexOf("const toolItems")),
    );
    for (const title of ["Schedule", "Maps", "Pipelines"]) {
      expect(tools).toContain(`title: "${title}"`);
    }
    expect(sidebar).not.toContain('title: "Reports"');
  });

  it("offers every row the web sidebar has", () => {
    /*
     * Upgrade is the one deliberate omission (a purchase link in an app's main
     * menu does not get through store review).
     */
    for (const label of [
      "Overview",
      "Projects",
      "Photo Library",
      "Maps",
      "Templates",
      "Teams",
      "Portfolio",
      "Knowledge Base",
      "Feedback",
      "Admin",
    ]) {
      expect(labels, label).toContain(label);
    }
  });

  it("keeps what the old Browse grid on Home reached", () => {
    for (const href of ["/map", "/pipelines", "/timeline", "/groups", "/activity"]) {
      expect(hrefs, href).toContain(href);
    }
  });

  it("points every in-app row at a screen that exists", () => {
    for (const item of items) {
      if (item.web) continue;
      const name = item.href === "/" ? "index" : item.href.slice(1);
      const candidates = [
        `${APP}/${name}.tsx`,
        `${APP}/(tabs)/${name}.tsx`,
        `${APP}/${name}/index.tsx`,
      ];
      expect(
        candidates.some((p) => existsSync(join(ROOT, p))),
        `${item.label} -> ${item.href}`,
      ).toBe(true);
    }
  });

  it("marks the tab screens as tabs, and only those", () => {
    const tabs = items.filter((item) => item.tab).map((item) => item.href);
    expect(tabs.sort()).toEqual(["/", "/account", "/gallery", "/projects", "/tasks"]);
  });

  it("lists each destination once", () => {
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("hides the staff console from everyone the server does not vouch for", () => {
    expect(items.find((item) => item.href === "/admin")?.adminOnly).toBe(true);
  });
});

describe("the notifications bell", () => {
  it("is not a menu row: it stays in the header at the top of the page", () => {
    // Jon, 2026-09-29: the bell showed on top of the page and again in the
    // pop-out menu; "we should leave it on top of the page".
    expect(hrefs).not.toContain("/notifications");
    expect(labels).not.toContain("Notifications");
    expect(read("apps/mobile/src/components/AppMenu.tsx")).not.toMatch(/\bBell\b/);
    const home = read(`${APP}/(tabs)/index.tsx`);
    expect(home).toContain("icon={Bell}");
    expect(home).toContain('router.push("/notifications")');
  });
});

describe("isMenuItemActive", () => {
  const find = (href: string) => items.find((item) => item.href === href)!;

  it("lights Home only on Home", () => {
    expect(isMenuItemActive(find("/"), "/")).toBe(true);
    expect(isMenuItemActive(find("/"), "/reports")).toBe(false);
  });

  it("lights a row for the screens beneath it, not for a lookalike", () => {
    expect(isMenuItemActive(find("/map"), "/map")).toBe(true);
    expect(isMenuItemActive(find("/team"), "/team/invite")).toBe(true);
    expect(isMenuItemActive(find("/team"), "/teams-help")).toBe(false);
  });

  it("keeps checklist, document and report templates inside Templates", () => {
    // Aj, 2026-12-31: "Documents" in the menu read as project files.
    expect(labels).not.toContain("Checklists");
    expect(labels).not.toContain("Documents");
    const tabs = read("apps/mobile/src/components/TemplateTabs.tsx");
    for (const [href, file] of [
      ["/blueprints", "blueprints"],
      ["/checklists", "templates"],
      ["/document-templates", "document-templates"],
      ["/report-templates", "report-templates"],
    ]) {
      expect(tabs).toContain(`id: "${href}"`);
      expect(read(`${APP}/${file}.tsx`), file).toContain(`<TemplateTabs value="${href}" />`);
      expect(isMenuItemActive(find("/blueprints"), href), href).toBe(true);
    }
  });

  it("never lights a link to the website", () => {
    const web = { label: "Plan", href: "/pricing", icon: "account" as const, web: true };
    expect(isMenuItemActive(web, "/pricing")).toBe(false);
  });

  it("opens the Knowledge Base inside the app, and lights it there", () => {
    expect(find("/help").web).toBeUndefined();
    expect(isMenuItemActive(find("/help"), "/help")).toBe(true);
  });
});

describe("how the menu is reached", () => {
  it("draws nothing over the page: no tablet rail and no floating button", () => {
    // Aj, 2026-12-28: the floating button on Home "looks kind of misplaced".
    const bar = read("apps/mobile/src/components/TabBar.tsx");
    expect(bar).toContain("if (rail) return null;");
    for (const file of [
      "apps/mobile/src/components/TabBar.tsx",
      "apps/mobile/src/components/AppMenu.tsx",
      `${APP}/(tabs)/index.tsx`,
    ]) {
      expect(read(file), file).not.toContain("FloatingMenuButton");
    }
  });

  it("draws the menu button high-contrast", () => {
    // Jon, 2026-09-29: "give it a good color contrast".
    const menu = read("apps/mobile/src/components/AppMenu.tsx");
    const button = menu.slice(menu.indexOf("export function MenuButton"));
    expect(button).toContain('accessibilityLabel="Open menu"');
    expect(button).toContain("backgroundColor: theme.colors.foreground");
    expect(button).toContain("color={theme.colors.background}");
  });

  it("is the last thing in Home's header, after the bell and the account", () => {
    const home = read(`${APP}/(tabs)/index.tsx`);
    const at = home.indexOf("<MenuButton />");
    expect(at).toBeGreaterThan(home.indexOf('accessibilityLabel="Account"'));
    expect(at).toBeLessThan(home.indexOf("<Screen"));
  });

  it("is not on Account, which always has Back instead", () => {
    // Aj, 2026-12-28: "it should just be for the account management".
    const account = read(`${APP}/(tabs)/account.tsx`);
    expect(account).not.toContain("MenuButton");
    expect(account).toContain('tabBack ?? (() => router.navigate("/"))');
    expect(account).toContain("onPress={goBack}");
  });

  it("is at the right end of every page's header", () => {
    // Aj, 2026-12-27: "pop it open without having to come back to the home
    // page", and not "sticking out there in the middle of the page".
    const layout = read(`${APP}/_layout.tsx`);
    expect(layout).toContain("headerRight: withMenu(),");
    for (const tab of ["index", "projects", "tasks", "gallery"]) {
      expect(read(`${APP}/(tabs)/${tab}.tsx`), tab).toContain("<MenuButton />");
    }
    expect(read("apps/mobile/src/components/ProjectSubPageHeader.tsx")).toContain("<MenuButton />");
    expect(read(`${APP}/project/[id]/index.tsx`)).toContain("onPress={menu.open}");
  });

  it("survives a screen's own header actions", () => {
    /*
     * A bare `headerRight` replaces the menu. Only editors that end in Done or
     * Save may do that: leaving one mid-edit through the menu would lose work.
     */
    const EDITORS = ["report/edit/[reportId].tsx", "page/[pageId].tsx"];
    const files = readdirSync(join(ROOT, APP), { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(50);
    const bare = files.filter((file) => /headerRight: \(\) =>/.test(read(`${APP}/${file}`)));
    expect(bare.sort()).toEqual([...EDITORS].sort());
  });

  it("gives the bottom bar Home, Projects, Tasks, Gallery and Camera, not Account", () => {
    const layout = read(`${APP}/(tabs)/_layout.tsx`);
    const names = [...layout.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["index", "projects", "tasks", "gallery", "account"]);
    // Aj, 2027-01-01: "we shouldn't waste it on account stuff".
    const bar = read("apps/mobile/src/components/TabBar.tsx");
    const tabs = bar.indexOf('state.routes.filter((route) => route.name !== "account")');
    expect(tabs).toBeGreaterThan(-1);
    expect(bar.indexOf('accessibilityLabel="Camera"')).toBeGreaterThan(tabs);
  });

  it("mounts the menu once, around the signed-in stack", () => {
    const layout = read(`${APP}/_layout.tsx`);
    expect(layout).toContain("<AppMenuProvider>");
    expect(layout.indexOf("<AppMenuProvider>")).toBeLessThan(layout.indexOf("<Stack"));
  });
});

describe("menu destinations open inside the app", () => {
  const layout = read(`${APP}/_layout.tsx`).replace(/\s+/g, " ");

  it("slides pushed screens in from the right on both platforms", () => {
    expect(layout).toContain('animation: "slide_from_right"');
  });

  it("pushes every destination rather than presenting it as a modal", () => {
    for (const item of items) {
      if (item.web || item.tab) continue;
      const name = item.href.slice(1);
      const element = layout
        .split("<Stack.Screen")
        .find((chunk) => chunk.includes(`name="${name}"`));
      if (!element) continue; // Registered by the file itself with the stack defaults.
      const own = element.slice(0, element.indexOf("/>"));
      expect(own, name).not.toContain("presentation");
    }
  });

  it("leaves the camera and the editors as full-screen modals", () => {
    for (const name of [
      "project/[id]/capture",
      "project/[id]/walkthrough-record",
      "photo/[id]/annotate",
    ]) {
      const element = layout
        .split("<Stack.Screen")
        .find((chunk) => chunk.includes(`name="${name}"`));
      expect(element, name).toContain('presentation: "fullScreenModal"');
      expect(element, name).toContain("...MODAL_ANIMATION");
    }
  });
});

describe("where the camera is offered", () => {
  /*
   * Jon, 2026-09-29: on Account settings "when i open the camera its not sure
   * where to saved". Aj, 2027-01-01, asked for a camera on the bar that needs no
   * project: its photos go to the company feed, so it never guesses a job.
   */
  it("the tab bar's camera posts to the company feed, and is not on Account", () => {
    const bar = read("apps/mobile/src/components/TabBar.tsx");
    expect(bar).not.toContain("useQuickCapture");
    expect(bar).toContain("onPress={openCamera}");
    expect(bar).toContain("const openCamera = useFeedCamera();");
    expect(bar).toContain('if (state.routes[state.index]?.name === "account") return null;');
  });

  it("each project page opens the camera for that project", () => {
    const project = read(`${APP}/project/[id]/index.tsx`).replace(/\s+/g, " ");
    expect(project).toContain('key: "capture"');
    expect(project).toContain("onPress: () => router.push(`/project/${id}/capture`)");
  });

  it("Home keeps its nearest-job capture, in the hero row and on the tablet rail", () => {
    const home = read(`${APP}/(tabs)/index.tsx`).replace(/\s+/g, " ");
    expect(home).toContain("const openCamera = useQuickCapture();");
    expect(home).toContain('text="Capture photo"');
    const rail = home.slice(home.indexOf("<ActionRail railOnly"));
    expect(rail).toContain('key: "capture"');
    expect(rail).toContain("onPress: openCamera");
  });

  it("no other screen reaches for the nearest-job camera", () => {
    const users = [
      "apps/mobile/src/components/TabBar.tsx",
      "apps/mobile/src/components/AppMenu.tsx",
      `${APP}/(tabs)/projects.tsx`,
      `${APP}/(tabs)/gallery.tsx`,
      `${APP}/(tabs)/account.tsx`,
    ];
    for (const file of users) {
      expect(read(file), file).not.toContain("useQuickCapture");
    }
  });
});

/**
 * Every place the app menu can take you, grouped the way the web sidebar is.
 *
 * Import-free so a test can read it: the list is the promise that a phone or a
 * tablet reaches everything the website's sidebar does, and the only way to
 * keep that promise is to pin it. `AppMenu` turns each `icon` name into the
 * glyph, so this file never has to load React Native.
 *
 * The groups and their order are the web's (`AppSidebar.tsx`): Workspace, Set
 * up, Client-facing, All tools, and the small utility rows at the foot.
 *
 * All tools starts folded (Aj, 2026-12-27: "not to confuse or make things
 * crowded for users"). Photos and reports are what the product is for, so they
 * lead; the planning tools a CRM would have (Schedule, Maps, Pipelines) and the
 * app's other browse screens wait behind that one row. Nothing was removed.
 * Tasks have no row at all: they live on their project, beside its photos.
 *
 * Notifications is not a row either. The bell sits in the header at the top of
 * the page, where it shows the unread count, and a second copy in this list
 * only repeated it (Jon, 2026-09-29: "leave it on top of the page").
 *
 * Two web rows are not here, on purpose. "Upgrade" is a purchase, and an app
 * store will not ship an app that links out to one from its main menu; plan
 * and billing stay on Account, which opens the web page.
 *
 * Templates (the `/blueprints` route), Checklists and Documents are rows of
 * their own, as in the web sidebar. "Template library" is the app's own hub,
 * the only way to the report and walkthrough templates.
 */

export type AppMenuIcon =
  | "overview"
  | "projects"
  | "photos"
  | "walkthroughs"
  | "reports"
  | "map"
  | "pipelines"
  | "schedule"
  | "timeline"
  | "groups"
  | "activity"
  | "templates"
  | "checklists"
  | "documents"
  | "library"
  | "team"
  | "portfolio"
  | "account"
  | "help"
  | "feedback"
  | "admin";

export type AppMenuItem = {
  label: string;
  /** An in-app route, or a path on the website when `web` is set. */
  href: string;
  icon: AppMenuIcon;
  /**
   * A tab of the bottom bar rather than a screen pushed on top of it. Reaching
   * one from a pushed screen goes back to the tabs instead of stacking a
   * second copy of Home on top of Reports.
   */
  tab?: boolean;
  /** Opens the website in the in-app browser: the app has no screen for it. */
  web?: boolean;
  /** Staff only, gated on the same server check as the Account row. */
  adminOnly?: boolean;
  /**
   * The account owner only (team role `owner`). The Portfolio is the company's
   * public face, so invited members of any role do not get the row.
   */
  ownerOnly?: boolean;
};

export type AppMenuGroup = {
  /** Section heading. `null` for the utility rows, which the web draws unlabelled. */
  title: string | null;
  /** Drawn as one row that unfolds, closed until it is tapped. */
  folded?: boolean;
  items: AppMenuItem[];
};

export const APP_MENU: AppMenuGroup[] = [
  {
    title: "Workspace",
    items: [
      { label: "Overview", href: "/", icon: "overview", tab: true },
      { label: "Projects", href: "/projects", icon: "projects", tab: true },
      { label: "Photo Library", href: "/gallery", icon: "photos", tab: true },
      { label: "Walkthroughs", href: "/walkthroughs", icon: "walkthroughs" },
      { label: "Reports", href: "/reports", icon: "reports" },
    ],
  },
  {
    title: "Set up",
    items: [
      { label: "Templates", href: "/blueprints", icon: "templates" },
      { label: "Checklists", href: "/checklists", icon: "checklists" },
      { label: "Documents", href: "/document-templates", icon: "documents" },
      { label: "Teams", href: "/team", icon: "team" },
    ],
  },
  {
    title: "Client-facing",
    items: [{ label: "Portfolio", href: "/portfolio", icon: "portfolio", ownerOnly: true }],
  },
  {
    title: "All tools",
    folded: true,
    items: [
      { label: "Schedule", href: "/schedule", icon: "schedule" },
      { label: "Maps", href: "/map", icon: "map" },
      { label: "Pipelines", href: "/pipelines", icon: "pipelines" },
      { label: "Daily Pulse", href: "/timeline", icon: "timeline" },
      { label: "Groups", href: "/groups", icon: "groups" },
      { label: "Team activity", href: "/activity", icon: "activity" },
      { label: "Template library", href: "/templates", icon: "library" },
    ],
  },
  {
    title: null,
    items: [
      { label: "Account and settings", href: "/account", icon: "account", tab: true },
      // Native since the articles moved to packages/shared: the web page sits
      // behind sign-in, and the in-app browser has no session to open it with.
      { label: "Knowledge Base", href: "/help", icon: "help" },
      { label: "Feedback", href: "/report-issue", icon: "feedback" },
      { label: "Admin", href: "/admin", icon: "admin", adminOnly: true },
    ],
  },
];

/**
 * The rows Home repeats as tiles, right under its two big actions.
 *
 * Aj, 2026-12-26: "allow mobile to use templates, documents and checklists on
 * the dashboard as well as other items". Aj, 2026-12-27: photos and reports up
 * front, the planning tools behind All tools. Two rows of three on a phone,
 * with the last place kept for the tile that opens All tools. Projects and the
 * camera are not repeated here: the bottom bar and the big button above the
 * tiles already carry them.
 */
const HOME_TOOL_HREFS: readonly string[] = [
  "/walkthroughs",
  "/reports",
  "/blueprints",
  "/checklists",
  "/document-templates",
];

export const HOME_TOOLS: AppMenuItem[] = HOME_TOOL_HREFS.flatMap((href) =>
  APP_MENU.flatMap((group) => group.items.filter((item) => item.href === href)),
);

/**
 * Whether a row stands for the screen that is showing.
 *
 * Home is `/` and every path starts with a slash, so it only matches exactly.
 * Everything else also lights up for the screens beneath it.
 */
export function isMenuItemActive(item: AppMenuItem, pathname: string): boolean {
  if (item.web) return false;
  if (item.href === "/") return pathname === "/";
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

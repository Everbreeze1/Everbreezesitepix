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
 * crowded for users"): the planning tools a CRM would have (Schedule, Maps,
 * Pipelines) and the app's other browse screens wait behind that one row.
 *
 * Walkthroughs and Reports have no row at all: each is a tab on its project, beside
 * its photos (Aj, 2026-12-28: "those two should be on project level"). The `/walkthroughs` and `/reports` screens that listed them across
 * every job are still in the app, with nothing linking to them.
 *
 * Tasks is the signed-in person's own list, across every job (Aj, 2027-01-01).
 * Each project still keeps its full list on its Tasks tab.
 *
 * Notifications is not a row either. The bell sits in the header at the top of
 * the page, where it shows the unread count, and a second copy in this list
 * only repeated it (Jon, 2026-09-29: "leave it on top of the page").
 *
 * Two web rows are not here, on purpose. "Upgrade" is a purchase, and an app
 * store will not ship an app that links out to one from its main menu; plan
 * and billing stay on Account, which opens the web page.
 *
 * Templates (the `/blueprints` route) is one row, as in the web sidebar.
 * Checklist, document and report templates are tabs at the top of it
 * (`TemplateTabs`), because a "Documents" row read as the place project files
 * are kept (Aj, 2026-12-31). "Template library" is the app's own hub, the only
 * way to the walkthrough templates.
 */

export type AppMenuIcon =
  | "overview"
  | "projects"
  | "tasks"
  | "photos"
  | "map"
  | "pipelines"
  | "schedule"
  | "timeline"
  | "groups"
  | "activity"
  | "templates"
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
   * second copy of Home on top of Maps.
   */
  tab?: boolean;
  /** Other screens this row also stands for: the tabs inside Templates. */
  also?: string[];
  /** Opens the website in the in-app browser: the app has no screen for it. */
  web?: boolean;
  /** Staff only, gated on the same server check as the Account row. */
  adminOnly?: boolean;
  /**
   * The account owner only (team role `owner`). The Portfolio is the company's
   * public face, so invited members of any role do not get the row.
   */
  ownerOnly?: boolean;
  /**
   * Whoever may change the shared templates (owner, admin, manager). Crew use
   * a template from inside a job, where the pickers are, and have nothing to
   * do in the library itself.
   */
  templatesOnly?: boolean;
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
      { label: "Tasks", href: "/tasks", icon: "tasks", tab: true },
      { label: "Photo Library", href: "/gallery", icon: "photos", tab: true },
    ],
  },
  {
    title: "Set up",
    items: [
      {
        label: "Templates",
        href: "/blueprints",
        icon: "templates",
        templatesOnly: true,
        also: ["/checklists", "/document-templates", "/report-templates"],
      },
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
      { label: "Template library", href: "/templates", icon: "library", templatesOnly: true },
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
 * Whether a row stands for the screen that is showing.
 *
 * Home is `/` and every path starts with a slash, so it only matches exactly.
 * Everything else also lights up for the screens beneath it.
 */
export function isMenuItemActive(item: AppMenuItem, pathname: string): boolean {
  if (item.web) return false;
  if (item.href === "/") return pathname === "/";
  return [item.href, ...(item.also ?? [])].some(
    (href) => pathname === href || pathname.startsWith(`${href}/`),
  );
}

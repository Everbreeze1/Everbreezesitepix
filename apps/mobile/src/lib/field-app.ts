import type { AppMenuGroup } from "./app-menu";

/**
 * The app cut down to what a crew does on site: find the job, take the
 * photos, record the walkthrough, and hear about what needs them.
 *
 * Aj (2026-12-25) chose "Trim the app we have" over a new app: "the project i
 * create on the browser becomes hard to navigate. hense we need an app."
 *
 * Nothing is deleted. The office screens keep their routes, so an alert or a
 * link that points at a report or a task still opens it; they are only left
 * out of the menu, Account and the project page.
 *
 * Off since 2026-12-26, when Aj asked for templates, documents, checklists "as
 * well as other items so we can fully use the app". The trim is kept as a
 * switch: `true` hides the office screens again.
 */
export const FIELD_APP: boolean = false;

/** Menu rows the field app keeps, by route. */
const FIELD_MENU: readonly string[] = ["/", "/projects", "/gallery", "/account", "/report-issue"];

/**
 * Project page tabs the field app keeps.
 *
 * Reports stays: a report is made from selected photos on this same page, and
 * Aj uses it on the phone (2026-12-25), so it has to be findable afterwards.
 * Site logs stays because it is where the Daily Log is read.
 */
const FIELD_PROJECT_TABS: readonly string[] = ["photos", "reports", "site-logs", "walkthroughs"];

export function fieldMenu(groups: AppMenuGroup[], fieldApp = FIELD_APP): AppMenuGroup[] {
  if (!fieldApp) return groups;
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => FIELD_MENU.includes(item.href)),
    }))
    .filter((group) => group.items.length > 0);
}

export function fieldProjectTabs<T extends { id: string }>(tabs: T[], fieldApp = FIELD_APP): T[] {
  return fieldApp ? tabs.filter((tab) => FIELD_PROJECT_TABS.includes(tab.id)) : tabs;
}

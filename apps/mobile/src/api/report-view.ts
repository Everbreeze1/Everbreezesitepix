/**
 * Reading and building a report, as rules.
 *
 * Import-free so it can be tested. The sharing rules are the ones that matter:
 * a report is the one thing in this product that gets sent to somebody outside
 * the workspace, and getting "is this link live" wrong in either direction is a
 * real problem. Saying a revoked link works has somebody send a dead URL to a
 * client; saying a live link is dead has them revoke and reissue for nothing,
 * breaking the link the client already has.
 */

export type ReportRow = {
  id: string;
  project_id: string;
  title: string;
  summary: string | null;
  photo_ids: string[] | null;
  include_project_info: boolean;
  share_token: string | null;
  allow_download: boolean;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
};

/** The photo ids on a report, whatever the column holds. */
export function reportPhotoIds(report: Pick<ReportRow, "photo_ids">): string[] {
  return Array.isArray(report.photo_ids)
    ? report.photo_ids.filter((id) => typeof id === "string")
    : [];
}

/**
 * Whether the public link currently works.
 *
 * `share_token` is `NOT NULL DEFAULT gen_random_uuid()`, so every report has
 * one from the moment it exists and the token's presence says nothing about
 * whether sharing is on. `revoked_at` is the switch. Reading the token as the
 * signal, which is the obvious mistake, reports every report ever created as
 * publicly readable.
 */
export function isReportShared(report: Pick<ReportRow, "share_token" | "revoked_at">): boolean {
  return Boolean(report.share_token) && !report.revoked_at;
}

/**
 * The patch that turns sharing on or off.
 *
 * Turning it back on clears `revoked_at` rather than minting a new token, so a
 * link somebody sent last month starts working again. That is deliberate and it
 * cuts both ways: revoking is not a way to invalidate a leaked link forever,
 * because un-revoking restores it. A permanent kill is deleting the report.
 */
export function shareTogglePatch(enable: boolean, now: () => Date = () => new Date()) {
  return { revoked_at: enable ? null : now().toISOString() };
}

/** What the share row says about itself. */
export function shareStatusLabel(report: Pick<ReportRow, "share_token" | "revoked_at">): string {
  return isReportShared(report)
    ? "Anyone with the link can read this"
    : "Not shared. Turn it on to get a link.";
}

/** The column's ceiling, shared by both kinds of report. */
export const MAX_REPORT_TITLE = 200;

export function reportTitleError(title: string): string | null {
  const value = title.trim();
  if (!value) return "Give the report a title.";
  if (value.length > MAX_REPORT_TITLE) {
    return `Keep the title under ${MAX_REPORT_TITLE} characters.`;
  }
  return null;
}

/**
 * A default title for a new report.
 *
 * The project name and the date, because a project accumulates them and three
 * called "Report" is a list nobody can navigate. Local date parts rather than
 * `toISOString`, which names a report written at 9pm after the following day.
 */
export function defaultReportTitle(projectName: string, now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const name = projectName.trim();
  return name ? `${name} ${date}` : `Report ${date}`;
}

/**
 * Whether a report is worth sending.
 *
 * A report with no photos and no summary is an empty page with a letterhead.
 * The screen offers to share it anyway, because it is the person's call, but it
 * says this first: the failure mode is somebody sending a blank report to a
 * client and finding out from the client.
 */
export function isReportEmpty(report: ReportRow): boolean {
  return reportPhotoIds(report).length === 0 && !report.summary?.trim();
}

/* ----------------------------------------------- the whole-job report ----- */

/**
 * How many photographs go on each page of evidence.
 *
 * The server's bound is 1 to 4 and it rejects anything else, so these are the
 * only four values worth offering. One per page is a document somebody reads;
 * four is a contact sheet with a caption. Two is the default because it is the
 * one that survives being printed.
 */
export const PHOTOS_PER_PAGE_CHOICES = [1, 2, 3, 4] as const;
export const DEFAULT_PHOTOS_PER_PAGE = 2;

/**
 * The whole-job report's title rule, which is NOT `reportTitleError`.
 *
 * Deliberately a second function rather than a shared one: a built report needs
 * a title because a person is naming it, and `comprehensiveReportInputSchema`
 * marks it `.optional()` because the service writes its own when none is given.
 * Folding them together would either force a title the server does not want or
 * stop asking for one the builder does.
 */
export function comprehensiveTitleError(title: string): string | null {
  const trimmed = title.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_REPORT_TITLE) {
    return `That title is ${trimmed.length - MAX_REPORT_TITLE} characters too long.`;
  }
  return null;
}

export function photosPerPageError(value: number): string | null {
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    return "Pick between one and four photos a page.";
  }
  return null;
}

/**
 * What to warn about after a report is generated, or null.
 *
 * The report is still made, with the photos and client details. What is missing
 * is the written text, and somebody about to send it needs to know that.
 */
export function reportAiWarning(result: { aiFailed: string | null }): string | null {
  if (!result.aiFailed) return null;
  return "AI could not write this one, so the report has your photos and the client details but no written text. It did not count toward your monthly AI reports. You can write it yourself, or discard it and try again later.";
}

/**
 * The clock time on a report, for telling two of them apart.
 *
 * Reports are titled from their date, so two written on the same day carry the
 * same name. On the phone their subtitles match too - same photo count, same
 * "no write-up yet", same "2w ago" - which leaves two rows that are identical
 * in every visible respect, each with its own delete button.
 *
 * That is not a theoretical hazard. Two reports on this workspace were created
 * 32 minutes apart on 29 July and render as the same row twice.
 *
 * Local time, because the person reading it is standing where the work
 * happened, and 24-hour because "00:33" is unambiguous where "12:33 AM" invites
 * a second look.
 */
export function reportClockTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/**
 * Which reports in a list need their time shown.
 *
 * Only the ones that would otherwise be indistinguishable. Stamping a time on
 * every row would be noise on the common case, where the title already says
 * which report this is.
 */
export function ambiguousReportIds(
  reports: ReadonlyArray<{ id: string; title: string }>,
): Set<string> {
  const byTitle = new Map<string, string[]>();
  for (const report of reports) {
    const key = report.title.trim();
    byTitle.set(key, [...(byTitle.get(key) ?? []), report.id]);
  }
  const ambiguous = new Set<string>();
  for (const ids of byTitle.values()) {
    if (ids.length > 1) for (const id of ids) ambiguous.add(id);
  }
  return ambiguous;
}

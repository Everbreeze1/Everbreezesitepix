/**
 * Reports and documents made in this tab that nobody has said yes or no to yet.
 *
 * A report is stored the moment it is made, so a closed tab or a crash never
 * loses one. The mark only means "ask on the way out" (Aj, 2027-01-02: going
 * back should ask to save or discard, "because many reports can get duplicate
 * generated this way"). It lives in sessionStorage: a refresh still asks, and
 * a closed tab simply leaves the report saved.
 */
import type { NewKind } from "@everlumen/shared";

const key = (id: string) => `everlumen:newReport:${id}`;

export function markNewReport(id: string, kind: NewKind = "report"): void {
  try {
    sessionStorage.setItem(key(id), kind);
  } catch {
    /* Storage is off: the report just stays saved. */
  }
}

export function isNewReport(id: string): boolean {
  try {
    return sessionStorage.getItem(key(id)) !== null;
  } catch {
    return false;
  }
}

/** What it was made as, or null when there is nothing to ask. */
export function newReportKind(id: string): NewKind | null {
  if (!isNewReport(id)) return null;
  return sessionStorage.getItem(key(id)) === "document" ? "document" : "report";
}

export function keepNewReport(id: string): void {
  try {
    sessionStorage.removeItem(key(id));
  } catch {
    /* As above. */
  }
}

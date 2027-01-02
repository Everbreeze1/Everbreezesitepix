/**
 * Reports and documents made since the app opened that nobody has said yes or no to yet.
 *
 * A report is stored the moment it is made, so closing the app never loses
 * one. The mark only means "ask on the way out": Save or Discard (Aj,
 * 2027-01-02). It is kept in memory, so quitting leaves the report saved.
 *
 * Only a type is imported, so a test can read it.
 */
import type { NewKind } from "@everlumen/shared";

const waiting = new Map<string, symbol | null>();
const kinds = new Map<string, NewKind>();

export function markNewReport(id: string, kind: NewKind = "report"): void {
  waiting.set(id, null);
  kinds.set(id, kind);
}

export function newReportKind(id: string): NewKind {
  return kinds.get(id) ?? "report";
}

export function isNewReport(id: string): boolean {
  return waiting.has(id);
}

/** Saved, shared or deleted: nothing left to ask. */
export function keepNewReport(id: string): void {
  waiting.delete(id);
}

/**
 * The first screen to show the report does the asking. Its editor opens on top
 * of the reader, and closing that must not ask as well.
 */
export function claimNewReport(id: string, screen: symbol): boolean {
  if (waiting.get(id) !== null) return false;
  waiting.set(id, screen);
  return true;
}

/** The asking screen is gone without an answer: the report stays saved. */
export function releaseNewReport(id: string, screen: symbol): void {
  if (waiting.get(id) === screen) waiting.delete(id);
}

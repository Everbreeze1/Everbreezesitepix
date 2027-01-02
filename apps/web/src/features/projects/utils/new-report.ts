/**
 * Reports made in this tab that nobody has said yes or no to yet.
 *
 * A report is stored the moment it is made, so a closed tab or a crash never
 * loses one. The mark only means "ask on the way out" (Aj, 2027-01-02: going
 * back should ask to save or discard, "because many reports can get duplicate
 * generated this way"). It lives in sessionStorage: a refresh still asks, and
 * a closed tab simply leaves the report saved.
 */
const key = (id: string) => `everlumen:newReport:${id}`;

export function markNewReport(id: string): void {
  try {
    sessionStorage.setItem(key(id), "1");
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

export function keepNewReport(id: string): void {
  try {
    sessionStorage.removeItem(key(id));
  } catch {
    /* As above. */
  }
}

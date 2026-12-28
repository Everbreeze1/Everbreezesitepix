/**
 * Which query results are written to the phone and read back on next launch.
 *
 * Import-free so the rule can be tested.
 */
export function canPersistQuery(query: {
  queryKey: readonly unknown[];
  state: { status: string; data?: unknown };
}): boolean {
  /*
   * Never persist signed URLs. They carry a one-hour expiry, so a restored
   * cache from this morning would hand every tile a URL the storage API now
   * rejects, and the grid would come back as a screen of broken images that a
   * refresh does not fix.
   */
  if (query.queryKey[0] === "photo-urls") return false;
  /*
   * Nor a Map or a Set. The cache is JSON, which turns either into `{}`, and
   * the screen that then calls `.get` on it fails on every launch.
   */
  const { data } = query.state;
  if (data instanceof Map || data instanceof Set) return false;
  return query.state.status === "success";
}

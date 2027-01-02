import type { QueryClient } from "@tanstack/react-query";

/**
 * A different account means a different cache.
 *
 * The query cache outlives a sign-out, so without this the next person to sign
 * in on the same browser tab is served the last person's answers until each one
 * goes stale - including whether they are Everlumen staff, which is how a crew
 * member could see the Admin row after a staff account signed out. The server
 * refused them anyway; the screen should never have offered it. The phone app
 * has the same rule in its own `lib/auth.tsx`.
 */
export function dropPreviousAccountData(
  queryClient: QueryClient,
  previousUserId: string | null,
  userId: string | null,
): void {
  if (!previousUserId || previousUserId === userId) return;
  // Signed out: forget everything. Nothing should be refetched without a user.
  if (!userId) queryClient.clear();
  // Straight from one account to another (a sign-in in a second tab): screens
  // are still mounted, so empty the cache and have them ask again.
  else void queryClient.resetQueries();
}

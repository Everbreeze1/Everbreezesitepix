import { getSupabaseAdmin } from "./supabase";

/*
 * A suspension has to stop somebody who is already signed in.
 *
 * Suspending is a ban in Supabase Auth, which refuses new sign-ins and session
 * renewals. The access token already in the browser stays valid until it
 * expires, up to an hour, and it is verified without asking whether the account
 * is banned. So for that hour a suspended superadmin could still use the admin
 * console, including to reinstate themselves. This is the missing question.
 */

/** Shown to the person, so it says what happened and nothing about how. */
export const SUSPENDED_MESSAGE =
  "This account is suspended. If you think that's a mistake, contact Everlumen support.";

/*
 * How long a "not suspended" answer is reused, so a screen that makes ten calls
 * asks once. Suspending clears it in this process; this is the ceiling for any
 * other process.
 */
const TRUST_MS = 15_000;
const MAX_REMEMBERED = 5_000;
const clearedUntil = new Map<string, number>();

export function isBanned(bannedUntil: unknown, now = Date.now()): boolean {
  return typeof bannedUntil === "string" && new Date(bannedUntil).getTime() > now;
}

/** Forget what we knew, so the next request asks again. */
export function forgetSuspensionCheck(userId: string): void {
  clearedUntil.delete(userId);
}

export async function isSuspended(userId: string): Promise<boolean> {
  const now = Date.now();
  if ((clearedUntil.get(userId) ?? 0) > now) return false;

  const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(userId);
  if (error || !data?.user) {
    /*
     * Could not ask. Let the request through: the token itself was valid, and
     * refusing would turn a hiccup in the auth service into every customer being
     * locked out. Not remembered, so the next request asks again. Admin does not
     * lean on this - suspending also removes the staff row.
     */
    console.error("[suspension] could not check an account:", error?.message ?? "no user");
    return false;
  }
  if (isBanned((data.user as { banned_until?: unknown }).banned_until, now)) {
    clearedUntil.delete(userId);
    return true;
  }
  if (clearedUntil.size >= MAX_REMEMBERED) clearedUntil.clear();
  clearedUntil.set(userId, now + TRUST_MS);
  return false;
}

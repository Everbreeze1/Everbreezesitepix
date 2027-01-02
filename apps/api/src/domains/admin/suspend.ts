import { getSupabaseAdmin } from "../../lib/supabase";
import { getPlatformAdminRole, requirePlatformAdmin } from "../../lib/admin-context";
import { forgetSuspensionCheck } from "../../lib/suspension";

/**
 * Suspend one account, for the single and the bulk action alike.
 *
 * Suspending staff also takes them off the staff list, so reinstating them later
 * gives back the account and not the console. That makes it a revoke, which is
 * superadmin-only: a support admin must not be able to remove a superadmin.
 * Nobody can suspend themselves, which is also what guarantees a superadmin is
 * always left.
 *
 * Long rather than permanent: an accidental permanent lockout of a paying
 * customer is worse than one that has to be renewed.
 */
export async function suspendAccount(
  actorId: string,
  userId: string,
): Promise<{ adminRemoved: boolean }> {
  if (actorId === userId) throw new Error("You can't suspend your own account.");
  const wasAdmin = (await getPlatformAdminRole(userId)) !== null;
  if (wasAdmin) await requirePlatformAdmin(actorId, "owner");

  const admin = getSupabaseAdmin();
  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: "876000h",
  } as any);
  if (error) throw new Error(error.message);
  forgetSuspensionCheck(userId);

  // Always, not only when `wasAdmin`: that read answers null when it fails.
  const { error: revokeError } = await (admin as any)
    .from("platform_admins")
    .delete()
    .eq("user_id", userId);
  if (revokeError) {
    throw new Error(
      "The account is suspended, but its admin access could not be removed. Try again, or revoke it below.",
    );
  }
  return { adminRemoved: wasAdmin };
}

export async function reinstateAccount(userId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().auth.admin.updateUserById(userId, {
    ban_duration: "none",
  } as any);
  if (error) throw new Error(error.message);
}

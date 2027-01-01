import {
  COMPANY_DETAIL_COLUMNS,
  pickCompanyDetails,
  usesOwnCompanyDetails,
  withCompanyDetails,
} from "@everlumen/shared";
import { getSupabaseAdmin } from "./supabase";

/**
 * An author's profile, branded as their company.
 *
 * Call it on the `profiles` row of whoever made the thing being drawn. For an
 * owner, an admin or somebody with no team the row comes back untouched. For
 * the rest of the team the company fields are the owner's, whatever the
 * author's own row says: a person can always write their own `profiles` row, so
 * this is what stops a crew member's edit from reaching a client.
 */
export async function withTeamCompanyDetails<T>(
  profile: T,
  userId: string | null | undefined,
): Promise<T> {
  if (!profile || !userId) return profile;
  const admin = getSupabaseAdmin() as any;

  const { data: membership } = await admin
    .from("team_members")
    .select("team_id, role")
    .eq("user_id", userId)
    .maybeSingle();
  if (!membership || usesOwnCompanyDetails(membership.role)) return profile;

  const { data: owner } = await admin
    .from("team_members")
    .select("user_id")
    .eq("team_id", membership.team_id)
    .eq("role", "owner")
    .maybeSingle();
  if (!owner) return profile;

  const { data: details } = await admin
    .from("profiles")
    .select(COMPANY_DETAIL_COLUMNS)
    .eq("id", owner.user_id)
    .maybeSingle();
  return withCompanyDetails(profile, pickCompanyDetails(details));
}

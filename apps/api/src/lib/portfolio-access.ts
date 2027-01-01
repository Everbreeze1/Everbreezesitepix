import { can } from "@everlumen/shared/team-permissions";
import { loadMemberAccess } from "./member-access";
import { getSupabaseAdmin } from "./supabase";
import { getCallerTeamPlan } from "./team-plan";
import type { AuthedContext } from "./user-context";

const refuse = (message: string, status: number) => Object.assign(new Error(message), { status });

/**
 * Refuses anybody who may not run the Portfolio, and returns the team it is for.
 *
 * Owner, admin, manager, or a custom position with the Portfolio switch. Hiding the page is not enough: every one of
 * these operations can be called by hand. The database holds the same line in
 * `can_manage_portfolio` (20270104000000_team_positions.sql).
 *
 * `google` narrows it to owner and admin, because connecting a Google listing
 * also rewrites the company's review links, which a manager may not change.
 */
export async function requirePortfolioRole(
  ctx: AuthedContext,
  opts: { google?: boolean } = {},
): Promise<{ teamId: string; role: string }> {
  const access = await loadMemberAccess(getSupabaseAdmin(), ctx.userId);
  if (!access.teamId || !access.role) {
    throw refuse("You need a team before you can publish a portfolio.", 400);
  }
  if (!can(access, "manage_portfolio")) {
    throw refuse("Only an owner or manager can open the Portfolio.", 403);
  }
  if (opts.google && !can(access, "manage_users")) {
    throw refuse("Only an owner or admin can change the Google listing.", 403);
  }
  return { teamId: access.teamId, role: access.role };
}

/**
 * The role, plus a plan that includes the Portfolio.
 *
 * The plan is read with the service role: only the owner can read the team row,
 * so asking as a manager answers "starter" on a team that has paid. For the
 * same reason the refusal tells only the owner that the plan is why.
 */
export async function requirePortfolioAccess(
  ctx: AuthedContext,
  opts: { google?: boolean } = {},
): Promise<{ teamId: string; role: string }> {
  const member = await requirePortfolioRole(ctx, opts);
  const plan = await getCallerTeamPlan(getSupabaseAdmin(), ctx.userId);
  if (!plan.isTeam) {
    throw refuse(
      member.role === "owner"
        ? "The Portfolio site requires the Team plan."
        : "The Portfolio is not available on this account.",
      403,
    );
  }
  return member;
}

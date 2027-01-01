import { can } from "@everlumen/shared/team-permissions";
import { getSupabaseAdmin } from "./supabase";
import { getCallerTeamPlan } from "./team-plan";
import type { AuthedContext } from "./user-context";

const refuse = (message: string, status: number) => Object.assign(new Error(message), { status });

/**
 * Refuses anybody who may not run the Portfolio, and returns the team it is for.
 *
 * Owner, admin and manager only. Hiding the page is not enough: every one of
 * these operations can be called by hand. The database holds the same line in
 * `can_manage_portfolio` (20270103180000_portfolio_managers_only.sql).
 *
 * `google` narrows it to owner and admin, because connecting a Google listing
 * also rewrites the company's review links, which a manager may not change.
 */
export async function requirePortfolioRole(
  ctx: AuthedContext,
  opts: { google?: boolean } = {},
): Promise<{ teamId: string; role: string }> {
  const { data } = await (ctx.supabase as any)
    .from("team_members")
    .select("team_id, role")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (!data) throw refuse("You need a team before you can publish a portfolio.", 400);
  if (!can(data.role, "manage_portfolio")) {
    throw refuse("Only an owner or manager can open the Portfolio.", 403);
  }
  if (opts.google && !can(data.role, "manage_users")) {
    throw refuse("Only an owner or admin can change the Google listing.", 403);
  }
  return { teamId: data.team_id, role: data.role };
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

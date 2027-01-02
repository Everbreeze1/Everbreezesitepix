import { getSupabaseAdmin } from "../../lib/supabase";
import { getCallerTeamPlan, type BillingTier } from "../../lib/team-plan";
import type { AuthedContext } from "../../lib/user-context";

/*
 * AI reports: the whole job, photos somebody picked, or a walkthrough. Each
 * one written counts once, whichever it was made from (Aj, 2027-01-02).
 *
 * Starter gets a few a month to try, shared by the company. Pro is per person.
 * Team is unlimited. apps/web/src/hooks/use-subscription.tsx and
 * apps/web/src/lib/pricing.ts show these numbers; keep them in step.
 */
export const STARTER_AI_REPORTS_PER_MONTH = 3;
export const PRO_AUTO_REPORTS_PER_MONTH = 100;

/** What an AI report is written from. */
export type AiReportSource = "walkthrough" | "photos" | "project";

export interface AutoReportQuota {
  tier: BillingTier;
  used: number;
  /** `Infinity` on Team - unlimited. */
  limit: number;
  remaining: number;
}

/** Start of the current UTC calendar month - the window the quota resets on. */
function monthStart(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

/** Everyone on this person's team, themselves included. */
async function companyUserIds(userId: string): Promise<string[]> {
  const admin = getSupabaseAdmin();
  const { data: mine } = await admin
    .from("team_members" as any)
    .select("team_id")
    .eq("user_id", userId)
    .maybeSingle();
  const teamId = (mine as unknown as { team_id?: string } | null)?.team_id;
  if (!teamId) return [userId];
  const { data: rows } = await admin
    .from("team_members" as any)
    .select("user_id")
    .eq("team_id", teamId);
  const ids = ((rows as unknown as Array<{ user_id: string | null }>) ?? [])
    .map((row) => row.user_id)
    .filter((id): id is string => !!id);
  return [...new Set([userId, ...ids])];
}

/** Platform admins use the AI without a plan, as they can everywhere else. */
async function isPlatformAdmin(supabase: AuthedContext["supabase"], userId: string) {
  const { data } = await supabase.rpc(
    "has_role" as never,
    { _user_id: userId, _role: "admin" } as never,
  );
  return !!data;
}

function refuse(message: string): never {
  throw Object.assign(new Error(message), { status: 403 });
}

function usedUpMessage(limit: number): string {
  return limit === STARTER_AI_REPORTS_PER_MONTH
    ? `Your company has used its ${STARTER_AI_REPORTS_PER_MONTH} AI reports for this month. ` +
        "You can still write reports yourself."
    : `You've used all ${PRO_AUTO_REPORTS_PER_MONTH} AI reports included with Pro this month. ` +
        "Upgrade to Team for unlimited AI reports, or wait until next month.";
}

/**
 * Month-to-date Auto Report usage for a user. Counted with the service role so
 * the number is authoritative regardless of the caller's RLS view.
 */
export async function getAutoReportQuota(
  supabase: AuthedContext["supabase"],
  userId: string,
): Promise<AutoReportQuota> {
  const plan = await getCallerTeamPlan(supabase, userId);
  const limit = plan.isTeam
    ? Number.POSITIVE_INFINITY
    : plan.isPro
      ? PRO_AUTO_REPORTS_PER_MONTH
      : plan.isActive
        ? STARTER_AI_REPORTS_PER_MONTH
        : (await isPlatformAdmin(supabase, userId))
          ? Number.POSITIVE_INFINITY
          : 0;

  const counted = limit === STARTER_AI_REPORTS_PER_MONTH ? await companyUserIds(userId) : [userId];
  const { count } = await getSupabaseAdmin()
    .from("auto_report_generations" as any)
    .select("id", { count: "exact", head: true })
    .in("created_by", counted)
    .gte("created_at", monthStart());

  const used = count ?? 0;
  return {
    tier: plan.tier,
    used,
    limit,
    remaining:
      limit === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : Math.max(0, limit - used),
  };
}

/**
 * Throws unless the caller may generate another Auto Report right now.
 * Call *before* spending an LLM request.
 */
export async function assertAutoReportAllowed(
  supabase: AuthedContext["supabase"],
  userId: string,
  source: AiReportSource = "walkthrough",
): Promise<AutoReportQuota> {
  const quota = await getAutoReportQuota(supabase, userId);
  if (quota.limit === 0) refuse("AI reports need an active plan.");
  // Recording a walkthrough is Pro and Team, so a report from one is too.
  if (source === "walkthrough" && quota.limit === STARTER_AI_REPORTS_PER_MONTH) {
    refuse("Reports from walkthroughs are on Pro and Team. Upgrade your plan to make one.");
  }
  if (quota.remaining <= 0) refuse(usedUpMessage(quota.limit));
  return quota;
}

/**
 * Take the slot BEFORE spending the LLM request, then confirm it was really
 * available.
 *
 * `assertAutoReportAllowed` on its own is check-then-act with a 10-60 second
 * model call in the middle, so N concurrent requests all counted the same
 * `used` value, all passed, and all generated - a Pro account capped at 100
 * could run well past it just by clicking twice. Writing the ledger row first
 * and re-counting afterwards makes the row itself the reservation: whoever ends
 * up beyond the limit releases theirs and is refused.
 *
 * Returns the reservation id so the caller can release it if generation fails -
 * nobody should burn quota on a report they never received.
 */
export async function reserveAutoReport(
  supabase: AuthedContext["supabase"],
  /** Null when the report is not written from a walkthrough. */
  walkthroughId: string | null,
  userId: string,
  source: AiReportSource = "walkthrough",
): Promise<{ quota: AutoReportQuota; reservationId: string | null }> {
  const quota = await assertAutoReportAllowed(supabase, userId, source);

  const { data: row, error } = await getSupabaseAdmin()
    .from("auto_report_generations" as any)
    .insert({ walkthrough_id: walkthroughId, created_by: userId, plan: quota.tier })
    .select("id")
    .single();

  // Ledger unavailable: let the generation through rather than block paid work
  // on a bookkeeping table. Under-counting one report beats refusing a report
  // the customer is entitled to - the same trade-off the old code made.
  if (error || !row) {
    console.warn("[walkthrough] failed to reserve Auto Report usage", {
      walkthroughId,
      userId,
      error: error?.message,
    });
    return { quota, reservationId: null };
  }

  // `auto_report_generations` is absent from the generated types, so the row
  // shape has to be asserted through `unknown` - same gap as elsewhere.
  const reservationId = (row as unknown as { id: string }).id;
  if (quota.limit !== Number.POSITIVE_INFINITY) {
    const after = await getAutoReportQuota(supabase, userId);
    if (after.used > quota.limit) {
      await releaseAutoReport(reservationId);
      refuse(usedUpMessage(quota.limit));
    }
  }

  return { quota, reservationId };
}

/** Hand a reserved slot back - generation failed, so it was never consumed. */
export async function releaseAutoReport(reservationId: string | null): Promise<void> {
  if (!reservationId) return;
  const { error } = await getSupabaseAdmin()
    .from("auto_report_generations" as any)
    .delete()
    .eq("id", reservationId);
  if (error) {
    console.warn("[walkthrough] failed to release Auto Report reservation", {
      reservationId,
      error: error.message,
    });
  }
}

import {
  can,
  normaliseRole,
  positionAccess,
  positionJobTitle,
  type Capability,
  type TeamAccess,
} from "@everlumen/shared/team-permissions";
import { getSupabaseAdmin } from "./supabase";
import { ACTIVE_SUBSCRIPTION_STATUSES, type BillingTier } from "./team-plan";

type SupabaseAdmin = ReturnType<typeof getSupabaseAdmin>;

/** A position an owner or admin made up: a name and a set of switches. */
export type TeamPosition = { id: string; name: string; permissions: string[] };

export type MemberAccess = TeamAccess & {
  /** Null for a solo account, which owns everything it has. */
  teamId: string | null;
  role: string | null;
};

const refuse = (message: string) => Object.assign(new Error(message), { status: 403 });

/** The billing tier a team is actually on. Read with the service role. */
export async function tierForTeam(
  supabaseAdmin: SupabaseAdmin,
  teamId: string,
): Promise<BillingTier> {
  const { data: team } = await supabaseAdmin
    .from("teams" as any)
    .select("plan, subscription_status, is_internal")
    .eq("id", teamId)
    .maybeSingle();
  if ((team as any)?.is_internal) return "team";
  const plan = (team as any)?.plan;
  if (!ACTIVE_SUBSCRIPTION_STATUSES.has((team as any)?.subscription_status)) return "starter";
  return plan === "pro" || plan === "team" ? plan : "starter";
}

/**
 * A company's own positions, oldest first.
 *
 * Empty when the table is not there yet: migrations are run by hand, so this can
 * be live before 20270104000000_team_positions.sql, and until then nobody can
 * hold a position.
 */
export async function teamPositions(
  supabaseAdmin: SupabaseAdmin,
  teamId: string,
): Promise<TeamPosition[]> {
  const { data } = await supabaseAdmin
    .from("team_positions" as any)
    .select("id, name, permissions")
    .eq("team_id", teamId)
    .order("created_at", { ascending: true });
  return ((data as any[]) ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    permissions: p.permissions ?? [],
  }));
}

/**
 * What one membership or invite row amounts to.
 *
 * A position counts only on crew and only on the Team plan; off it, its holder
 * is a technician again. `member_permissions()` in the database says the same.
 */
export function accessOfRow(
  row: { role?: string | null; position_id?: string | null },
  positions: readonly TeamPosition[],
  tier: BillingTier,
): TeamAccess {
  const role = normaliseRole(row.role);
  const held = row.position_id ? positions.find((p) => p.id === row.position_id) : undefined;
  const crew = role === "standard" || role === "restricted";
  return held && crew && tier === "team"
    ? { ...positionAccess(held.permissions), role }
    : { role: row.role };
}

/** What this person may do. Every server check asks this. */
export async function loadMemberAccess(
  supabaseAdmin: SupabaseAdmin,
  userId: string,
): Promise<MemberAccess> {
  // `*` and not a list, so it also works before `position_id` exists.
  const { data: row, error } = await supabaseAdmin
    .from("team_members" as any)
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  // A failed read must not look like "no team", which is allowed everything.
  if (error) throw new Error(error.message);
  if (!row) return { teamId: null, role: null };

  const member = row as any;
  const base = { teamId: member.team_id as string, role: member.role as string };
  if (!member.position_id) return base;
  const [positions, tier] = await Promise.all([
    teamPositions(supabaseAdmin, member.team_id),
    tierForTeam(supabaseAdmin, member.team_id),
  ]);
  return { ...base, permissions: accessOfRow(member, positions, tier).permissions };
}

/**
 * The title printed under somebody's name: the one typed for them, or else
 * their position. Blank for an owner or admin with nothing typed.
 */
export async function jobTitleFor(
  userId: string,
  typed: string | null | undefined,
): Promise<string | null> {
  if (typed?.trim()) return typed;
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("team_members" as any)
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  const member = data as any;
  if (!member) return null;
  if (!member.position_id) return positionJobTitle({ role: member.role });
  const [positions, tier] = await Promise.all([
    teamPositions(admin, member.team_id),
    tierForTeam(admin, member.team_id),
  ]);
  const held = accessOfRow(member, positions, tier).permissions
    ? positions.find((p) => p.id === member.position_id)
    : undefined;
  return positionJobTitle({ role: member.role, position: held });
}

/** `can`, where a solo account may do everything. */
export function accessAllows(access: MemberAccess, capability: Capability): boolean {
  return access.teamId === null || can(access, capability);
}

/** Refuse with `message` unless the caller holds `capability`. */
export async function requireCapability(
  userId: string,
  capability: Capability,
  message: string,
): Promise<MemberAccess> {
  const access = await loadMemberAccess(getSupabaseAdmin(), userId);
  if (!accessAllows(access, capability)) throw refuse(message);
  return access;
}

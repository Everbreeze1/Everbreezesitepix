import { randomUUID } from "expo-crypto";
import { api } from "@/lib/api";
import type {
  BillingTier,
  PortfolioAccess,
  PositionOption,
} from "@everlumen/shared/team-permissions";
import type { CompanyDetails } from "@everlumen/shared";
import type { TeamInvite, TeamMember } from "./team-roster";

/**
 * Team administration.
 *
 * Every one of these is an existing `/v1/rpc` op, and none of them could be a
 * direct RLS write. Inviting sends mail and mints a token with the service
 * role; removing a member has to detach their project assignments in the same
 * breath; re-roling is gated on the caller's own role and the team's plan.
 * These are the operations the API layer exists for.
 *
 * Nothing here goes through the offline outbox, and that is a decision rather
 * than an omission. The queue exists so field work survives a basement, and
 * team administration is not field work: it is done once, deliberately, and an
 * invite that silently sends itself twenty minutes later when signal returns is
 * worse than one that fails and says so.
 */

export type Team = {
  id: string;
  name: string | null;
  plan: string | null;
  subscription_status: string | null;
  member_limit: number | null;
};

export type MyTeam = {
  team: Team | null;
  members: TeamMember[];
  invites: TeamInvite[];
  /** The owner's letterhead, for a member who carries it. Null for owner and admin. */
  companyDetails: CompanyDetails | null;
  myRole: string | null;
  /** What they may do, from the server. Missing from one older than positions. */
  myPermissions?: string[] | null;
  myPosition?: { id: string; name: string } | null;
  /** The positions they may give somebody. */
  positionOptions?: PositionOption[];
  /** May change templates, on a plan that has them. Says nothing about the plan. */
  canEditTemplates?: boolean;
  /** Worked out by the server, which alone can read the plan for a manager. */
  portfolioAccess?: PortfolioAccess;
  plan: BillingTier;
  memberLimit: number;
  subscriptionStatus: string;
  isActive: boolean;
  /** Staff workspaces, which the web treats as Team regardless of plan. */
  isInternal: boolean;
};

/**
 * The whole roster in one call.
 *
 * The op assembles it with the service role: profiles and email-confirmation
 * state live in tables a client cannot read, so a direct query would give a
 * list of uuids with no names on it.
 */
export async function getMyTeam(): Promise<MyTeam> {
  const result = await api.rpc<Partial<MyTeam>>("getMyTeam");
  return {
    team: result?.team ?? null,
    members: result?.members ?? [],
    invites: result?.invites ?? [],
    companyDetails: result?.companyDetails ?? null,
    myRole: result?.myRole ?? null,
    myPermissions: result?.myPermissions,
    myPosition: result?.myPosition,
    positionOptions: result?.positionOptions,
    canEditTemplates: result?.canEditTemplates,
    portfolioAccess: result?.portfolioAccess,
    // Defaulted the same way the server defaults them, so somebody with no
    // team sees an empty roster rather than a crash.
    plan: (result?.plan as BillingTier) ?? "starter",
    memberLimit: result?.memberLimit ?? 2,
    subscriptionStatus: result?.subscriptionStatus ?? "inactive",
    isActive: result?.isActive ?? false,
    isInternal: result?.isInternal ?? false,
  };
}

/**
 * Invite by email with any role the plan and the inviter's own role allow:
 * the server normalises it and checks `canManageMember`, the same rule the
 * picker filters on, so a Manager inviting an Admin is refused there too.
 */
export async function inviteMember(email: string, position: PositionOption): Promise<void> {
  const { role, positionId } = position;
  await api.rpc("inviteMember", { email, role, positionId }, { idempotencyKey: randomUUID() });
}

export async function revokeInvite(inviteId: string): Promise<void> {
  await api.rpc("revokeInvite", { inviteId });
}

export async function resendInvite(inviteId: string): Promise<void> {
  await api.rpc("resendInvite", { inviteId }, { idempotencyKey: randomUUID() });
}

export async function resendMemberConfirmation(memberId: string): Promise<void> {
  await api.rpc("resendMemberConfirmation", { memberId }, { idempotencyKey: randomUUID() });
}

export async function removeMember(memberId: string): Promise<void> {
  await api.rpc("removeMember", { memberId });
}

/** Give somebody another position. `positionId` wins over `role` on the server. */
export async function updateMemberRole(memberId: string, position: PositionOption): Promise<void> {
  const { role, positionId } = position;
  await api.rpc("updateMemberRole", { memberId, role, positionId });
}

/** The server allows it for whoever `canManageMember` lets manage them. */
export async function updateMemberJobTitle(memberId: string, jobTitle: string): Promise<void> {
  await api.rpc("updateMemberJobTitle", { memberId, jobTitle: jobTitle.trim() || null });
}

export async function leaveTeam(): Promise<void> {
  await api.rpc("leaveTeam");
}

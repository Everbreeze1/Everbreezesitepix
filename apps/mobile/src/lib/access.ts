import { can, readPortfolioAccess } from "@everlumen/shared/team-permissions";

/**
 * Who may see what, as rules.
 *
 * No React and no network, so it can be tested. The gates here are all decided
 * by the server; the app only reads the answer.
 *
 * **Platform admin** is membership of `platform_admins`, which has no client
 * access at all. `checkIsPlatformAdmin` is the only way to ask, and it is the
 * same op the web's admin layout and sidebar ask. Anything other than a clear
 * yes is a no: showing the console to a subscriber exposes other customers'
 * data, while hiding it from staff costs them one trip to the web.
 *
 * **Account owner** is `myRole === "owner"` on the caller's team, from
 * `getMyTeam`, the same field the web sidebar branches on.
 *
 * **The Portfolio** is the company's public face: owner, admin and manager (Aj,
 * 2027-01-01), on a plan that includes it. See `canOpenPortfolio`. Not knowing
 * yet is a no, so the row appears once the answer arrives rather than flashing
 * for somebody who then loses it.
 *
 * **Workspace settings** follow the role matrix in `team-permissions.ts`, the
 * one the API refuses with. See `workspaceAccess`.
 */

export type AdminRole = "support" | "billing" | "superadmin";

export type AdminAccess = { isAdmin: boolean; role: AdminRole | null };

/** Reads `checkIsPlatformAdmin`'s answer, failing closed on any other shape. */
export function readAdminAccess(result: unknown): AdminAccess {
  const value = (result ?? {}) as { isAdmin?: unknown; isPlatformAdmin?: unknown; role?: unknown };
  const isAdmin = value.isAdmin === true || value.isPlatformAdmin === true;
  const role =
    value.role === "support" || value.role === "billing" || value.role === "superadmin"
      ? value.role
      : null;
  return { isAdmin, role: isAdmin ? role : null };
}

/** Owner of the account: the team's `owner` role, and nothing less. */
export function isAccountOwner(team: { myRole?: string | null } | null | undefined): boolean {
  return team?.myRole === "owner";
}

/**
 * Whether the Portfolio is offered to this person at all. `locked` is a no here:
 * the app has nowhere to send an owner whose plan lacks it, and the website does.
 */
export function canOpenPortfolio(team: Parameters<typeof readPortfolioAccess>[0]): boolean {
  return readPortfolioAccess(team) === "open";
}

export type WorkspaceAccess = {
  /**
   * Collaborators, company details, the business profile and review links:
   * owner and admin, the roles the server lets change them.
   */
  canRunCompany: boolean;
  /** Templates and the label catalog: owner, admin and manager. */
  canManageTemplates: boolean;
};

/**
 * What the signed-in person may change about the workspace.
 *
 * Aj, 2026-12-31, signed in as a team member: "I also shouldn't have a lot of
 * access to the workspace ... only people with privileges have control over
 * this, like the owner". A null role is somebody with no team, who is the whole
 * company. No answer yet is a no to everything.
 */
export function workspaceAccess(
  team: { myRole?: string | null } | null | undefined,
): WorkspaceAccess {
  if (!team) return { canRunCompany: false, canManageTemplates: false };
  const solo = !team.myRole;
  return {
    canRunCompany: solo || can(team.myRole, "manage_users"),
    canManageTemplates: solo || can(team.myRole, "manage_templates"),
  };
}

export type AccessFacts = {
  isPlatformAdmin: boolean;
  canOpenPortfolio: boolean;
  canManageTemplates: boolean;
};

/** Whether a menu row with these flags is drawn for this person. */
export function canSeeGatedItem(
  item: { adminOnly?: boolean; portfolioOnly?: boolean; templatesOnly?: boolean },
  facts: AccessFacts,
): boolean {
  if (item.adminOnly && !facts.isPlatformAdmin) return false;
  if (item.portfolioOnly && !facts.canOpenPortfolio) return false;
  if (item.templatesOnly && !facts.canManageTemplates) return false;
  return true;
}

/**
 * What an admin role may do, mirroring `ROLE_CAPABILITIES` in
 * `apps/api/src/lib/admin-context.ts` and the web's `use-admin-role.ts`.
 *
 * For deciding what to OFFER, never the boundary: every op re-reads the role
 * server-side. An unknown role (the check in flight, or a database without the
 * column) resolves to allowed, as it does on the web, because the server
 * refuses anything the caller may not do.
 */
export type AdminCapability = "read" | "support" | "billing" | "owner";

const ROLE_CAPABILITIES: Record<AdminRole, AdminCapability[]> = {
  support: ["read", "support"],
  billing: ["read", "billing"],
  superadmin: ["read", "support", "billing", "owner"],
};

export function adminCan(role: AdminRole | null, capability: AdminCapability): boolean {
  return role === null ? true : ROLE_CAPABILITIES[role].includes(capability);
}

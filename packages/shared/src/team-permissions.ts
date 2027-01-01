/**
 * The team permission matrix - one definition, both apps.
 *
 * Before this file the product had three roles (`owner`, `admin`, `member`) and
 * no plan gate on any of them, so "Advanced roles & permissions" on the Team
 * pricing card described something a Starter account already had. The matrix
 * below is the client's Team Management spec, section 4.
 *
 * WHY IT LIVES IN `shared` RATHER THAN IN EITHER APP.
 * The web app hides controls with it and the API refuses calls with it, and
 * those two answers must never diverge - a hidden button is not enforcement,
 * but a *visible* button the server then rejects is worse, because the user
 * has already decided they can do the thing. One table, imported by both.
 *
 * WHAT THIS FILE DOES NOT DO.
 * It answers "may this role do X", not "may this role do X to THAT project".
 * `restricted` is defined here as seeing only assigned projects, but the
 * assignment table and the RLS that reads it are a separate change; until that
 * lands, `restricted` must not be assignable. `assignableRoles` enforces that
 * by refusing to offer a role whose scoping is not yet enforced.
 */

/**
 * `member` is the historical name for `standard`, which people read as Technician. Rows in
 * `team_members` still carry it, so it stays in the type and normalises to
 * `standard` rather than being migrated - a data migration that rewrites a role
 * column is a much bigger risk than one extra branch in a lookup.
 */
export type StoredTeamRole = "owner" | "admin" | "manager" | "standard" | "restricted" | "member";

/** The roles the product actually talks about. `member` normalises away. */
export type TeamRole = "owner" | "admin" | "manager" | "standard" | "restricted";

/**
 * A role that can be handed to somebody.
 *
 * `owner` is excluded in the TYPE, not just at runtime, so a caller passing an
 * `assignableRoles()` result straight into `updateMemberRole` cannot compile
 * unless owner is genuinely impossible - which is the guarantee that function
 * makes and now has to keep.
 */
export type AssignableRole = Exclude<TeamRole, "owner">;

export type Capability =
  /** Subscription, seats, payment method, invoices. */
  | "billing"
  /** Invite, remove and re-role anyone on the team. */
  | "manage_users"
  /** Manager's narrower version: re-role their own crew, no billing, no admins. */
  | "manage_own_crew"
  /** Sees every project in the workspace. */
  | "view_all_projects"
  /** Sees only projects they are explicitly assigned to. */
  | "assigned_projects_only"
  /** Deleting projects and other irreversible workspace-level actions. */
  | "destructive_actions"
  /** Editing the shared template and blueprint libraries. */
  | "manage_templates"
  /** Handing a task to somebody else, and editing tasks other people created. */
  | "assign_tasks"
  /** Opening and editing the Portfolio, the company's public website. */
  | "manage_portfolio"
  /** Creating a job. */
  | "create_projects"
  /** Putting people on a job. */
  | "assign_crew"
  /** Sending a contract to be signed. */
  | "send_contracts"
  /** Turning on a link that somebody outside the company can open. */
  | "share_links"
  /** Moving anybody's photos, videos and jobs to Trash, not only your own. */
  | "trash_anything";

/**
 * The switches of a custom position, in the order the editor lists them.
 *
 * Billing, company settings, deleting for good and managing admins are left out
 * on purpose: they stay with the owner and admins. The database refuses them
 * too, in `team_positions_permissions_check` (20270104000000_team_positions.sql).
 */
export const POSITION_SWITCHES = [
  {
    id: "view_all_projects",
    label: "See all jobs",
    hint: "Off: they see only the jobs they are put on.",
  },
  { id: "create_projects", label: "Create jobs" },
  { id: "assign_tasks", label: "Assign tasks to other people" },
  { id: "assign_crew", label: "Put people on jobs" },
  { id: "send_contracts", label: "Send contracts for signature" },
  { id: "share_links", label: "Share links with customers" },
  {
    id: "trash_anything",
    label: "Move anyone's photos and jobs to Trash",
    hint: "Off: only their own.",
  },
  { id: "manage_templates", label: "Edit templates and labels" },
  { id: "manage_portfolio", label: "Run the Portfolio" },
  { id: "manage_own_crew", label: "Invite and manage technicians" },
] as const satisfies ReadonlyArray<{ id: Capability; label: string; hint?: string }>;

export type PositionPermission = (typeof POSITION_SWITCHES)[number]["id"];

export const POSITION_PERMISSIONS = POSITION_SWITCHES.map((s) => s.id) as [
  PositionPermission,
  ...PositionPermission[],
];

/** The longest name a custom position may have. */
export const POSITION_NAME_MAX = 40;

/** What everybody who runs work has, on top of the lists below. */
const EVERYDAY_LEAD: Capability[] = [
  "create_projects",
  "assign_crew",
  "send_contracts",
  "share_links",
  "trash_anything",
];

/**
 * Read this as the spec's table, transposed.
 *
 * `built_in_permissions()` in 20270104000000_team_positions.sql is the same
 * table for the database. If one changes, change both.
 *
 * `owner` and `admin` are deliberately identical here. They differ in exactly
 * one way, and it is not a capability: an owner cannot be removed or re-roled,
 * which `canManageMember` handles below. Giving admins a strictly smaller
 * capability set instead would have quietly demoted every existing admin.
 */
const MATRIX: Record<TeamRole, ReadonlySet<Capability>> = {
  owner: new Set<Capability>([
    "billing",
    "manage_users",
    "manage_own_crew",
    "view_all_projects",
    "destructive_actions",
    "manage_templates",
    "assign_tasks",
    "manage_portfolio",
    ...EVERYDAY_LEAD,
  ]),
  admin: new Set<Capability>([
    "billing",
    "manage_users",
    "manage_own_crew",
    "view_all_projects",
    "destructive_actions",
    "manage_templates",
    "assign_tasks",
    "manage_portfolio",
    ...EVERYDAY_LEAD,
  ]),
  // "Manager can promote a Standard user to lead/sub-manager over their own
  // crew only (no billing or company-wide user management)." So: crew, not
  // users. And "Limited" on destructive actions reads as no - a Manager who
  // can delete a project is not limited in any sense that matters.
  // Managers can author the shared template/checklist/workflow structure, but
  // still cannot manage billing, admins, or destructive workspace actions.
  manager: new Set<Capability>([
    "manage_own_crew",
    "view_all_projects",
    "manage_templates",
    "assign_tasks",
    "manage_portfolio",
    ...EVERYDAY_LEAD,
  ]),
  standard: new Set<Capability>(["view_all_projects", "create_projects", "share_links"]),
  restricted: new Set<Capability>(["assigned_projects_only", "share_links"]),
};

/** Historical `member` rows are Standard. */
export function normaliseRole(role: StoredTeamRole | string | null | undefined): TeamRole {
  if (role === "member" || role == null) return "standard";
  return role in MATRIX ? (role as TeamRole) : "standard";
}

/**
 * Somebody on a team: their role, and what they may do if the server said.
 *
 * `permissions` is the server's own answer and wins over the role, which is how
 * a custom position counts. Without it (an older server, or a saved answer from
 * before positions) the role decides.
 */
export type TeamAccess = {
  role: StoredTeamRole | string | null | undefined;
  permissions?: readonly string[] | null;
};

/** A plain role, or a person with a position. */
export type Actor = StoredTeamRole | string | TeamAccess | null | undefined;

const toAccess = (actor: Actor): TeamAccess =>
  typeof actor === "object" && actor !== null ? actor : { role: actor };

/** The signed-in person, out of `getMyTeam`. Null and no team stay role null. */
export function myAccess(
  team: { myRole?: string | null; myPermissions?: readonly string[] | null } | null | undefined,
): TeamAccess {
  return { role: team?.myRole, permissions: team?.myPermissions };
}

/**
 * The single question every gate should ask.
 *
 * Deny is the default: an unrecognised role normalises to `standard`, which is
 * the least privileged role that can still use the product. A role we do not
 * recognise must never fall through to admin.
 */
export function can(actor: Actor, capability: Capability): boolean {
  const { role, permissions } = toAccess(actor);
  return permissions
    ? permissions.includes(capability)
    : MATRIX[normaliseRole(role)].has(capability);
}

/**
 * `can`, for a screen that knows only what `getMyTeam` said.
 *
 * No answer yet is a no. No role is a solo account, which owns everything.
 */
export function iCan(
  team: { myRole?: string | null; myPermissions?: readonly string[] | null } | null | undefined,
  capability: Capability,
): boolean {
  if (!team) return false;
  return !team.myRole || can(myAccess(team), capability);
}

/** Everything this person may do. */
export function permissionsOf(actor: Actor): Capability[] {
  const { role, permissions } = toAccess(actor);
  return permissions ? ([...permissions] as Capability[]) : [...MATRIX[normaliseRole(role)]];
}

/**
 * May they move this to Trash, or bring it back? Their own always, anybody
 * else's with `trash_anything`. `team` is the answer from `getMyTeam`.
 *
 * The database enforces it in `enforce_trash_rights`.
 */
export function canTrash(
  team: Parameters<typeof iCan>[0],
  ownerId: string | null | undefined,
  myId: string | null | undefined,
): boolean {
  return (!!myId && ownerId === myId) || iCan(team, "trash_anything");
}

/**
 * Which tier may hold this role.
 *
 * Starter is one Admin plus one Technician and nothing else, so it cannot hold
 * the middle of the matrix at all. `restricted` is Team-only: it is the same
 * capability as subcontractor access - scoping a person to named projects
 * rather than the whole company - and that scoping is what Team sells.
 */
export type BillingTier = "starter" | "pro" | "team";

const MIN_TIER: Record<TeamRole, BillingTier> = {
  owner: "starter",
  admin: "starter",
  // Starter's second seat is a Technician with no billing and no settings,
  // which is Standard.
  standard: "starter",
  /*
   * Manager is Team-only, and that is a deliberate reversal.
   *
   * It used to sit on Pro, which left Pro holding two thirds of the hierarchy
   * (Admin / Manager / Standard) and Team adding only the Restricted row on
   * top. "Advanced roles & permissions" then described something a Pro
   * customer mostly already had, which is the same complaint that produced
   * this file in the first place - one tier down.
   *
   * Pro is now flat on purpose: Admin and Member, one level apart, and every
   * Member sits at the same level below the Admin. Everything that makes the
   * hierarchy a hierarchy - a middle tier, and scoping a person to named jobs
   * - is what Team sells.
   */
  manager: "team",
  restricted: "team",
};

const TIER_RANK: Record<BillingTier, number> = { starter: 0, pro: 1, team: 2 };

export function roleAllowedOnTier(role: StoredTeamRole | string, tier: BillingTier): boolean {
  return TIER_RANK[tier] >= TIER_RANK[MIN_TIER[normaliseRole(role)]];
}

/**
 * The roles a team on this tier may actually assign, in matrix order.
 *
 * `owner` is never in the list: it is not granted, it is held by whoever owns
 * the account, and moving it is a transfer rather than a role change.
 *
 * `restricted` is withheld until `assignmentsEnforced` is true. Offering it
 * while the project-assignment RLS is unbuilt would hand someone a role that
 * silently grants full visibility - the worst possible failure for a role
 * whose entire purpose is to restrict.
 */
export function assignableRoles(
  tier: BillingTier,
  opts: { assignmentsEnforced: boolean },
): AssignableRole[] {
  const order: AssignableRole[] = ["admin", "manager", "standard", "restricted"];
  return order.filter((role) => {
    if (role === "restricted" && !opts.assignmentsEnforced) return false;
    return roleAllowedOnTier(role, tier);
  });
}

/**
 * May `actor` change `target`, or give somebody that position?
 *
 * The owner row is immune to everyone, including itself, which is what stops a
 * workspace from ending up with no one who can pay the bill. A Manager reaches
 * only crew - never another Manager, and never an Admin - and never somebody who
 * may do a thing the Manager may not. Passing a position's permissions as the
 * target answers the same question about handing that position out.
 */
export function canManageMember(actor: Actor, target: Actor): boolean {
  const targetRole = normaliseRole(toAccess(target).role);
  if (targetRole === "owner") return false;
  if (can(actor, "manage_users")) return true;
  if (!can(actor, "manage_own_crew")) return false;
  if (targetRole !== "standard" && targetRole !== "restricted") return false;
  // Being limited to some jobs is not a power, so it is not compared.
  return permissionsOf(target).every((p) => p === "assigned_projects_only" || can(actor, p));
}

/** The role a custom position is stored under. The database derives the same. */
export function roleForPosition(permissions: readonly string[]): "standard" | "restricted" {
  return permissions.includes("view_all_projects") ? "standard" : "restricted";
}

/** A person's permissions as the database works them out for a position. */
export function positionAccess(permissions: readonly string[]): TeamAccess {
  const role = roleForPosition(permissions);
  return {
    role,
    permissions: role === "restricted" ? [...permissions, "assigned_projects_only"] : permissions,
  };
}

/** Human label for a role, used in the roster and the invite dialog. */
export const ROLE_LABEL: Record<TeamRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  standard: "Technician",
  restricted: "Technician, assigned jobs only",
};

/**
 * One line explaining what the role actually grants.
 *
 * Not decoration. Until this was rendered next to the role options, an admin
 * picking between Manager and Standard was choosing between two words, with
 * the difference between them written down only in this file. A picker that
 * does not say what it grants is a guess with a confirmation toast on it.
 */
export const ROLE_DESCRIPTION: Record<TeamRole, string> = {
  owner: "Full control, including billing. Cannot be removed.",
  admin: "Full control, including billing, team and every project.",
  manager: "Runs jobs and crew, assigns tasks and sends contracts. No billing, no admins.",
  standard: "Works on every job. Cannot assign tasks, manage the team or see billing.",
  restricted: "Sees only the jobs you assign them. Nothing else in the workspace.",
};

/** One line on what a custom position allows, for the picker. */
export function describePosition(permissions: readonly string[]): string {
  const has = (id: PositionPermission) => permissions.includes(id);
  const extras = POSITION_SWITCHES.filter((s) => s.id !== "view_all_projects" && has(s.id)).map(
    (s) => s.label.charAt(0).toLowerCase() + s.label.slice(1),
  );
  const jobs = has("view_all_projects") ? "Sees all jobs." : "Sees only the jobs they are put on.";
  return extras.length ? `${jobs} Can ${extras.join(", ")}.` : jobs;
}

/** The name of somebody's position: the custom one they hold, or the built-in one. */
export function positionLabel(
  member: { role?: string | null; position?: { name: string } | null } | null | undefined,
): string {
  return member?.position?.name || ROLE_LABEL[normaliseRole(member?.role)];
}

/**
 * The job title printed for somebody who has none typed in: their position.
 * An owner or admin prints nothing, as before, because "Admin" says nothing to
 * a customer.
 */
export function positionJobTitle(
  member: { role?: string | null; position?: { name: string } | null } | null | undefined,
): string | null {
  if (!member?.role) return null;
  if (member.position?.name) return member.position.name;
  const role = normaliseRole(member.role);
  if (role === "owner" || role === "admin") return null;
  return role === "manager" ? "Manager" : "Technician";
}

/**
 * Does this tier have per-user job scoping at all?
 *
 * Two different things get called "assigning" and only one of them is gated.
 * Putting a teammate on a job - the crew list on a project - is ordinary
 * workspace behaviour and every plan has it. SCOPING a person so that the jobs
 * you ticked are the only ones they can see is the Restricted role, and that
 * is Team's. A Pro screen must therefore show the crew picker and must not
 * show the "choose their jobs" picker, because on Pro the second one would
 * appear to restrict somebody and do nothing.
 */
export function tierHasJobScoping(tier: BillingTier): boolean {
  return roleAllowedOnTier("restricted", tier);
}

/**
 * What the Portfolio is to somebody.
 *
 *   open   - they may see it and edit it
 *   locked - their role allows it but the plan does not include it. Said only to
 *            whoever pays: an invited person is never told about the plan
 *   none   - not theirs, so it is not shown at all
 */
export type PortfolioAccess = "open" | "locked" | "none";

/**
 * Owner, admin and manager, on a plan that includes it (Aj, 2027-01-01). A null
 * role is a solo account, which owns itself.
 */
export function portfolioAccessFor(
  actor: StoredTeamRole | string | TeamAccess | null,
  planIncludesIt: boolean,
): PortfolioAccess {
  const { role } = toAccess(actor);
  if (role !== null && !can(actor, "manage_portfolio")) return "none";
  if (planIncludesIt) return "open";
  return role === null || role === "owner" ? "locked" : "none";
}

/**
 * The answer out of `getMyTeam`, or null while it has not arrived.
 *
 * `portfolioAccess` is worked out by the server because only the owner can read
 * the plan. An API without the field yet can still answer for the owner.
 */
export function readPortfolioAccess(
  team:
    | {
        myRole?: string | null;
        portfolioAccess?: PortfolioAccess;
        plan?: string;
        isActive?: boolean;
        isInternal?: boolean;
      }
    | null
    | undefined,
): PortfolioAccess | null {
  if (!team) return null;
  if (team.portfolioAccess) return team.portfolioAccess;
  return portfolioAccessFor(
    team.myRole ?? null,
    !!team.isInternal || (!!team.isActive && team.plan === "team"),
  );
}

/** The columns of a task that decide who may change it. */
export type TaskOwnership = {
  created_by?: string | null;
  assignee_user_id: string | null;
  assignee_email?: string | null;
  assigned_by?: string | null;
};

export type TaskViewer = {
  userId: string | null | undefined;
  /** `myRole` from `getMyTeam`. Null is a solo account; undefined is not known yet. */
  role: string | null | undefined;
  /** `myPermissions` from `getMyTeam`. */
  permissions?: readonly string[] | null;
};

export type TaskRights = {
  /** Hand the task to anybody, or take it off them. */
  canAssign: boolean;
  /** Change the title, details, priority and due date. */
  canEdit: boolean;
  /** Put their own name on a task nobody holds. */
  canTake: boolean;
  /** Take their own name back off a task they took themselves. */
  canGiveBack: boolean;
};

/**
 * What this person may change about a task. Pass null for one being created.
 *
 * Only owners, admins and managers hand out work. A team member creates tasks,
 * edits the ones they created, and takes or gives back work for themselves.
 * Moving a task along, photos and comments are open to everyone and not
 * answered here. Not knowing the role yet is treated as a team member.
 *
 * The database enforces the same rule in `enforce_task_assigner`
 * (20270101000000_task_assign_managers_only.sql). If one changes, change both.
 */
export function taskEditRights(viewer: TaskViewer, task: TaskOwnership | null): TaskRights {
  const canAssign =
    viewer.role === null || (viewer.role !== undefined && can(viewer, "assign_tasks"));
  if (canAssign) return { canAssign, canEdit: true, canTake: true, canGiveBack: true };

  const me = viewer.userId;
  if (!me) return { canAssign, canEdit: false, canTake: false, canGiveBack: false };
  if (!task) return { canAssign, canEdit: true, canTake: true, canGiveBack: true };

  const mine = task.created_by === me;
  return {
    canAssign,
    canEdit: mine,
    canTake: !task.assignee_user_id && !task.assignee_email,
    canGiveBack:
      task.assignee_user_id === me && (task.assigned_by === me || (!task.assigned_by && mine)),
  };
}

/** The longest job title the Team page and the API accept. */
export const JOB_TITLE_MAX = 80;

/**
 * May this person type their own job title? (Aj, 2027-01-01: a team member
 * should not pick their own position, the manager or owner does.)
 *
 * Owners, admins and managers may, and so may a solo account (null role), which
 * has nobody else to ask. Everybody else has it set for them on the Team page,
 * by whoever `canManageMember` lets manage them. Not knowing the role yet
 * (undefined) is treated as a team member.
 *
 * The database enforces the same rule in `protect_own_job_title`
 * (20270103210000_job_title_by_managers.sql). If one changes, change both.
 */
export function canSetOwnJobTitle(role: StoredTeamRole | string | null | undefined): boolean {
  return role === null || ["owner", "admin", "manager"].includes(role ?? "");
}

/** The people this person may pick for a task: everyone, or whoever holds it and themselves. */
export function pickableAssignees<T>(
  people: T[],
  idOf: (person: T) => string,
  rights: TaskRights,
  viewer: TaskViewer,
  currentId: string | null | undefined,
): T[] {
  if (rights.canAssign) return people;
  return people.filter((person) => {
    const id = idOf(person);
    return id === currentId || (rights.canTake && id === viewer.userId);
  });
}

/** One line of the position picker, built in or made up by the company. */
export type PositionOption = {
  role: TeamRole;
  positionId: string | null;
  label: string;
  description: string;
};

/**
 * What the signed-in person may give somebody, from `getMyTeam`.
 *
 * The server works it out, because only the owner can read the plan. A server
 * from before positions does not say, so then it comes from the role and plan.
 */
export function positionOptions(
  team:
    | {
        myRole?: string | null;
        myPermissions?: readonly string[] | null;
        plan?: string | null;
        positionOptions?: PositionOption[];
      }
    | null
    | undefined,
): PositionOption[] {
  if (!team?.myRole) return [];
  if (team.positionOptions) return team.positionOptions;
  return assignableRoles((team.plan as BillingTier) ?? "starter", { assignmentsEnforced: true })
    .filter((role) => canManageMember(myAccess(team), role))
    .map((role) => ({
      role,
      positionId: null,
      label: ROLE_LABEL[role],
      description: ROLE_DESCRIPTION[role],
    }));
}

/** Tells two options apart: the position when there is one, otherwise the role. */
export const positionKey = (o: {
  role: string | null | undefined;
  positionId?: string | null;
}): string => o.positionId ?? normaliseRole(o.role);

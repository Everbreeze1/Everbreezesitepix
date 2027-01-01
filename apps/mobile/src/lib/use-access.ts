import { useQuery } from "@tanstack/react-query";
import {
  canSetOwnJobTitle,
  canTrash,
  iCan,
  type Capability,
  type TaskViewer,
} from "@everlumen/shared/team-permissions";
import { getAdminAccess } from "@/api/admin";
import { getMyTeam } from "@/api/team";
import { canAuthorRecords, isManagerRole } from "@/api/record-edit-rules";
import { canOpenPortfolio, isAccountOwner, workspaceAccess } from "./access";
import { useAuth } from "./auth";

/**
 * Whether the signed-in person is platform staff, and with which role.
 *
 * Keyed by user id. The query cache is persisted to disk, so a key without the
 * id would hand the next account on this phone the previous one's answer: sign
 * out of the staff test account, sign in as a subscriber, and the Admin row
 * would still be there from cache.
 */
export function usePlatformAdmin(enabled = true) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["is-platform-admin", user?.id ?? null],
    queryFn: getAdminAccess,
    enabled: enabled && Boolean(user?.id),
    staleTime: 10 * 60 * 1000,
  });
  return {
    isAdmin: query.data?.isAdmin === true,
    role: query.data?.role ?? null,
    isLoading: query.isLoading,
  };
}

/** Whether the signed-in person owns the account (team role `owner`). */
export function useAccountOwner(enabled = true) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["my-team"],
    queryFn: getMyTeam,
    enabled: enabled && Boolean(user?.id),
    staleTime: 30_000,
  });
  const isOwner = isAccountOwner(query.data);
  return {
    isOwner,
    /** On a team, as anything but its owner: an invited member. */
    isMember: Boolean(query.data?.myRole) && !isOwner,
    /** False until the role is known: a team member's job title is set for them. */
    canSetOwnTitle: canSetOwnJobTitle(query.data ? query.data.myRole : undefined),
    /** The answer has arrived. False while loading and after a failed read. */
    isKnown: query.data !== undefined,
    isLoading: query.isLoading,
  };
}

/** Whether the signed-in person may open the Portfolio. Shares the `my-team` cache. */
export function usePortfolioAccess(enabled = true) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["my-team"],
    queryFn: getMyTeam,
    enabled: enabled && Boolean(user?.id),
    staleTime: 30_000,
  });
  return { canOpen: canOpenPortfolio(query.data), isLoading: query.isLoading };
}

/**
 * What the signed-in person may do to a task, checklist or workflow beyond
 * filling it in: author its structure (Pro or Team plan, owner/admin/manager),
 * and whether they count as a manager for reopening someone else's record.
 *
 * Shares the `my-team` cache with `useAccountOwner` and the team screen, so
 * asking costs nothing once any of them has loaded.
 */
export function useRecordAuthoring(enabled = true) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["my-team"],
    queryFn: getMyTeam,
    enabled: enabled && Boolean(user?.id),
    staleTime: 30_000,
  });
  return {
    canAuthor: canAuthorRecords(query.data),
    isManager: isManagerRole(query.data?.myRole),
    isLoading: query.isLoading,
  };
}

/**
 * What the signed-in person may change about the workspace. See
 * `workspaceAccess` for who gets what. Shares the `my-team` cache.
 */
export function useWorkspaceAccess(enabled = true) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["my-team"],
    queryFn: getMyTeam,
    enabled: enabled && Boolean(user?.id),
    staleTime: 30_000,
  });
  return {
    ...workspaceAccess(query.data),
    /** The answer has arrived. False while loading and after a failed read. */
    isKnown: query.data !== undefined,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

/**
 * Who is asking about a task, for `taskEditRights`. Shares the `my-team` cache.
 */
export function useTaskViewer(enabled = true): TaskViewer {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["my-team"],
    queryFn: getMyTeam,
    enabled: enabled && Boolean(user?.id),
    staleTime: 30_000,
  });
  return {
    userId: user?.id,
    role: query.data ? query.data.myRole : undefined,
    permissions: query.data?.myPermissions,
  };
}

/**
 * What the signed-in person's position lets them do, for deciding which buttons
 * to draw. Shares the `my-team` cache.
 *
 * With no answer (offline on a fresh install, or a failed read) the buttons are
 * drawn: the server and the database refuse what is not allowed, and a crew in
 * a basement must not lose a button they are entitled to.
 */
export function useMyPermissions() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["my-team"],
    queryFn: getMyTeam,
    enabled: Boolean(user?.id),
    staleTime: 30_000,
  });
  return {
    can: (capability: Capability) => !data || iCan(data, capability),
    /** Their own always; anybody else's when their position allows it. */
    canTrash: (ownerId: string | null | undefined) => !data || canTrash(data, ownerId, user?.id),
  };
}

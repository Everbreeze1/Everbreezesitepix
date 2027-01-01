import { useQuery } from "@tanstack/react-query";
import { canTrash, iCan, type Capability } from "@everlumen/shared/team-permissions";
import { useAuth } from "@/hooks/use-auth";
import { getMyTeam } from "@/lib/teams.functions";

/**
 * What the signed-in person's position lets them do, for deciding which buttons
 * to draw. Shares the `my-team` cache.
 *
 * The server and the database refuse whatever is drawn here, so a failed read
 * shows the buttons rather than taking them from somebody who may use them.
 */
export function useMyPermissions() {
  const { user, loading } = useAuth();
  const { data, isError } = useQuery({
    queryKey: ["my-team"],
    queryFn: async () => (await getMyTeam()) as any,
    enabled: !loading && !!user,
    staleTime: 30_000,
  });
  return {
    can: (capability: Capability) => (data ? iCan(data, capability) : isError),
    /** Their own always; anybody else's when their position allows it. */
    canTrash: (ownerId: string | null | undefined) =>
      data ? canTrash(data, ownerId, user?.id) : isError,
    /** The answer is in. False while loading and after a failed read. */
    known: !!data,
  };
}

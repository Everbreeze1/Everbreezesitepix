import { useQuery } from "@tanstack/react-query";
import { can, myAccess, readPortfolioAccess } from "@everlumen/shared/team-permissions";
import { useAuth } from "@/hooks/use-auth";
import { getMyTeam } from "@/lib/teams.functions";

/** What the signed-in person may do with the Portfolio. Shares the `my-team` cache. */
export function usePortfolioAccess() {
  const { user, loading } = useAuth();
  const { data, isPending } = useQuery({
    queryKey: ["my-team"],
    queryFn: async () => (await getMyTeam()) as any,
    enabled: !loading && !!user,
    staleTime: 30_000,
  });
  return {
    /** Null while it is not known, and after a failed read. */
    access: readPortfolioAccess(data),
    loading: loading || isPending,
    /** Connecting a listing also writes the review links, which are owner and admin only. */
    canConnectGoogle: !!data && (!data.myRole || can(myAccess(data), "manage_users")),
  };
}

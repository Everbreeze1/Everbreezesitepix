import { useCallback, useRef } from "react";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getCompanyFeedId } from "@/api/company-feed";
import { useAuth } from "@/lib/auth";

function feedQuery(userId: string | undefined) {
  return {
    queryKey: ["company-feed", userId],
    queryFn: getCompanyFeedId,
    staleTime: 60 * 60_000,
  };
}

/**
 * The company feed's project id, or null when there is none.
 *
 * The tab bar reads it as the app opens, and the saved query cache keeps it,
 * so the Camera tab works later with no signal.
 */
export function useCompanyFeedId(): string | null {
  const { user } = useAuth();
  const { data } = useQuery({ ...feedQuery(user?.id), enabled: Boolean(user?.id) });
  return data ?? null;
}

/**
 * The Camera tab: straight to the viewfinder, with no project to pick. Photos
 * go to the company feed (Aj, 2027-01-01: "you don't necessarily have to have
 * a project to start snapping pictures").
 *
 * With no feed to post to it asks for the job instead, rather than guessing
 * one: a photo filed on the wrong job is worse than one more tap.
 */
export function useFeedCamera(): () => void {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const opening = useRef(false);

  return useCallback(() => {
    // Two taps on a slow phone should open one camera, not two.
    if (opening.current) return;
    opening.current = true;
    void (async () => {
      try {
        const query = feedQuery(user?.id);
        const id =
          queryClient.getQueryData<string | null>(query.queryKey) ??
          (await queryClient
            .fetchQuery({ ...query, staleTime: 0, retry: false })
            .catch(() => null));
        if (id) router.push({ pathname: "/project/[id]/capture", params: { id } });
        else router.push("/capture-start");
      } finally {
        opening.current = false;
      }
    })();
  }, [queryClient, user?.id]);
}

import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Re-read the job list when a tab that shows it comes back into view.
 *
 * Tabs stay mounted, so without this a job photographed a minute ago kept its
 * old place until somebody pulled to refresh. Only a list past its stale time
 * is read again, so flicking between tabs costs nothing.
 */
export function useRefreshProjectsOnFocus() {
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      void queryClient.refetchQueries(
        { queryKey: ["projects"], exact: true, type: "active", stale: true },
        { cancelRefetch: false },
      );
    }, [queryClient]),
  );
}

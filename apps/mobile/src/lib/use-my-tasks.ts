import { useCallback, useMemo } from "react";
import { useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listMyOpenTasks, listPersonTasks } from "@/api/dashboard";
import { bucketOf, type TaskSide } from "@/api/dashboard-view";
import { useAuth } from "@/lib/auth";
import { MY_OPEN_TASKS, personTasksKey } from "@/lib/my-tasks-key";

/**
 * Open tasks assigned to the signed-in person, across every job.
 *
 * Read again when the app comes back to the front: a task is usually assigned
 * by somebody else while this phone is in a pocket.
 */
export function useMyOpenTasks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: personTasksKey(user?.id, "mine", false),
    queryFn: () => listMyOpenTasks(user!.id),
    enabled: Boolean(user?.id),
    refetchOnWindowFocus: true,
  });
}

/** One of the Tasks tab's lists: to this person or by them, open or completed. */
export function usePersonTasks(side: TaskSide, done: boolean, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: personTasksKey(user?.id, side, done),
    queryFn: () => listPersonTasks(user!.id, side, done),
    enabled: enabled && Boolean(user?.id),
    refetchOnWindowFocus: true,
  });
}

/** How many are open, and how many of those are late. */
export function useMyTaskCount(): { open: number; overdue: number } {
  const { data } = useMyOpenTasks();
  return useMemo(() => {
    const open = (data ?? []).filter((task) => task.status !== "done");
    return {
      open: open.length,
      overdue: open.filter((task) => bucketOf(task) === "overdue").length,
    };
  }, [data]);
}

/** Re-read the list, once it is stale, when the screen calling this comes into view. */
export function useRefreshMyTasksOnFocus() {
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      void queryClient.refetchQueries(
        { queryKey: [MY_OPEN_TASKS], type: "active", stale: true },
        { cancelRefetch: false },
      );
    }, [queryClient]),
  );
}

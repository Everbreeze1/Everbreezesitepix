import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { taskPhotoIds, taskPhotoStatus } from "@everlumen/shared";
import type { DashTask } from "@/api/dashboard-view";
import type { TaskPhotoState } from "@/api/task-photos";
import { normaliseStatus, statusPatch, type TaskStatus } from "@/api/task-status";
import type { TaskRow } from "@/api/tasks";
import { useAuth } from "@/lib/auth";
import { MY_OPEN_TASKS } from "@/lib/my-tasks-key";
import { useSetTaskPhotoStatus } from "@/lib/use-task-photo-status";
import { taskRowId, type TaskPatchPayload } from "@/offline/handlers";
import { enqueue } from "@/offline/outbox";
import { refreshQueue, requestSync } from "@/offline/sync";

/**
 * Move a whole task to open, in progress or done, with or without photos.
 *
 * Finishing a task finishes its photos, and reopening it reopens them, as on
 * the website: the database works a task's status out from its photos, so one
 * left behind would undo this the next time a photo is ticked. The task's own
 * write is queued last, and the queue keeps that order within a job.
 */
export function useSetTaskStatus() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const setPhotoStatus = useSetTaskPhotoStatus();

  return useCallback(
    async (task: TaskRow, next: TaskStatus) => {
      const current = normaliseStatus(task.status);
      if (current === next) return;

      if (next === "done" || current === "done") {
        const state = queryClient
          .getQueriesData<TaskPhotoState>({ queryKey: ["task-photos", task.id] })
          .find(([, cached]) => cached)?.[1];
        const photoStatus = next === "done" ? "done" : "open";
        for (const photoId of state?.unavailable ? [] : taskPhotoIds(task.photo_ids)) {
          // Unread photos are written too: repeating a status changes nothing.
          if (state && taskPhotoStatus(state.items, photoId) === photoStatus) continue;
          await setPhotoStatus({
            task,
            photoId,
            projectId: task.project_id,
            status: photoStatus,
          });
        }
      }

      const patch = statusPatch(next);
      const project = ["project-tasks", task.project_id];
      const mine = [MY_OPEN_TASKS, user?.id];
      queryClient.setQueryData<TaskRow[]>(project, (rows) =>
        rows?.map((row) => (row.id === task.id ? { ...row, ...patch } : row)),
      );
      queryClient.setQueriesData<DashTask[]>({ queryKey: mine }, (rows) =>
        rows?.map((row) => (row.id === task.id ? { ...row, ...patch } : row)),
      );

      const payload: TaskPatchPayload & { invalidate: unknown[][] } = {
        taskId: task.id,
        patch,
        // A refusal puts the real status back on all of them.
        invalidate: [project, mine, ["task-photos", task.id]],
      };
      await enqueue({
        id: taskRowId(task.id),
        kind: "task_patch",
        projectId: task.project_id,
        payload,
      });
      await refreshQueue();
      requestSync();
    },
    [queryClient, setPhotoStatus, user?.id],
  );
}

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { taskStatusFromPhotos, type TaskPhotoItem } from "@everlumen/shared";
import type { PhotoTasks } from "@/api/photo-viewer";
import type { TaskPhotoState } from "@/api/task-photos";
import { normaliseStatus, type TaskStatus } from "@/api/task-status";
import type { TaskRow } from "@/api/tasks";
import { taskPhotoRowId, type TaskPhotoPatchPayload } from "@/offline/handlers";
import { enqueue } from "@/offline/outbox";
import { refreshQueue, requestSync } from "@/offline/sync";

/**
 * Move one photo on a task to to do, in progress or done.
 *
 * Shared by the task screen and the photo viewer's Tasks tab, which show the
 * same fact and have to agree the moment either one changes it. Optimistic and
 * queued, like every other task write: somebody is standing in front of the
 * thing deciding it is done, often with no signal.
 */
export function useSetTaskPhotoStatus() {
  const queryClient = useQueryClient();
  return useCallback(
    async ({
      task,
      photoId,
      projectId,
      status,
    }: {
      task: TaskRow;
      photoId: string;
      projectId: string | null;
      status: TaskStatus;
    }) => {
      const next = (item: TaskPhotoItem | undefined): TaskPhotoItem => ({
        task_id: task.id,
        photo_id: photoId,
        note: item?.note ?? null,
        completed_by: null,
        completed_at: null,
        status,
      });

      // The task's own status follows its photos, by the rule the server uses.
      // Without every photo's state to hand it is left for the server to answer.
      const known = queryClient
        .getQueriesData<TaskPhotoState>({ queryKey: ["task-photos", task.id] })
        .find(([, state]) => state)?.[1];
      const taskStatus = known
        ? taskStatusFromPhotos(
            task.photo_ids,
            { ...known.items, [photoId]: next(known.items[photoId]) },
            normaliseStatus(task.status),
          )
        : null;
      queryClient.setQueriesData<TaskPhotoState>({ queryKey: ["task-photos", task.id] }, (state) =>
        state
          ? { ...state, items: { ...state.items, [photoId]: next(state.items[photoId]) } }
          : state,
      );
      const withStatus = (row: TaskRow): TaskRow =>
        row.id === task.id && taskStatus ? { ...row, status: taskStatus } : row;

      queryClient.setQueryData<PhotoTasks>(["photo-tasks", photoId], (prev) =>
        prev
          ? {
              ...prev,
              tasks: prev.tasks.map(withStatus),
              items: { ...prev.items, [task.id]: next(prev.items[task.id]) },
            }
          : prev,
      );
      queryClient.setQueryData<TaskRow[]>(["project-tasks", projectId], (rows) =>
        rows?.map(withStatus),
      );

      const payload: TaskPhotoPatchPayload & { invalidate: unknown[][] } = {
        taskId: task.id,
        photoId,
        status,
        // A refusal puts the real state back on all three.
        invalidate: [
          ["task-photos", task.id],
          ["photo-tasks", photoId],
          ["project-tasks", projectId],
        ],
      };
      await enqueue({
        id: taskPhotoRowId(task.id, photoId),
        kind: "task_photo_patch",
        projectId,
        payload,
      });
      await refreshQueue();
      requestSync();
    },
    [queryClient],
  );
}

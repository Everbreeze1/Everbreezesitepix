import { useCallback } from "react";
import { randomUUID } from "expo-crypto";
import { useQueryClient } from "@tanstack/react-query";
import { taskStatusFromPhotos } from "@everlumen/shared";
import type { PhotoPage } from "@/api/photos";
import { changedPhotoIds, type TaskPhotoChange } from "@/api/task-photo-change";
import type { TaskPhotoState } from "@/api/task-photos";
import { normaliseStatus } from "@/api/task-status";
import type { TaskRow } from "@/api/tasks";
import type { TaskPhotosPayload } from "@/offline/handlers";
import { enqueue } from "@/offline/outbox";
import { refreshQueue, requestSync } from "@/offline/sync";

/** One saved result per set of photos. "rows": older ones lack viewer columns. */
export function taskPhotosKey(taskId: string | undefined, photoIds: string[] | null | undefined) {
  return ["task-photos", taskId, "rows", (photoIds ?? []).join(",")];
}

/**
 * Put project photos on a task that already exists, or take them off.
 *
 * Optimistic and queued like every other task write. The pictures shown come
 * from the picker's own list, so they appear with no signal too.
 */
export function useChangeTaskPhotos() {
  const queryClient = useQueryClient();
  return useCallback(
    async (task: TaskRow, change: TaskPhotoChange) => {
      const photoIds = changedPhotoIds(task.photo_ids, change);
      const before = queryClient.getQueryData<TaskPhotoState>(
        taskPhotosKey(task.id, task.photo_ids),
      );
      const library = queryClient.getQueryData<PhotoPage>(["report-photos", task.project_id]);

      // With photos already there but not loaded, the screen fetches instead.
      if (before || !task.photo_ids?.length) {
        const kept = (before?.photos ?? []).filter(
          (photo) => !change.remove?.includes(photo.annotatedFrom ?? photo.id),
        );
        const added = (library?.photos ?? [])
          .filter((photo) => change.add?.includes(photo.id))
          .filter((photo) => !kept.some((row) => row.id === photo.id))
          .map((photo) => ({ ...photo, url: library?.urls[photo.id] ?? null, markedUp: false }));
        queryClient.setQueryData<TaskPhotoState>(taskPhotosKey(task.id, photoIds), {
          photos: [...kept, ...added],
          items: before?.items ?? {},
          unavailable: before?.unavailable ?? false,
        });
      }

      // The task's own status follows its photos, by the rule the server uses.
      const status =
        before || !task.photo_ids?.length
          ? taskStatusFromPhotos(photoIds, before?.items, normaliseStatus(task.status))
          : task.status;
      queryClient.setQueryData<TaskRow[]>(["project-tasks", task.project_id], (rows) =>
        rows?.map((row) => (row.id === task.id ? { ...row, photo_ids: photoIds, status } : row)),
      );

      const payload: TaskPhotosPayload & { invalidate: unknown[][] } = {
        taskId: task.id,
        change,
        invalidate: [
          ["task-photos", task.id],
          ["project-tasks", task.project_id],
        ],
      };
      await enqueue({
        // Its own row each time: a second change adds to the first, where a
        // shared id would replace it while it waits for signal.
        id: `task-photos:${task.id}:${randomUUID()}`,
        kind: "task_photos",
        projectId: task.project_id,
        payload,
      });
      await refreshQueue();
      requestSync();
    },
    [queryClient],
  );
}

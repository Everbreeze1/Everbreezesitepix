import { taskPhotoIds } from "@everlumen/shared";

/** Photos put on a task, and photos taken off it. */
export type TaskPhotoChange = { add?: string[]; remove?: string[] };

/**
 * The task's photo list after a change.
 *
 * A change, not a finished list, because two people can be on the same task:
 * applied to whatever the server holds at the time, neither loses the other's
 * photos, and applying it twice gives the same answer. New ones go last, so the
 * order the task was written in stays.
 */
export function changedPhotoIds(
  current: string[] | null | undefined,
  { add = [], remove = [] }: TaskPhotoChange,
): string[] {
  const gone = new Set(remove);
  return taskPhotoIds([...(current ?? []), ...add]).filter((id) => !gone.has(id));
}

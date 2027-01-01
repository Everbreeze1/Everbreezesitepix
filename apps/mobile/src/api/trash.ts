import { api } from "@/lib/api";
import type { TrashedProject } from "./trash-view";

/**
 * The workspace trash: whole projects, not photographs.
 *
 * `project/[id]/trash.tsx` already covers deleted photos within one job. This
 * is the other level, and the phone had none of it: a job deleted on the web
 * could not be found, let alone recovered, from a device.
 *
 * The server answers for the whole team or for this person's own jobs, by their
 * position, and refuses with a reason rather than matching zero rows.
 *
 * Deleting is not here: the project screen trashes a job through
 * `applyProjectPatch`, and the database refuses a position that may not.
 */

export type { TrashedProject } from "./trash-view";

export async function listTrashedProjects(): Promise<TrashedProject[]> {
  const result = await api.rpc<{ projects?: TrashedProject[] }>("listTrashedProjects");
  return result.projects ?? [];
}

export type TrashCounts = { projects: number; photos: number };

export async function getTrashCounts(): Promise<TrashCounts> {
  const result = await api.rpc<Partial<TrashCounts>>("getTrashCounts");
  return { projects: result.projects ?? 0, photos: result.photos ?? 0 };
}

export async function restoreProject(projectId: string): Promise<void> {
  await api.rpc("restoreProject", { projectId });
}

/** Permanent. Removes the rows and their storage objects. */
export async function purgeProject(projectId: string): Promise<void> {
  await api.rpc("purgeProject", { projectId });
}

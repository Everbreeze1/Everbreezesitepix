import type { DocumentTreeFolder } from "./project-pages.functions";

/**
 * Reading a project's folders as a tree.
 *
 * The server sends a flat list with a `parentId` on each. Every walk here keeps
 * a visited set: the database refuses loops, but a loop that got in anyway must
 * not hang the page.
 */

/** Where a folder sits. A parent that is not in the list counts as the top level. */
function parentOf(folder: DocumentTreeFolder, byId: Map<string, DocumentTreeFolder>) {
  return folder.parentId ? (byId.get(folder.parentId) ?? null) : null;
}

const indexById = (folders: DocumentTreeFolder[]) => new Map(folders.map((f) => [f.id, f]));

/** The folders directly inside one folder, or at the top level for null. */
export function childFolders(
  folders: DocumentTreeFolder[],
  parentId: string | null,
): DocumentTreeFolder[] {
  const byId = indexById(folders);
  return folders.filter((f) => (parentOf(f, byId)?.id ?? null) === parentId);
}

/** From the top level down to this folder, itself included. Empty at the top level. */
export function folderTrail(
  folders: DocumentTreeFolder[],
  folderId: string | null,
): DocumentTreeFolder[] {
  const byId = indexById(folders);
  const trail: DocumentTreeFolder[] = [];
  const seen = new Set<string>();
  let current = folderId ? (byId.get(folderId) ?? null) : null;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    trail.unshift(current);
    current = parentOf(current, byId);
  }
  return trail;
}

/** "Contracts / Signed", so two folders called "Signed" can be told apart. */
export function folderPath(folders: DocumentTreeFolder[], folderId: string | null): string {
  return folderTrail(folders, folderId)
    .map((f) => f.name)
    .join(" / ");
}

export interface FolderTarget {
  id: string | null;
  label: string;
}

/**
 * Where something can be moved to, leaving out where it already is.
 *
 * Pass `movingFolderId` when the thing being moved is itself a folder: it can
 * go neither into itself nor into anything beneath it.
 */
export function folderTargets(
  folders: DocumentTreeFolder[],
  currentFolderId: string | null,
  movingFolderId?: string,
): FolderTarget[] {
  const targets = folders
    .filter((f) => f.id !== currentFolderId)
    .filter(
      (f) => !movingFolderId || !folderTrail(folders, f.id).some((up) => up.id === movingFolderId),
    )
    .map((f) => ({ id: f.id as string | null, label: folderPath(folders, f.id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return currentFolderId === null ? targets : [{ id: null, label: "Top level" }, ...targets];
}

/** The line under a folder's name. */
export function folderSummary(folderCount: number, documentCount: number): string {
  const parts: string[] = [];
  if (folderCount) parts.push(`${folderCount} folder${folderCount === 1 ? "" : "s"}`);
  if (documentCount) parts.push(`${documentCount} document${documentCount === 1 ? "" : "s"}`);
  return parts.join(", ") || "Empty";
}

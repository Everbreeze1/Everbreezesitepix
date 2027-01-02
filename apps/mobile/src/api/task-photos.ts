import {
  TASK_PHOTO_ITEMS_TABLE,
  TASK_PHOTO_ITEM_COLUMNS,
  indexTaskPhotoItems,
  isMissingTaskPhotoItems,
  taskPhotoIds,
  taskPhotoItemPatch,
  type TaskPhotoItem,
  type TaskPhotoStatus,
} from "@everlumen/shared";
import { signPhotoUrls, type PhotoListItem } from "./photos";
import { PHOTO_IN_PROGRESS_UNAVAILABLE } from "./task-status";
import { supabase } from "@/lib/supabase";

/**
 * The photos a task covers, each with its own state.
 *
 * This answers the complaint that a multi-photo task had "all lumped into one
 * button for showing completion, no details what was done and what needs to get
 * done". The judging rules live in `@everlumen/shared` so this screen and the
 * web one cannot disagree about whether a task is finished.
 */

/** A whole photo row, so the photo viewer can open straight from the task. */
export type TaskPhoto = PhotoListItem & {
  url: string | null;
  /**
   * A marked-up copy of one of the task's photos. Shown beside its original and
   * not counted: it is the same work, drawn on, so it has no status of its own.
   */
  markedUp: boolean;
  /** The photo a marked-up copy was drawn on. */
  annotatedFrom?: string;
};

const PHOTO_COLUMNS =
  "id, caption, storage_path, thumb_path, image_url, created_at, taken_at, phase, tags";

export type TaskPhotoState = {
  photos: TaskPhoto[];
  /*
   * A plain object, not a Map, because this value is persisted.
   *
   * The app caches query results to AsyncStorage as JSON, and
   * `JSON.stringify(new Map())` is `{}` - a Map is emptied by the round trip.
   * This was declared as a Map, which was true of a fresh fetch and false of
   * everything that came back after a restart, and calling `.get` on what came
   * back threw `undefined is not a function` and put a red error box where the
   * task detail screen should have been.
   *
   * The shared readers cope with either shape now, so nothing breaks either
   * way. This declaration is the half that stops it happening again: what is
   * written here is what comes back.
   */
  items: Record<string, TaskPhotoItem>;
  /** True when this workspace predates the table, so the UI can stay quiet. */
  unavailable: boolean;
};

const EMPTY: TaskPhotoState = { photos: [], items: {}, unavailable: false };

export async function getTaskPhotoState(
  taskId: string,
  photoIdList: string[] | null | undefined,
): Promise<TaskPhotoState> {
  /*
   * `photo_ids` is a plain `uuid[]` with nothing enforcing uniqueness. A
   * duplicate inflates the denominator here but not in SQL, so the task reads
   * done and comes back in progress. `taskPhotoIds` is the shared dedupe.
   */
  const ids = taskPhotoIds(photoIdList);
  if (ids.length === 0) return EMPTY;

  const { data: photoRows, error } = await supabase
    .from("photos")
    .select(PHOTO_COLUMNS)
    // Trashed photos drop out rather than showing as broken tiles, and
    // `deleted_at` has no RLS predicate behind it.
    .is("deleted_at", null)
    .in("id", ids);

  if (error) throw new Error(error.message);

  const rows = (photoRows as PhotoListItem[]) ?? [];

  /*
   * Drawings made on these photos. Best effort: a database that does not have
   * the column yet still shows the task's own photos.
   */
  const { data: copyRows } = await supabase
    .from("photos")
    .select(`${PHOTO_COLUMNS}, annotated_from`)
    .is("deleted_at", null)
    .in("annotated_from", ids)
    .order("created_at", { ascending: true });
  const copies = ((copyRows as unknown as (PhotoListItem & { annotated_from: string })[]) ?? [])
    // A copy somebody put on the task itself is already one of its photos.
    .filter((copy) => !ids.includes(copy.id));

  const urls = await signPhotoUrls([...rows, ...copies]);

  // Ordered by the task's own list, not by the database, so the crew sees them
  // in the order the task was written.
  const byId = new Map(rows.map((row) => [row.id, row]));
  const photos: TaskPhoto[] = ids
    .map((id) => byId.get(id))
    .filter((row): row is PhotoListItem => Boolean(row))
    .flatMap((row) => [
      { ...row, url: urls[row.id] ?? null, markedUp: false },
      ...copies
        .filter((copy) => copy.annotated_from === row.id)
        .map((copy) => ({
          ...copy,
          url: urls[copy.id] ?? null,
          markedUp: true,
          annotatedFrom: row.id,
        })),
    ]);

  const { data: itemRows, error: itemError } = await supabase
    .from(TASK_PHOTO_ITEMS_TABLE as never)
    .select(TASK_PHOTO_ITEM_COLUMNS)
    .eq("task_id", taskId);

  if (itemError) {
    /*
     * A workspace whose migration has not been applied answers "does not
     * exist". That is not a failure worth showing a crew: the task still works,
     * it just has no per-photo state, so the panel hides itself.
     */
    if (isMissingTaskPhotoItems(itemError)) return { photos, items: {}, unavailable: true };
    throw new Error(itemError.message);
  }

  const index = indexTaskPhotoItems((itemRows as TaskPhotoItem[]) ?? []);
  /*
   * Flattened out of the Map the indexer builds. The indexer is shared with the
   * web, which keeps its Map; only what this app stores has to be JSON-safe.
   */
  return {
    photos,
    items: Object.fromEntries(index.get(taskId) ?? new Map()),
    unavailable: false,
  };
}

/**
 * Move one photo on its task: to do, in progress or done.
 *
 * `completed_at` and `completed_by` are stamped by the trigger, never sent from
 * here: who closed something and when is a fact of the write, and a client that
 * supplies its own is a client that can be wrong about it.
 */
export async function setTaskPhotoStatus(
  taskId: string,
  photoId: string,
  status: TaskPhotoStatus,
  note?: string | null,
): Promise<void> {
  const { note: savedNote, ...state } = taskPhotoItemPatch(taskId, photoId, status, note);
  // Sent only when given one: a status change must not wipe the note of what
  // was done to this photo.
  const patch = note === undefined ? state : { ...state, note: savedNote };
  const { error } = await supabase
    .from(TASK_PHOTO_ITEMS_TABLE as never)
    .upsert(patch as never, { onConflict: "task_id,photo_id" });
  if (error?.code === "23514" && status === "in_progress") {
    throw new Error(PHOTO_IN_PROGRESS_UNAVAILABLE);
  }
  if (error) throw new Error(error.message);
}

/**
 * Whether the database accepts "in progress" for one photo.
 *
 * That and `photos.annotated_from` arrive in the same migration, applied by
 * hand, so the column answers for both. Only a missing column means no: a
 * dropped connection throws, and the choice stays on offer.
 */
export async function photoInProgressReady(): Promise<boolean> {
  const { error } = await supabase.from("photos").select("annotated_from").limit(1);
  if (!error) return true;
  if (error.code === "42703" || error.code === "PGRST204") return false;
  throw new Error(error.message);
}

import { randomUUID } from "expo-crypto";
import {
  backoffFor,
  CONNECTION_RETRY_MS,
  isConnectionError,
  isExhausted,
  MAX_ATTEMPTS,
} from "./backoff";
import { getDb } from "./db";
import { discardCapture, sweepOrphans } from "./media";

/**
 * The durable queue of work that has to survive a dead connection.
 *
 * Every mutation a user can make away from signal is written here first and
 * sent afterwards, so the UI never waits on the network and nothing is lost
 * when the app is killed mid-send.
 */

export { MAX_ATTEMPTS };

export type OutboxKind =
  | "photo_upload"
  | "video_upload"
  | "walkthrough_photo"
  | "walkthrough_video"
  | "checklist_item_patch"
  | "task_create"
  | "task_patch"
  | "task_edit"
  | "photo_patch"
  | "captured_photo_patch"
  | "project_patch"
  | "workflow_item_patch"
  | "workflow_phase_patch"
  | "site_log_patch"
  | "task_photo_patch"
  | "task_photos";

export type OutboxState = "pending" | "sending" | "failed" | "done";

export type OutboxRow = {
  id: string;
  kind: OutboxKind;
  project_id: string | null;
  payload: string;
  local_uri: string | null;
  state: OutboxState;
  attempts: number;
  next_attempt: number;
  last_error: string | null;
  created_at: number;
};

export type OutboxCounts = {
  pending: number;
  sending: number;
  failed: number;
  /** Everything not yet delivered, which is what a banner should show. */
  outstanding: number;
  /** What the waiting and sending rows are, for the banner's words. */
  photos: number;
  videos: number;
  /** Walkthroughs whose video is up and whose summary is being written. */
  summaries: number;
};

export type EnqueueInput = {
  kind: OutboxKind;
  payload: unknown;
  projectId?: string | null;
  /** Path to a durable copy of the media this row sends, if any. */
  localUri?: string | null;
  /**
   * Row id, when the caller needs to know it before enqueuing, which the photo
   * path does: the file is copied to a name derived from the id.
   */
  id?: string;
  /**
   * Keep the row out of the drain until this time (ms since epoch), unless
   * `finishHeld` lets it go first. The camera uses it to burn the before/after
   * pill in after Save has already returned. It is only ever a ceiling: when
   * the time passes the row sends as it is, so a pill that never finishes
   * costs the pill and never the photo.
   */
  holdUntil?: number;
};

/** A new id, usable as a row id and as the deterministic key derived from it. */
export function newOutboxId(): string {
  return randomUUID();
}

export async function enqueue(input: EnqueueInput): Promise<string> {
  const db = await getDb();
  const id = input.id ?? newOutboxId();

  await db.runAsync(
    `INSERT OR REPLACE INTO outbox
       (id, kind, project_id, payload, local_uri, state, attempts, next_attempt, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, NULL, ?)`,
    [
      id,
      input.kind,
      input.projectId ?? null,
      JSON.stringify(input.payload),
      input.localUri ?? null,
      input.holdUntil ?? 0,
      Date.now(),
    ],
  );

  return id;
}

/**
 * How long `finishHeld` keeps a row back while its file is being swapped.
 * Seconds of work at most; a minute is generous cover.
 */
const SWAP_HOLD_MS = 60_000;

/**
 * Release a row queued with `holdUntil`, optionally swapping its file first.
 *
 * `replace` runs only while the row is still pending and has never been tried,
 * with its hold renewed for the duration, so the drain can never be reading
 * the file while it is being overwritten. If the hold already ran out and the
 * row went (or is going) up as it was, the swap is skipped: the original is
 * what landed, and overwriting it now would change nothing but the local copy.
 *
 * @returns whether the swap ran.
 */
export async function finishHeld(id: string, replace?: () => void): Promise<boolean> {
  const db = await getDb();
  let swapped = false;
  if (replace) {
    const held = await db.runAsync(
      `UPDATE outbox SET next_attempt = ? WHERE id = ? AND state = 'pending' AND attempts = 0`,
      [Date.now() + SWAP_HOLD_MS, id],
    );
    if (held.changes > 0) {
      try {
        replace();
        swapped = true;
      } catch {
        // The unswapped file is still there and still sends.
      }
    }
  }
  await db.runAsync(
    `UPDATE outbox SET next_attempt = 0 WHERE id = ? AND state = 'pending' AND attempts = 0`,
    [id],
  );
  return swapped;
}

/**
 * Keep an unsent row out of the drain until `until` (ms since epoch).
 *
 * The camera uses it when a photo it has already queued is edited (a new
 * Before/After pill, an annotation, a crop): the file is about to be swapped,
 * and `finishHeld` lets it go again once that is done. Only a row that has
 * never been tried can be held: one that is sending, or has been tried, may
 * already be on the server, and holding it would change nothing there.
 *
 * @returns whether the row is now held.
 */
export async function holdQueued(id: string, until: number): Promise<boolean> {
  const db = await getDb();
  const held = await db.runAsync(
    `UPDATE outbox SET next_attempt = ? WHERE id = ? AND state = 'pending' AND attempts = 0`,
    [until, id],
  );
  return held.changes > 0;
}

/**
 * Merge `patch` into an unsent row's payload.
 *
 * How the camera retags a photo it has already queued: while the row has
 * never been tried, the new phase, caption and tags simply ride along with
 * the upload. Once it is sending, or has been tried (and so may already have
 * written its photo row), this returns false and the caller queues a
 * `captured_photo_patch` instead, which lands after the upload.
 *
 * The write is conditional on the same state as the read, so a drain claiming
 * the row in between makes it return false rather than edit a row in flight.
 */
export async function updateQueuedPayload(
  id: string,
  patch: Record<string, unknown>,
): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ payload: string }>(
    `SELECT payload FROM outbox WHERE id = ? AND state = 'pending' AND attempts = 0`,
    [id],
  );
  if (!row) return false;
  let current: Record<string, unknown> = {};
  try {
    current = JSON.parse(row.payload) as Record<string, unknown>;
  } catch {
    return false;
  }
  const result = await db.runAsync(
    `UPDATE outbox SET payload = ? WHERE id = ? AND state = 'pending' AND attempts = 0`,
    [JSON.stringify({ ...current, ...patch }), id],
  );
  return result.changes > 0;
}

/**
 * Drop a row that has never been tried, and its file.
 *
 * The camera's "take that one back". Unlike `discard`, it refuses a row that
 * is sending or has been tried, because that photo may already be on the
 * server and deleting the local row would only hide it from the queue.
 *
 * @returns whether the row was dropped.
 */
export async function discardUnsent(id: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<OutboxRow>(
    `SELECT * FROM outbox WHERE id = ? AND state = 'pending' AND attempts = 0`,
    [id],
  );
  if (!row) return false;
  const result = await db.runAsync(
    `DELETE FROM outbox WHERE id = ? AND state = 'pending' AND attempts = 0`,
    [id],
  );
  if (result.changes === 0) return false;
  discardCapture(row.local_uri);
  return true;
}

/**
 * Kinds that carry a whole video: tens of megabytes, minutes on a site uplink.
 *
 * They go after everything small that is due. A walkthrough's snaps are queued
 * a moment after its video, and sent oldest first they waited behind the
 * entire upload, the finish and the transcription; a video that kept failing
 * kept them on the phone for hours (Jon, 2026-10-01: the snaps "are waiting to
 * be saved on the phone itself").
 */
export const LARGE_KINDS: readonly OutboxKind[] = ["walkthrough_video", "video_upload"];

/**
 * The two lines the queue sends in, side by side.
 *
 * With one line, a walkthrough held it through its transcription and report,
 * over a minute of waiting on the server, and the next walk's photos sat
 * behind that until the person had already put the phone away (Aj,
 * 2026-12-28). Videos and their summaries now never hold up a photo.
 */
export type OutboxLane = "small" | "large";

function laneFilter(lane: OutboxLane | undefined): { sql: string; args: OutboxKind[] } {
  if (!lane) return { sql: "", args: [] };
  const marks = LARGE_KINDS.map(() => "?").join(", ");
  return {
    sql: `AND kind ${lane === "large" ? "IN" : "NOT IN"} (${marks})`,
    args: [...LARGE_KINDS],
  };
}

/**
 * Claim the next row that is due, one per project.
 *
 * Ordering is per project rather than global on purpose. A single stuck upload
 * at the head of one job must not hold back work on another: the person is
 * standing on a different site by then, and a queue that stops entirely because
 * of one bad row reads as "the app is broken".
 *
 * Within what is due, small rows go before videos (`LARGE_KINDS`), then oldest
 * first.
 *
 * The claim flips the row to `sending` in the same statement that selects it,
 * so a second drain pass starting while the first is awaiting the network
 * cannot pick up the same row and send it twice.
 */
export async function claimNext(
  excludeProjectIds: readonly string[] = [],
  lane?: OutboxLane,
): Promise<OutboxRow | null> {
  const db = await getDb();
  const now = Date.now();

  // `project_id IS NULL` rows share one lane, keyed by the empty string.
  const excluded = excludeProjectIds.map((id) => id || "");
  const placeholders = excluded.map(() => "?").join(", ");
  const exclusion = excluded.length ? `AND COALESCE(project_id, '') NOT IN (${placeholders})` : "";

  const filter = laneFilter(lane);

  const candidate = await db.getFirstAsync<OutboxRow>(
    `SELECT * FROM outbox
      WHERE state = 'pending'
        AND next_attempt <= ?
        ${exclusion}
        ${filter.sql}
      ORDER BY (kind IN (${LARGE_KINDS.map(() => "?").join(", ")})) ASC, created_at ASC
      LIMIT 1`,
    [now, ...excluded, ...filter.args, ...LARGE_KINDS],
  );

  if (!candidate) return null;

  const claim = await db.runAsync(
    `UPDATE outbox SET state = 'sending' WHERE id = ? AND state = 'pending'`,
    [candidate.id],
  );

  // Lost the race to another pass. The caller loops, so returning null here
  // would end the drain early; report it as a miss and let the caller retry.
  if (claim.changes === 0) return claimNext(excludeProjectIds, lane);

  return { ...candidate, state: "sending" };
}

/**
 * Mark a row delivered and release the file it was holding.
 *
 * The delete is conditional on the row still being `sending`, which matters for
 * the kinds that reuse a deterministic id. A checklist item edited again while
 * its previous edit is in flight replaces the row and puts it back to
 * `pending`; an unconditional delete here would then throw away that newer
 * answer the moment the older one landed, and the tick would silently revert.
 */
export async function markDone(row: OutboxRow): Promise<void> {
  const db = await getDb();
  const result = await db.runAsync(`DELETE FROM outbox WHERE id = ? AND state = 'sending'`, [
    row.id,
  ]);
  // Only release the file if this row really is gone. A superseded row still
  // needs whatever it is holding.
  if (result.changes > 0) discardCapture(row.local_uri);
}

/**
 * Record a failure and schedule the retry.
 *
 * `permanent` is for errors that will never succeed on a retry, such as a
 * project the user no longer has access to. Those go straight to `failed` so
 * the user is told, instead of retrying hourly forever against a wall.
 *
 * A failure of the connection never gives up and never climbs the backoff: it
 * says nothing about the row. It still leaves `attempts` at one or more, since
 * a row that has been tried may already be on the server.
 */
export async function markFailed(row: OutboxRow, error: string, permanent = false): Promise<void> {
  const db = await getDb();
  const connection = !permanent && isConnectionError(error);
  const attempts = connection ? Math.max(1, row.attempts) : row.attempts + 1;
  const exhausted = permanent || (!connection && isExhausted(attempts));

  await db.runAsync(
    `UPDATE outbox
        SET state = ?, attempts = ?, next_attempt = ?, last_error = ?
      WHERE id = ?`,
    [
      exhausted ? "failed" : "pending",
      attempts,
      exhausted ? 0 : Date.now() + (connection ? CONNECTION_RETRY_MS : backoffFor(row.attempts)),
      error.slice(0, 500),
      row.id,
    ],
  );
}

/**
 * Thrown by a handler whose row is not failing but is not ready yet either.
 *
 * A walkthrough's report has to wait for the walk's photos to land, and
 * counting that wait as a failed attempt would spend the row's retries on
 * nothing and park its whole project for the pass, which is exactly what keeps
 * those photos from landing. The drain puts the row back with `deferRow`
 * instead and tries it again after `delayMs`.
 */
export class DeferredError extends Error {
  readonly delayMs: number;

  constructor(message: string, delayMs: number) {
    super(message);
    this.name = "DeferredError";
    this.delayMs = delayMs;
  }
}

/** Put a deferred row back in line after `delayMs`, without counting an attempt. */
export async function deferRow(row: OutboxRow, delayMs: number, reason: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE outbox SET state = 'pending', next_attempt = ?, last_error = ? WHERE id = ?`,
    [Date.now() + delayMs, reason.slice(0, 500), row.id],
  );
}

/**
 * Write a row's payload back while its handler is running.
 *
 * How a handler with several steps keeps its place: each step that lands is
 * recorded on the row itself, so a retry after a dropped connection, or after
 * the app was killed, picks up at the next step instead of repeating the ones
 * that already happened.
 */
export async function saveRowPayload(id: string, payload: unknown): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE outbox SET payload = ? WHERE id = ?`, [JSON.stringify(payload), id]);
  progressListener?.();
}

let progressListener: (() => void) | null = null;

/** Told each time a row being sent gets past a step, so the banner can say so. */
export function onRowProgress(listener: () => void): void {
  progressListener = listener;
}

/**
 * Return anything left mid-flight to `pending`.
 *
 * Called on startup. A row in `sending` when the process died is not actually
 * being sent by anyone, and without this it would sit in that state forever,
 * invisible to the drain and permanently stuck in the banner's count.
 */
export async function recoverInterrupted(): Promise<number> {
  const db = await getDb();
  const result = await db.runAsync(`UPDATE outbox SET state = 'pending' WHERE state = 'sending'`);
  return result.changes;
}

export async function counts(): Promise<OutboxCounts> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    state: OutboxState;
    kind: OutboxKind;
    uploaded: number;
    n: number;
  }>(
    `SELECT state, kind,
            (kind = 'walkthrough_video' AND payload LIKE '%"uploaded":true%') AS uploaded,
            COUNT(*) AS n
       FROM outbox GROUP BY 1, 2, 3`,
  );

  const total = (match: (row: (typeof rows)[number]) => boolean) =>
    rows.filter(match).reduce((sum, row) => sum + row.n, 0);
  const by = (state: OutboxState) => total((row) => row.state === state);
  const live = (row: (typeof rows)[number]) => row.state === "pending" || row.state === "sending";
  const pending = by("pending");
  const sending = by("sending");
  const failed = by("failed");

  return {
    pending,
    sending,
    failed,
    outstanding: pending + sending + failed,
    photos: total(
      (row) => live(row) && (row.kind === "photo_upload" || row.kind === "walkthrough_photo"),
    ),
    videos: total((row) => live(row) && LARGE_KINDS.includes(row.kind) && !row.uploaded),
    summaries: total((row) => live(row) && Boolean(row.uploaded)),
  };
}

export async function listRows(limit = 100): Promise<OutboxRow[]> {
  const db = await getDb();
  return db.getAllAsync<OutboxRow>(`SELECT * FROM outbox ORDER BY created_at ASC LIMIT ?`, [limit]);
}

/** Put failed rows back in line, at the front of their backoff. */
export async function retryFailed(id?: string): Promise<void> {
  const db = await getDb();
  if (id) {
    await db.runAsync(
      `UPDATE outbox SET state = 'pending', attempts = 0, next_attempt = 0, last_error = NULL
        WHERE id = ? AND state = 'failed'`,
      [id],
    );
    return;
  }
  await db.runAsync(
    `UPDATE outbox SET state = 'pending', attempts = 0, next_attempt = 0, last_error = NULL
      WHERE state = 'failed'`,
  );
}

/**
 * Send these rows on the next pass rather than when their backoff ends.
 *
 * The walkthrough screen's "Retry now": a row waiting out its backoff is made
 * due, and one that gave up is put back with its tries reset, as `retryFailed`
 * does. Rows being sent are left alone.
 *
 * @returns how many rows were put back in line.
 */
export async function retryNow(ids: readonly string[]): Promise<number> {
  if (!ids.length) return 0;
  const db = await getDb();
  const placeholders = ids.map(() => "?").join(", ");
  const result = await db.runAsync(
    `UPDATE outbox
        SET next_attempt = 0,
            attempts = CASE WHEN state = 'failed' THEN 0 ELSE attempts END,
            last_error = CASE WHEN state = 'failed' THEN NULL ELSE last_error END,
            state = 'pending'
      WHERE id IN (${placeholders}) AND state IN ('pending', 'failed')`,
    [...ids],
  );
  return result.changes;
}

/**
 * Make every row that is waiting only because the connection failed due now.
 *
 * For the moments the signal may be back. Rows the server refused keep their
 * backoff, and rows being held (never tried) keep their hold.
 */
export async function retryDropped(): Promise<number> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string; last_error: string | null }>(
    `SELECT id, last_error FROM outbox WHERE state = 'pending' AND attempts > 0`,
  );
  return retryNow(rows.filter((r) => isConnectionError(r.last_error ?? "")).map((r) => r.id));
}

/**
 * When the next waiting row is due (ms since epoch), or null when nothing is
 * waiting. Rows that gave up are not counted: they wait for the person.
 */
export async function nextDueAt(lane?: OutboxLane): Promise<number | null> {
  const db = await getDb();
  const filter = laneFilter(lane);
  const row = await db.getFirstAsync<{ due: number | null }>(
    `SELECT MIN(next_attempt) AS due FROM outbox WHERE state = 'pending' ${filter.sql}`,
    filter.args,
  );
  return row?.due ?? null;
}

/** Drop a row the user has given up on, and the file it was holding. */
export async function discard(id: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<OutboxRow>(`SELECT * FROM outbox WHERE id = ?`, [id]);
  await db.runAsync(`DELETE FROM outbox WHERE id = ?`, [id]);
  if (row) discardCapture(row.local_uri);
}

/** Delete outbox files that no row references any more. */
export async function sweepOrphanedMedia(): Promise<number> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ local_uri: string | null }>(
    `SELECT local_uri FROM outbox WHERE local_uri IS NOT NULL`,
  );
  return sweepOrphans(rows.map((r) => r.local_uri).filter((uri): uri is string => Boolean(uri)));
}

import NetInfo from "@react-native-community/netinfo";
import { AppState, type AppStateStatus } from "react-native";
import { queryClient } from "@/lib/query";
import { handlerFor, isPermanent } from "./handlers";
import { flushCaptureSessions } from "./capture-session";
import { CONNECTION_RETRY_MS, isConnectionError } from "./backoff";
import { keepSending } from "@/lib/background-time";
import {
  claimNext,
  counts,
  DeferredError,
  deferRow,
  markDone,
  markFailed,
  nextDueAt,
  onRowProgress,
  recoverInterrupted,
  retryDropped,
  sweepOrphanedMedia,
  type OutboxCounts,
  type OutboxLane,
  type OutboxRow,
} from "./outbox";

/**
 * Drives the outbox: decides when to try, and works through what is due.
 *
 * Everything here assumes the network is the unreliable part. Nothing throws
 * out of the drain, no failure stops the loop, and no state lives only in
 * memory, because the process can be killed between any two lines.
 */

/** The counts, and whether there is any connection to send them over. */
export type QueueState = OutboxCounts & { online: boolean };

type Listener = (counts: QueueState) => void;

const listeners = new Set<Listener>();
let latest: QueueState = {
  pending: 0,
  sending: 0,
  failed: 0,
  outstanding: 0,
  photos: 0,
  videos: 0,
  summaries: 0,
  online: true,
};
/**
 * Each lane runs on its own. `rerun` is set when a trigger fires mid-drain, so
 * the loop runs again rather than racing.
 */
const lanes: Record<OutboxLane, { draining: boolean; rerun: boolean }> = {
  small: { draining: false, rerun: false },
  large: { draining: false, rerun: false },
};
let online = true;
let started = false;
/** Wi-Fi, cellular and so on: a change of it is worth a retry. */
let connectionType: string | null = null;
/** The one wake-up for a row that is waiting; a later one never stacks a second. */
let deferredWake: ReturnType<typeof setTimeout> | null = null;
/** When `deferredWake` fires (ms since epoch). */
let deferredWakeAt = 0;

/**
 * Give back the background time once both lanes have stayed idle a moment. Not
 * at once: a walk's video starts about a second after its last photo lands, and
 * giving the time back in between would stop the app before it did.
 */
const IDLE_RELEASE_MS = 3_000;

function releaseWhenIdle() {
  setTimeout(() => {
    if (!lanes.small.draining && !lanes.large.draining) keepSending(false);
  }, IDLE_RELEASE_MS);
}

/** The soonest a wake-up for a row in backoff runs again, so a pass never spins. */
const MIN_WAKE_MS = 1_000;

/*
 * The queue has no timer of its own (see `startSync`), so a row that asked to
 * wait would otherwise sit until the next reconnect or app foreground. This
 * is the one exception: a wake-up for work that is known to be due, not a poll.
 * An earlier wake-up replaces a later one; a later one is left for the first.
 */
function wakeAfter(delayMs: number) {
  const at = Date.now() + Math.max(0, delayMs);
  if (deferredWake) {
    if (deferredWakeAt <= at) return;
    clearTimeout(deferredWake);
  }
  deferredWakeAt = at;
  deferredWake = setTimeout(
    () => {
      deferredWake = null;
      requestSync();
    },
    Math.max(0, delayMs),
  );
}

/*
 * Wake again when the next row's backoff ends.
 *
 * A failed send used to wait for the next reconnect or app foreground, however
 * short its backoff: a walkthrough's snaps that failed once on a weak signal
 * sat on the phone, with the app open and the signal back, until the person
 * left the app and came back to it. Only while online: offline, a wake-up
 * would find nothing it can send, and regaining the network wakes it anyway.
 */
async function wakeForBackoff(lane: OutboxLane): Promise<void> {
  if (!online) return;
  const due = await nextDueAt(lane).catch(() => null);
  if (due === null) return;
  wakeAfter(Math.max(MIN_WAKE_MS, due - Date.now()));
}

export function subscribeToQueue(listener: Listener): () => void {
  listeners.add(listener);
  listener(latest);
  return () => listeners.delete(listener);
}

/**
 * Drop the cached answer a refused write was optimistically showing.
 *
 * Every queued mutation updates the cache before it is sent, which is what
 * makes the app usable with no signal. When the server then refuses the write
 * for good, that optimistic value is a lie the user has no way to spot: the tick
 * stays ticked, the task stays done, and the only hint is a number in a banner.
 *
 * Rows carry the query keys their optimistic update touched, so a permanent
 * failure can put the real state back on screen.
 */
function invalidateFor(payload: string) {
  try {
    const parsed = JSON.parse(payload) as { invalidate?: unknown[][] };
    if (!Array.isArray(parsed.invalidate)) return;
    for (const queryKey of parsed.invalidate) {
      if (Array.isArray(queryKey)) void queryClient.invalidateQueries({ queryKey });
    }
  } catch {
    // A payload that will not parse is already failing for a better reason.
  }
}

async function publish() {
  latest = { ...(await counts()), online };
  for (const listener of listeners) listener(latest);
}

/**
 * Work through everything currently due in one lane, then stop.
 *
 * Rows are taken one at a time within a lane. Uploading several photos at once from a phone
 * on site does not go faster: it splits the same thin uplink between them, and
 * makes every one of them slower to finish, so a queue that is interrupted
 * halfway has nothing complete to show for it.
 *
 * A project whose row fails is parked for the rest of the pass, so the next
 * claim moves on to a different job instead of retrying the same bad row.
 */
async function drainLane(lane: OutboxLane): Promise<void> {
  const state = lanes[lane];
  // Put away mid-send, the phone still gets to finish what it is sending. Asked
  // for on every trigger, since iOS may have taken back the last one.
  keepSending(true);
  if (state.draining) {
    state.rerun = true;
    return;
  }
  state.draining = true;
  let dropped = false;

  try {
    do {
      state.rerun = false;
      dropped = false;
      const parked: string[] = [];

      for (;;) {
        if (!online) break;

        let row: OutboxRow | null = null;
        try {
          row = await claimNext(parked, lane);
        } catch {
          // The local database is unavailable. Nothing useful to do but wait
          // for the next trigger.
          break;
        }
        if (!row) break;

        const handler = handlerFor(row.kind);
        if (!handler) {
          await markFailed(row, `No handler for ${row.kind}`, true);
          continue;
        }

        try {
          await handler(row);
          await markDone(row);
        } catch (error) {
          if (error instanceof DeferredError) {
            // Not a failure: no attempt counted and the project is not parked,
            // since what it waits for is usually the next row in its lane.
            await deferRow(row, error.delayMs, error.message);
            await publish();
            if (lane === "large" && error.delayMs < MIN_WAKE_MS) {
              // The walk's photos go first, in the other lane. Look again in a
              // moment rather than spinning on it.
              void drainLane("small");
              wakeAfter(MIN_WAKE_MS);
              break;
            }
            wakeAfter(error.delayMs);
            continue;
          }
          const message = error instanceof Error ? error.message : "Upload failed";
          const permanent = isPermanent(error);
          await markFailed(row, message, permanent);
          if (permanent) invalidateFor(row.payload);
          if (!permanent && isConnectionError(message)) {
            // The next row would meet the same dead signal.
            dropped = true;
            await publish();
            break;
          }
          // Park this project for the rest of the pass. Its next row is very
          // likely to fail the same way, and other jobs are waiting.
          parked.push(row.project_id ?? "");
        }

        await publish();
      }
    } while (state.rerun);

    // Photos are what sessions and stray files are about, and two lanes doing
    // this at once would write the same day's log twice.
    if (lane === "large") return;

    await sweepOrphanedMedia();

    /*
     * Last, and only once the queue has gone quiet. A session is finished when
     * its photos have all landed or all given up, which is a question only
     * answerable after a pass rather than during one.
     */
    await flushCaptureSessions();
  } finally {
    state.draining = false;
    releaseWhenIdle();
    await publish();
    if (dropped) wakeAfter(CONNECTION_RETRY_MS);
    else await wakeForBackoff(lane);
  }
}

/** Ask the queue to run. Safe to call from anywhere, as often as you like. */
export function requestSync(): void {
  void drainLane("small");
  void drainLane("large");
}

/** The signal may be back: send what it was holding up now, not at its next try. */
async function resumeSending(): Promise<void> {
  await retryDropped().catch(() => 0);
  requestSync();
}

/**
 * Begin listening for the moments worth retrying on.
 *
 * There is no timer here. A queue that wakes on a schedule spends battery
 * discovering that the phone is still in a basement; these are the four events
 * after which the answer might actually have changed. The one wake-up the
 * drain sets itself is for a row whose wait or backoff ends while online
 * (`wakeAfter`), which is work known to be due rather than a poll.
 */
export async function startSync(): Promise<void> {
  if (started) return;
  started = true;

  // Anything left in `sending` belongs to a process that is gone.
  await recoverInterrupted().catch(() => 0);
  onRowProgress(() => void publish().catch(() => {}));
  await publish().catch(() => {});

  /*
   * Any connection counts, cellular as much as Wi-Fi. `isInternetReachable` is
   * not asked: it is a test request with a deadline, which one bar on a job
   * site can miss while a photo would still get through. The send itself is the
   * better test, and a failed one costs the row nothing.
   */
  let reachable: boolean | null = null;
  NetInfo.addEventListener((state) => {
    const nowOnline = Boolean(state.isConnected);
    const better =
      nowOnline &&
      (!online ||
        state.type !== connectionType ||
        (state.isInternetReachable === true && reachable === false));
    const changed = nowOnline !== online;
    online = nowOnline;
    connectionType = state.type;
    reachable = state.isInternetReachable;
    if (changed) void publish().catch(() => {});
    if (better) void resumeSending();
  });

  AppState.addEventListener("change", (status: AppStateStatus) => {
    if (status === "active") void resumeSending();
  });

  const state = await NetInfo.fetch().catch(() => null);
  if (state) {
    online = Boolean(state.isConnected);
  }

  await resumeSending();
}

/** Current counts without subscribing, for a one-off read. */
export function queueSnapshot(): QueueState {
  return latest;
}

/** Recount from the database, after a change made outside the drain. */
export async function refreshQueue(): Promise<void> {
  await publish().catch(() => {});
}

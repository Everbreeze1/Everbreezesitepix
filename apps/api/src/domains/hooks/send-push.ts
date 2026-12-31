import { jsonError, jsonOk } from "../../lib/errors";
import { verifyCronSecret } from "../../lib/cron-auth";
import { getSupabaseAdmin } from "../../lib/supabase";
import { chunk, mutateIn } from "../../lib/chunked-in";
import { recordJobRun } from "../../lib/job-run";
import {
  batches,
  devicesByUser,
  expoMessagesFor,
  isPushable,
  pendingReceipts,
  PUSH_MAX_AGE_HOURS,
  pushErrorCounts,
  RECEIPT_DELAY_MS,
  tokensToDrop,
  type ExpoTicket,
  type PendingReceipt,
  type PushableNotification,
  type RegisteredDevice,
} from "../notifications/push";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const EXPO_TIMEOUT_MS = 20_000;

/**
 * Messages Expo accepted whose delivery has not been checked yet.
 *
 * In memory on purpose. A restart loses at most the last few sweeps' worth, and
 * all that costs is a log line and a dead token kept until its next failure.
 */
let awaitingReceipt: PendingReceipt[] = [];

function postToExpo(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      // Expo compresses large batches; saying so avoids a needless round trip
      // on the ones that are.
      "accept-encoding": "gzip, deflate",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
  });
}

function logPushErrors(stage: "send" | "delivery", results: ExpoTicket[]) {
  const errors = pushErrorCounts(results);
  if (Object.keys(errors).length > 0) {
    console.error(`[send-push] ${stage} errors`, JSON.stringify(errors));
  }
}

/**
 * Ask what became of earlier messages.
 *
 * A ticket only says Expo took the message. Whether Apple or Google did is in
 * the receipt, about fifteen minutes later. Returns the tokens reported dead.
 * Never throws: this must not stop new notifications going out.
 */
async function checkReceipts(): Promise<string[]> {
  const cutoff = Date.now() - RECEIPT_DELAY_MS;
  const due = awaitingReceipt.filter((entry) => entry.sentAt <= cutoff);
  if (due.length === 0) return [];
  awaitingReceipt = awaitingReceipt.filter((entry) => entry.sentAt > cutoff);

  const dead: string[] = [];
  for (const group of batches(due)) {
    try {
      const response = await postToExpo(EXPO_RECEIPTS_URL, { ids: group.map((entry) => entry.id) });
      if (!response.ok) {
        console.error("[send-push] receipts rejected", response.status);
        continue;
      }
      const payload = (await response.json()) as { data?: Record<string, ExpoTicket> };
      const receipts = payload?.data ?? {};
      const found = group.filter((entry) => receipts[entry.id]);
      logPushErrors(
        "delivery",
        found.map((entry) => receipts[entry.id]),
      );
      const delivered = found.filter((entry) => receipts[entry.id].status === "ok").length;
      console.log(`[send-push] delivered ${delivered} of ${group.length}`);
      for (const entry of found) {
        if (receipts[entry.id].details?.error === "DeviceNotRegistered") dead.push(entry.token);
      }
    } catch (e) {
      console.error("[send-push] receipts failed", (e as Error)?.message);
    }
  }
  return dead;
}

/**
 * Deliver push for notifications nothing has delivered yet.
 *
 * A sweep rather than a hook on insert, and that is not laziness. Most
 * notifications are raised by database triggers - `task_assigned`,
 * `checklist_assigned`, every `*_completed`, `task_comment`,
 * `project_assigned` - which are written in SQL and never pass through server
 * code. Sending from `insertNotification` would cover the four service-layer
 * types and silently skip the nine that matter most. The cost is the delay
 * between runs, which for "somebody assigned you a task" is acceptable and for
 * nothing else in this table is even relevant.
 *
 * Every row it considers is stamped, delivered or not. A recipient with no
 * registered device produces no message, and without the stamp every future
 * sweep would reconsider them forever.
 *
 * Runs on the same cron secret the other hooks use.
 */
export async function handleSendPush(request: Request): Promise<Response> {
  if (!(await verifyCronSecret(request))) {
    return jsonError(401, "unauthorized", "Unauthorized");
  }

  try {
    const outcome = await recordJobRun("send-push", async () => {
      const admin = getSupabaseAdmin();
      const dead = await checkReceipts();
      const since = new Date(Date.now() - PUSH_MAX_AGE_HOURS * 3600_000).toISOString();

      const { data: pending, error: readError } = await admin
        .from("notifications" as never)
        .select(
          "id, recipient_id, type, title, body, link_path, project_id, entity_type, entity_id",
        )
        .is("push_sent_at", null)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        // Bounded so one sweep after an outage cannot try to send ten thousand
        // messages in a single invocation and time out having sent none.
        .limit(500);
      if (readError) throw new Error(readError.message);

      const rows = (pending ?? []) as PushableNotification[];
      if (rows.length === 0 && dead.length === 0) {
        return { result: { sent: 0, considered: 0, tokensDropped: 0 }, rowsAffected: 0 };
      }

      /*
       * Only fetch devices for people who have something pushable waiting.
       * Reading the whole token table would grow linearly with the customer
       * base to answer a question about a handful of rows.
       */
      const recipients = Array.from(
        new Set(rows.filter((row) => isPushable(row.type)).map((row) => row.recipient_id)),
      );

      const devices: RegisteredDevice[] = [];
      // Chunked at the same ceiling every other `.in()` here uses: PostgREST
      // echoes the ids in a Content-Location header, which overflows Node's
      // 16KB header limit somewhere around 400.
      for (const ids of chunk(recipients, 200)) {
        if (ids.length === 0) continue;
        const { data, error } = await admin
          .from("device_push_tokens" as never)
          .select("token, user_id")
          .in("user_id", ids);
        if (error) throw new Error(error.message);
        devices.push(...((data ?? []) as RegisteredDevice[]));
      }

      const deviceMap = devicesByUser(devices);
      const outgoing = rows.flatMap((row) =>
        expoMessagesFor([row], deviceMap).map((message) => ({ rowId: row.id, message })),
      );

      // Says why a sweep sent nothing: nobody it was for has a phone signed in.
      const noPhone = rows.filter(
        (row) => isPushable(row.type) && !deviceMap.has(row.recipient_id),
      ).length;
      if (noPhone > 0) console.log(`[send-push] no phone signed in for ${noPhone} alert(s)`);

      let sent = 0;
      // Rows to leave unstamped, so the next sweep tries them again.
      const retry = new Set<string>();
      for (const group of batches(outgoing)) {
        const messages = group.map((entry) => entry.message);
        try {
          const response = await postToExpo(EXPO_PUSH_URL, messages);
          if (!response.ok) {
            console.error("[send-push] batch rejected", response.status);
            /*
             * Only what may pass on its own is retried. Any other refusal would
             * be refused again every five minutes for a day.
             */
            if (response.status === 429 || response.status >= 500) {
              for (const entry of group) retry.add(entry.rowId);
            }
            continue;
          }

          const payload = (await response.json()) as { data?: ExpoTicket[] };
          const tickets = payload?.data ?? [];
          sent += tickets.filter((ticket) => ticket?.status === "ok").length;
          logPushErrors("send", tickets);
          awaitingReceipt.push(...pendingReceipts(messages, tickets, Date.now()));
          dead.push(...tokensToDrop(messages, tickets));
        } catch (e) {
          // One batch that cannot be sent must not stop the others.
          console.error("[send-push] batch failed", (e as Error)?.message);
          for (const entry of group) retry.add(entry.rowId);
        }
      }
      if (sent > 0) console.log(`[send-push] accepted ${sent} of ${outgoing.length}`);

      /*
       * Drop tokens Expo says are gone.
       *
       * `DeviceNotRegistered` means the app was uninstalled or the token was
       * reissued, and Expo rejects it forever after. Left in place it costs a
       * slot in every future batch.
       */
      let tokensDropped = 0;
      if (dead.length) {
        await mutateIn(
          dead,
          (ids) => {
            tokensDropped += ids.length;
            return admin
              .from("device_push_tokens" as never)
              .delete()
              .in("token", ids);
          },
          "drop dead push tokens",
        );
      }

      /*
       * Stamp everything considered, including rows that produced no message,
       * except the ones being retried.
       *
       * The alternative - stamping only what was sent - means every sweep
       * forever reconsiders every notification belonging to somebody with no
       * registered device, which is most people on the day this ships.
       */
      const stampedAt = new Date().toISOString();
      await mutateIn(
        rows.filter((row) => !retry.has(row.id)).map((row) => row.id),
        (ids) =>
          admin
            .from("notifications" as never)
            .update({ push_sent_at: stampedAt } as never)
            .in("id", ids),
        "stamp push_sent_at",
      );

      return {
        result: { sent, considered: rows.length, tokensDropped },
        rowsAffected: sent,
        meta: { messages: outgoing.length, devices: devices.length },
      };
    });

    return jsonOk(outcome);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Push sweep failed";
    return jsonError(500, "send_push_failed", message);
  }
}

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queueDetail, queueTitle, type QueueWords } from "../apps/mobile/src/offline/queue-words";

/*
 * Aj, 2026-12-28: photos from a walkthrough sat on the phone for four hours and
 * went up when the app was next opened, under a banner that said "changes".
 * The phone had cell service the whole time. The next walk's photos were stuck
 * behind the last walk's summary, and the app stopped when it was put away.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

vi.mock("../apps/mobile/src/offline/media", () => ({
  discardCapture: () => {},
  sweepOrphans: () => 0,
}));

let db: DatabaseSync;
let outbox: typeof import("../apps/mobile/src/offline/outbox");
let runner: typeof import("../apps/mobile/src/offline/walkthrough-video");

beforeEach(async () => {
  db = new DatabaseSync(":memory:");
  vi.resetModules();
  const sqlite = await import("./doubles/expo-sqlite");
  sqlite.__useDatabase(db);
  outbox = await import("../apps/mobile/src/offline/outbox");
  runner = await import("../apps/mobile/src/offline/walkthrough-video");
});

afterEach(() => {
  db.close();
});

const photo = (id: string) =>
  outbox.enqueue({ id, kind: "walkthrough_photo", projectId: "p1", payload: {} });
const video = (id: string, payload: object = {}) =>
  outbox.enqueue({ id, kind: "walkthrough_video", projectId: "p1", payload });

describe("two lanes", () => {
  it("sends the next walk's photos while the last walk's summary is written", async () => {
    await video("walk-a");
    expect((await outbox.claimNext([], "large"))?.id).toBe("walk-a");
    await photo("walk-b-1");
    expect((await outbox.claimNext([], "small"))?.id).toBe("walk-b-1");
  });

  it("keeps each lane to its own rows", async () => {
    await video("walk-a");
    expect(await outbox.claimNext([], "small")).toBeNull();
    expect(await outbox.nextDueAt("small")).toBeNull();
    expect(await outbox.nextDueAt("large")).toBe(0);
  });
});

describe("a weak signal", () => {
  it("never makes a photo give up", async () => {
    await photo("p");
    for (let i = 0; i < outbox.MAX_ATTEMPTS + 3; i += 1) {
      db.prepare("UPDATE outbox SET next_attempt = 0").run();
      await outbox.markFailed((await outbox.claimNext())!, "Network request failed");
    }
    const row = db.prepare("SELECT state, attempts FROM outbox").get();
    // Still "tried", which is what stops it being edited as if unsent.
    expect(row).toEqual({ state: "pending", attempts: 1 });
  });

  it("retries dropped rows when signal returns, and leaves refused and held ones", async () => {
    await photo("dropped");
    await outbox.markFailed((await outbox.claimNext())!, "The network connection was lost.");
    await photo("refused");
    await outbox.markFailed((await outbox.claimNext())!, "Video upload failed (413)");
    await outbox.enqueue({
      id: "held",
      kind: "photo_upload",
      payload: {},
      holdUntil: Date.now() + 60_000,
    });

    expect(await outbox.retryDropped()).toBe(1);
    expect((await outbox.claimNext())?.id).toBe("dropped");
    expect(await outbox.claimNext()).toBeNull();
  });

  it("does not cost a walkthrough its transcript", async () => {
    const steps = {
      transcribe: async () => ({ ok: false, message: "Network request failed", empty: false }),
    } as unknown as Parameters<typeof runner.runWalkthroughVideo>[1];
    await video("walk", {
      sessionId: "wt-1",
      videoPath: "v.mp4",
      uploaded: true,
      pathSaved: true,
      finished: true,
    });
    for (let i = 0; i < runner.SOFT_STEP_TRIES + 1; i += 1) {
      const row = (await outbox.listRows())[0];
      await expect(runner.runWalkthroughVideo(row, steps)).rejects.toThrow("Network request");
    }
  });
});

describe("the banner's words", () => {
  const queue = (over: Partial<QueueWords>): QueueWords => ({
    pending: 0,
    sending: 0,
    photos: 0,
    videos: 0,
    summaries: 0,
    online: true,
    ...over,
  });

  it("says photos, not changes", () => {
    expect(queueTitle(queue({ pending: 3, photos: 3 }))).toBe("3 photos uploading");
    expect(queueTitle(queue({ pending: 2, photos: 1, videos: 1 }))).toBe(
      "1 photo and 1 video uploading",
    );
    expect(queueTitle(queue({ pending: 1, summaries: 1 }))).toBe(
      "Walkthrough summary being written",
    );
    expect(queueTitle(queue({ pending: 2 }))).toBe("2 changes saving");
  });

  it("says when it is waiting for signal, and that cell service is enough", () => {
    const offline = queue({ pending: 5, photos: 5, online: false });
    expect(queueTitle(offline)).toBe("5 photos waiting for signal");
    expect(queueDetail(offline)).toContain("cell service or Wi-Fi");
  });

  it("counts each kind from the queue itself", async () => {
    await photo("p1");
    await photo("p2");
    await video("v1", { uploaded: false });
    await video("v2", { uploaded: true });
    expect(await outbox.counts()).toMatchObject({
      outstanding: 4,
      photos: 2,
      videos: 1,
      summaries: 1,
    });
  });
});

describe("the phone put away mid-send", () => {
  it("asks iOS for time, and works on a build without the module", () => {
    expect(read("apps/mobile/src/offline/sync.ts")).toContain("keepSending(true)");
    expect(read("apps/mobile/src/lib/background-time.ts")).toContain("requireOptionalNativeModule");
    // iOS kills an app whose time runs out without the task being ended.
    expect(
      read("apps/mobile/modules/everlumen-background-time/ios/EverlumenBackgroundTimeModule.swift"),
    ).toMatch(/beginBackgroundTask[\s\S]*self\?\.end\(\)/);
  });
});

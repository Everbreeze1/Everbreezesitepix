import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  taskPhotoStatus,
  taskStatusFromPhotos,
  type TaskPhotoItem,
  type TaskPhotoStatus,
} from "../packages/shared/src/task-photo-items";

/*
 * Aj, on an August task in the phone app: tapping a photo only flipped it to
 * done, with no way to see it large and no step between not started and done.
 */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const items = (states: Record<string, TaskPhotoStatus>) =>
  Object.fromEntries(
    Object.entries(states).map(([id, status]) => [id, { photo_id: id, status } as TaskPhotoItem]),
  );

describe("a photo on a task can be in progress", () => {
  it("reads each photo's own step, and not started when there is no row", () => {
    const state = items({ a: "in_progress", b: "done" });
    expect(taskPhotoStatus(state, "a")).toBe("in_progress");
    expect(taskPhotoStatus(state, "b")).toBe("done");
    expect(taskPhotoStatus(state, "c")).toBe("open");
    expect(taskPhotoStatus(undefined, "a")).toBe("open");
  });

  it("puts the task in progress as soon as one photo is started", () => {
    expect(taskStatusFromPhotos(["a", "b"], items({ a: "in_progress" }), "open")).toBe(
      "in_progress",
    );
  });

  it("does not close the task until every photo is done", () => {
    const ids = ["a", "b"];
    expect(taskStatusFromPhotos(ids, items({ a: "done", b: "in_progress" }), "open")).toBe(
      "in_progress",
    );
    expect(taskStatusFromPhotos(ids, items({ a: "done", b: "done" }), "open")).toBe("done");
  });

  it("ignores a started photo that has since left the task", () => {
    expect(taskStatusFromPhotos(["a"], items({ gone: "in_progress" }), "open")).toBe("open");
  });

  it("says the same in SQL", () => {
    const sql = read("supabase/migrations/20261228000000_task_photo_in_progress_and_markups.sql");
    expect(sql).toContain("CHECK (status IN ('open', 'in_progress', 'done'))");
    const returns = [...sql.matchAll(/RETURN '(\w+)'/g)].map((m) => m[1]);
    expect(returns).toEqual(["done", "in_progress", "open"]);
    expect(sql).toContain("ELSIF _done > 0 OR _started > 0 THEN");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.task_photo_rollup_status");
  });
});

describe("an app that reaches phones before the SQL is run", () => {
  it("leaves in progress out, and never retries a refused one", () => {
    expect(read("apps/mobile/src/components/TaskPhotoStatusSheet.tsx")).toContain(
      "ready.data !== false",
    );
    expect(read("apps/mobile/src/api/task-photos.ts")).toContain('error?.code === "23514"');
    expect(read("apps/mobile/src/offline/handlers.ts")).toContain(
      "message === PHOTO_IN_PROGRESS_UNAVAILABLE",
    );
  });
});

describe("the task screen opens its photos", () => {
  const screen = read("apps/mobile/app/(app)/task/[id].tsx");

  it("opens the gallery's viewer from the picture", () => {
    expect(screen).toContain("<PhotoViewer");
    expect(screen).toContain("onOpen={() => setOpenPhotoId(photo.id)}");
  });

  it("changes a status only from its own button and a choice", () => {
    expect(screen).toContain("onStatus={() => setStatusPhotoId(photo.id)}");
    expect(screen).toContain("<TaskPhotoStatusSheet");
  });

  it("keeps the note of what was done when only the status changes", () => {
    expect(read("apps/mobile/src/api/task-photos.ts")).toContain("note === undefined ? state");
  });
});

describe("a marked-up copy finds its way back to the task", () => {
  it("records the photo it was drawn on once it has uploaded", () => {
    expect(read("apps/mobile/app/(app)/photo/[id]/annotate.tsx")).toContain("annotatedFrom: id");
    expect(read("apps/mobile/src/offline/handlers.ts")).toContain(
      "linkAnnotatedPhoto(uploaded.id, payload.annotatedFrom, covers)",
    );
  });

  it("shows beside the original without becoming one more thing to do", () => {
    const api = read("apps/mobile/src/api/task-photos.ts");
    expect(api).toContain('.in("annotated_from", ids)');
    expect(api).toContain("markedUp: true");
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Assigning a task from the phone emailed nobody.
 *
 * The database writes the notification, but the email only goes out when a
 * client calls `dispatchTaskNotifications`. The website did after every task
 * write and the phone never did. Read as source because the handlers import
 * native modules that do not load here.
 */

const handlers = readFileSync(join(__dirname, "..", "apps/mobile/src/offline/handlers.ts"), "utf8");

describe("task writes from the phone", () => {
  it.each(["task_create", "task_edit", "task_patch", "task_photo_patch", "task_photos"])(
    "%s asks the server to send its emails, after the write",
    (kind) => {
      const start = handlers.indexOf(`  ${kind}: async (row) => {`);
      expect(start).toBeGreaterThan(-1);
      const body = handlers.slice(start, handlers.indexOf("\n  },", start));
      expect(body.indexOf("notifyTaskChanged(")).toBeGreaterThan(body.indexOf("await "));
    },
  );
});

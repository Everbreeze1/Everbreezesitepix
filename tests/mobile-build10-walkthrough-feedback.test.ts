import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { routesAfterWalkthrough } from "../apps/mobile/src/lib/after-walkthrough";
import { MAX_PHOTO_NOTE, photoNoteError } from "../apps/mobile/src/api/summary-view";

/* Aj, 2026-12-26, after recording a walkthrough on build 10. */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("a stopped walkthrough closes the recorder", () => {
  const s = () => read("apps/mobile/app/(app)/project/[id]/walkthrough-record.tsx");

  it("opens the project's walkthroughs once the walk is queued, not before", () => {
    const save = s().slice(s().indexOf("async function saveWalkthrough("));
    expect(save.indexOf("openWalkthroughs()")).toBeGreaterThan(save.indexOf("await enqueue("));
    expect(s()).toContain("routesAfterWalkthrough(navigation.getState()?.routes ?? [], projectId)");
  });

  const tabs = { name: "(tabs)", key: "t" };
  const project = { name: "project/[id]/index", key: "p", params: { id: "p1" } };
  const camera = { name: "project/[id]/capture", key: "c", params: { id: "p1" } };
  const recorder = { name: "project/[id]/walkthrough-record", key: "r", params: { id: "p1" } };
  const list = { name: "project/[id]/walkthroughs", key: "w", params: { id: "p1" } };

  it("closes the camera under the recorder too, and opens the list over the project", () => {
    expect(routesAfterWalkthrough([tabs, project, camera, recorder], "p1")).toEqual([
      tabs,
      project,
      { name: "project/[id]/walkthroughs", params: { id: "p1" } },
    ]);
  });

  it("goes back to the list it was opened from, but not another project's", () => {
    expect(routesAfterWalkthrough([tabs, project, list, recorder], "p1")).toEqual([
      tabs,
      project,
      list,
    ]);
    const other = { ...list, params: { id: "p2" } };
    expect(routesAfterWalkthrough([tabs, other, recorder], "p1")).toEqual([
      tabs,
      other,
      { name: "project/[id]/walkthroughs", params: { id: "p1" } },
    ]);
  });

  it("stays when leaving was already decided or the phone cut the walk short", () => {
    expect(s()).toContain(
      "if (!projectId || leaving.current || !mounted.current || cutShort.current) return false;",
    );
  });

  it("shows what the recorder says after it has closed", () => {
    expect(read("apps/mobile/app/(app)/project/[id]/walkthroughs.tsx")).toContain(
      "listenCaptureNotice(setNotice)",
    );
  });
});

describe("photo captions in a summary can be edited", () => {
  it("saves one photo's caption through the summary's update op", () => {
    const report = read("apps/mobile/src/components/walkthrough/SummaryReport.tsx");
    expect(report).toContain("updateSummary({ summaryId: summary.id, photoNote })");
    expect(report).toContain('"Edit caption"');
    expect(read("apps/mobile/src/api/summaries.ts")).toContain("{ photoNote: input.photoNote }");
    // The keyboard would otherwise cover the field and its Save.
    expect(report).toContain("avoidKeyboard");
  });

  it("refuses only what the server would", () => {
    expect(photoNoteError("")).toBeNull();
    expect(photoNoteError("x".repeat(MAX_PHOTO_NOTE))).toBeNull();
    expect(photoNoteError("x".repeat(MAX_PHOTO_NOTE + 3))).toBe(
      "That caption is 3 characters too long.",
    );
  });
});

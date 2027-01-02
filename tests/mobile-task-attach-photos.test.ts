import { describe, expect, it } from "vitest";
import { changedPhotoIds } from "../apps/mobile/src/api/task-photo-change";

describe("photos put on a task from the project", () => {
  it("adds after what is there, and adding twice changes nothing", () => {
    const once = changedPhotoIds(["a"], { add: ["b", "a", "c"] });
    expect(once).toEqual(["a", "b", "c"]);
    expect(changedPhotoIds(once, { add: ["b", "a", "c"] })).toEqual(once);
  });

  it("keeps a photo a teammate added while this change waited for signal", () => {
    expect(changedPhotoIds(["a", "theirs"], { add: ["mine"] })).toEqual(["a", "theirs", "mine"]);
    expect(changedPhotoIds(["a", "theirs"], { remove: ["a"] })).toEqual(["theirs"]);
  });

  it("starts from nothing on a task with no photos", () => {
    expect(changedPhotoIds(null, { add: ["a"] })).toEqual(["a"]);
  });
});

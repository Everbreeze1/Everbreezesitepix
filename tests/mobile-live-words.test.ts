import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NO_LIVE_WORDS,
  addLiveWords,
  liveWordsText,
  type LiveWordsEvent,
} from "../apps/mobile/src/lib/voice-note";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const heard = (...events: [string, number][]) =>
  liveWordsText(
    events
      .map(([text, part]): LiveWordsEvent => ({ text, part }))
      .reduce(addLiveWords, NO_LIVE_WORDS),
  );

describe("live words in a voice note", () => {
  it("replaces a phrase as the phone extends and corrects it", () => {
    expect(heard(["The", 1], ["The fill", 1], ["The filter is", 1], ["The filters are", 1])).toBe(
      "The filters are",
    );
  });

  it("keeps what was said before a pause when the phone starts over", () => {
    expect(heard(["The filter is dirty.", 1], ["Replace", 1], ["Replace it today", 1])).toBe(
      "The filter is dirty. Replace it today",
    );
  });

  it("keeps what was said when listening restarts, however short", () => {
    expect(heard(["Okay", 1], ["Next room", 2])).toBe("Okay Next room");
  });

  it("ignores an empty report", () => {
    expect(heard(["Hello", 1], [" ", 1])).toBe("Hello");
  });

  it("does not break builds made before the native half existed", () => {
    expect(read("apps/mobile/src/lib/live-words.ts")).toContain("requireOptionalNativeModule");
  });

  it("says why it recognizes speech, or iOS ends the app when it asks", () => {
    const config = JSON.parse(read("apps/mobile/app.json"));
    expect(config.expo.ios.infoPlist.NSSpeechRecognitionUsageDescription).toBeTruthy();
  });

  it("keeps speech on the phone", () => {
    expect(read("apps/mobile/modules/everlumen-live-words/ios/LiveWordsListener.swift")).toContain(
      "requiresOnDeviceRecognition = true",
    );
  });
});

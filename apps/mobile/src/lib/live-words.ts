import { requireOptionalNativeModule } from "expo";
import type { LiveWordsEvent } from "./voice-note";

/**
 * The words of a voice note while it is spoken (`modules/everlumen-live-words`),
 * recognized on the phone. A preview beside the recording, never in its way:
 * every failure here just means no live words.
 *
 * Optional, because a JavaScript update can land on an installed build made
 * before the native half existed, and Android has none.
 */
type LiveWordsModule = {
  isSupported(): boolean;
  requestPermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<void>;
  addListener(event: "onWords", listener: (event: LiveWordsEvent) => void): { remove(): void };
};

const native = requireOptionalNativeModule<LiveWordsModule>("EverlumenLiveWords");

/** Asks to recognize speech, the first time. False where live words cannot run. */
export async function allowLiveWords(): Promise<boolean> {
  try {
    return native?.isSupported() ? await native.requestPermission() : false;
  } catch {
    return false;
  }
}

/** Starts listening. Call once the recorder is recording. Null if it could not. */
export async function startLiveWords(
  onWords: (event: LiveWordsEvent) => void,
): Promise<(() => Promise<void>) | null> {
  if (!native) return null;
  const subscription = native.addListener("onWords", onWords);
  try {
    await native.start();
  } catch {
    subscription.remove();
    return null;
  }
  return async () => {
    subscription.remove();
    await native.stop().catch(() => undefined);
  };
}

import { useEffect, useRef, useState } from "react";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { transcribeVoiceNote } from "@/api/voice-note";
import { File } from "expo-file-system";
import { allowLiveWords, startLiveWords } from "@/lib/live-words";
import {
  NO_LIVE_WORDS,
  VOICE_NOTE_MAX_SECONDS,
  addLiveWords,
  liveWordsText,
  transcriptionFailure,
  voiceLevel,
  type LiveWords,
  type VoiceNoteFallback,
} from "@/lib/voice-note";

/**
 * AAC in an .m4a, as the high quality preset records it, but mono and at
 * speech bitrate: a two minute note is about a megabyte to upload rather than
 * two, and a voice loses nothing.
 */
const VOICE_PRESET = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
  // How loud it is, for the bars that show the mic is hearing something.
  isMeteringEnabled: true,
};

/** The phone is a beat behind the speaker: how long Stop waits for the last word. */
const LAST_WORDS_MS = 400;

export type VoiceNotePhase = "idle" | "starting" | "recording" | "transcribing";

/**
 * The note editor's recorder: tap to record, Stop to transcribe.
 *
 * `onText` gets the words; `onFallback` gets why the keyboard has to take
 * over instead (see `lib/voice-note.ts`). Both are read through refs when the
 * answer arrives, so a transcription still lands when the editor was closed
 * while it ran: the words go to the photo through the latest callbacks.
 *
 * The audio session is only switched to recording while recording, and put
 * back after, so the camera and anything that plays sound are left as they
 * were.
 *
 * With `live`, `liveText` is what the phone itself has heard so far, null when
 * it cannot listen (see `lib/live-words.ts`). The server's words still replace
 * it, being more accurate; the phone's are kept only if the server has none.
 *
 * With `keepLive` the phone's words are the answer, straight after Stop, and
 * the recording is only sent when the phone heard nothing. For a form field,
 * where waiting on the server is slower than correcting a word.
 */
export function useVoiceNoteRecorder({
  onText,
  onFallback,
  live = false,
  keepLive = false,
}: {
  onText: (text: string) => void;
  onFallback: (reason: VoiceNoteFallback) => void;
  live?: boolean;
  keepLive?: boolean;
}) {
  const recorder = useAudioRecorder(VOICE_PRESET);
  const status = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<VoiceNotePhase>("idle");
  const phaseRef = useRef<VoiceNotePhase>("idle");
  const mounted = useRef(true);
  const pending = useRef<Promise<void> | null>(null);
  const callbacks = useRef({ onText, onFallback });
  callbacks.current = { onText, onFallback };
  const [liveText, setLiveText] = useState<string | null>(null);
  const liveWords = useRef<LiveWords>(NO_LIVE_WORDS);
  const stopLive = useRef<(() => Promise<void>) | null>(null);
  /** Counts recordings and cancels, so a cancelled one's words are dropped. */
  const take = useRef(0);

  async function startListening(mine: number) {
    const stopListening = await startLiveWords((event) => {
      liveWords.current = addLiveWords(liveWords.current, event);
      if (mounted.current) setLiveText(liveWordsText(liveWords.current));
    });
    if (!stopListening) return;
    // Stopped or closed while it was starting.
    if (mine !== take.current || phaseRef.current !== "recording") {
      await stopListening();
      return;
    }
    stopLive.current = stopListening;
    if (mounted.current) setLiveText((text) => text ?? "");
  }

  async function stopListening() {
    const stopNow = stopLive.current;
    stopLive.current = null;
    await stopNow?.();
  }

  function move(next: VoiceNotePhase) {
    phaseRef.current = next;
    if (mounted.current) setPhase(next);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Closed mid-recording without Stop: nothing is kept, and the session
      // goes back to playback only.
      if (phaseRef.current === "recording" || phaseRef.current === "starting") {
        phaseRef.current = "idle";
        void stopListening();
        try {
          void recorder.stop().catch(() => undefined);
        } catch {
          // Already released with the editor.
        }
        void releaseAudio();
      }
    };
  }, [recorder]);

  async function start() {
    if (phaseRef.current !== "idle") return;
    move("starting");
    const mine = ++take.current;
    liveWords.current = NO_LIVE_WORDS;
    setLiveText(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (mine !== take.current) return;
      if (!permission.granted) {
        move("idle");
        callbacks.current.onFallback("permission");
        return;
      }
      // Asked before recording starts, so the prompt is not talked over.
      const listen = live && (await allowLiveWords());
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      // Closed while the permission prompt was up.
      if (mine !== take.current || (phaseRef.current as VoiceNotePhase) !== "starting") {
        // Unless a newer recording has the microphone by now.
        if (phaseRef.current === "idle") void releaseAudio();
        return;
      }
      recorder.record();
      move("recording");
      if (listen) void startListening(mine);
    } catch {
      if (mine !== take.current) return;
      void releaseAudio();
      move("idle");
      callbacks.current.onFallback("failed");
    }
  }

  /**
   * Stop recording and send the clip. Resolves once the file is written, so a
   * caller closing the editor can wait for that; the transcription carries on
   * after.
   */
  async function stop() {
    if (phaseRef.current !== "recording") return;
    move("transcribing");
    const mine = take.current;
    let uri: string | null = null;
    if (keepLive && stopLive.current) {
      await new Promise((resolve) => setTimeout(resolve, LAST_WORDS_MS));
      // Cancelled meanwhile, which has already stopped everything.
      if (mine !== take.current) return;
    }
    await stopListening();
    try {
      await recorder.stop();
      uri = recorder.uri;
    } catch {
      uri = null;
    }
    if (mine !== take.current) return;
    void releaseAudio();
    const heard = keepLive ? liveWordsText(liveWords.current) : "";
    if (heard) {
      discard(uri);
      callbacks.current.onText(heard);
      if (mounted.current) setLiveText(null);
      move("idle");
      return;
    }
    const run = transcribe(uri, mine);
    pending.current = run;
    void run.finally(() => {
      if (pending.current === run) pending.current = null;
    });
  }

  /** Stop without an answer: no more words arrive, and none are sent for. */
  async function cancel() {
    if (phaseRef.current === "idle") return;
    const mine = ++take.current;
    liveWords.current = NO_LIVE_WORDS;
    if (mounted.current) setLiveText(null);
    // Not idle until the microphone is free, so a new recording cannot start early.
    move("transcribing");
    await stopListening();
    try {
      await recorder.stop();
      discard(recorder.uri);
    } catch {
      // Was not recording yet, or had already stopped.
    }
    await releaseAudio();
    if (mine === take.current) move("idle");
  }

  /** Resolves once the words from the last Stop have been handed over. */
  function settled(): Promise<void> {
    return pending.current ?? Promise.resolve();
  }

  async function transcribe(uri: string | null, mine: number) {
    const fallBack = (reason: VoiceNoteFallback) => {
      if (mine !== take.current) return;
      const heard = liveWordsText(liveWords.current);
      if (heard) callbacks.current.onText(heard);
      else callbacks.current.onFallback(reason);
    };
    try {
      if (!uri) {
        fallBack("failed");
        return;
      }
      const text = await transcribeVoiceNote(uri);
      if (mine !== take.current) return;
      if (text) callbacks.current.onText(text);
      else fallBack("silent");
    } catch (e) {
      fallBack(transcriptionFailure(e));
    } finally {
      if (mine === take.current) {
        if (mounted.current) setLiveText(null);
        move("idle");
      }
    }
  }

  const elapsedMs = phase === "recording" ? status.durationMillis : 0;
  const level = phase === "recording" ? voiceLevel(status.metering) : 0;

  /* The longest note the API takes: stop there rather than lose the lot. */
  useEffect(() => {
    if (phase === "recording" && elapsedMs >= VOICE_NOTE_MAX_SECONDS * 1000) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, elapsedMs]);

  return { phase, elapsedMs, level, liveText, start, stop, cancel, settled };
}

/** Deletes a recording nobody needs: the words are what is kept. */
function discard(uri: string | null) {
  if (!uri) return;
  try {
    new File(uri).delete();
  } catch {
    // Already gone, or the cache will clear it.
  }
}

async function releaseAudio() {
  try {
    await setAudioModeAsync({ allowsRecording: false });
  } catch {
    // Nothing to put back.
  }
}

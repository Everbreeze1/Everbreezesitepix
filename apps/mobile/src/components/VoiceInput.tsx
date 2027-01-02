import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  useVoiceNoteRecorder,
  type VoiceNotePhase,
} from "@/components/capture/use-voice-note-recorder";
import type { VoiceNoteFallback } from "@/lib/voice-note";

/**
 * Speak-to-fill for form fields: one recorder shared by every mic on a screen.
 *
 * Wrap a form in `VoiceInputProvider` and give its `Field`s the `voice` prop;
 * each then shows a mic button at the right end of its box. Tap it and say the
 * value, and the words go into that field (see `lib/voice-input.ts` for how
 * they are cleaned up). It reuses the photo voice-note recorder.
 *
 * On an iPhone the words appear in the box while they are spoken, recognized
 * on the phone, and Stop keeps them: Aj (2027-01-02) found that recording with
 * nothing on screen and a wait after Stop felt like it was not listening.
 * Where the phone cannot do that (Android, or speech recognition refused) the
 * recording goes to the server's `transcribeVoiceNote` after Stop.
 *
 * One recorder per screen rather than one per field: eight fields would
 * otherwise hold eight native recorders, and only one can use the microphone
 * at a time anyway. While one field is listening or transcribing the other
 * mics are disabled, so words can never land in the wrong box.
 */

export type VoiceTarget = {
  /** Everything heard so far, each time the phone hears more. */
  onLive: (text: string) => void;
  onText: (text: string) => void;
  onFallback: (reason: VoiceNoteFallback) => void;
};

type VoiceInputValue = {
  /** The field currently listening or transcribing, if any. */
  activeId: string | null;
  phase: VoiceNotePhase;
  elapsedMs: number;
  /** How loud it is, 0 to 1. */
  level: number;
  /** Words are appearing as they are spoken, rather than after Stop. */
  live: boolean;
  /** Start listening for `id`, or stop if `id` is the one listening. */
  toggle: (id: string, target: VoiceTarget) => void;
  /** Stop listening and change nothing more. Words already shown stay. */
  cancel: () => void;
};

const VoiceInputContext = createContext<VoiceInputValue | null>(null);

export function VoiceInputProvider({ children }: { children: ReactNode }) {
  const target = useRef<VoiceTarget | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const recorder = useVoiceNoteRecorder({
    live: true,
    keepLive: true,
    onText: (text) => target.current?.onText(text),
    onFallback: (reason) => target.current?.onFallback(reason),
  });
  const { phase, elapsedMs, level, liveText, start, stop } = recorder;
  const live = liveText !== null;

  useEffect(() => {
    if (liveText) target.current?.onLive(liveText);
  }, [liveText]);

  // Back to idle (words delivered, or it failed): no field is busy any more.
  useEffect(() => {
    if (phase === "idle") setActiveId(null);
  }, [phase]);

  const toggle = useCallback(
    (id: string, next: VoiceTarget) => {
      if (phase === "idle") {
        target.current = next;
        setActiveId(id);
        void start();
        return;
      }
      if (phase === "recording" && id === activeId) void stop();
    },
    [phase, activeId, start, stop],
  );

  const cancelRecorder = recorder.cancel;
  const cancel = useCallback(() => {
    target.current = null;
    setActiveId(null);
    void cancelRecorder();
  }, [cancelRecorder]);

  const value = useMemo(
    () => ({ activeId, phase, elapsedMs, level, live, toggle, cancel }),
    [activeId, phase, elapsedMs, level, live, toggle, cancel],
  );
  return <VoiceInputContext.Provider value={value}>{children}</VoiceInputContext.Provider>;
}

/** The screen's shared recorder, or null outside a `VoiceInputProvider`. */
export function useVoiceInput(): VoiceInputValue | null {
  return useContext(VoiceInputContext);
}

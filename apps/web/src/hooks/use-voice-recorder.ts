import { useCallback, useEffect, useRef, useState } from "react";
import { transcribeVoiceNote } from "@/lib/voice-note.functions";

/**
 * Speak instead of type, in the browser.
 *
 * The web twin of the app's photo voice-note recorder: record a short clip
 * with the browser's own MediaRecorder, send it to the same `transcribeVoiceNote`
 * operation the app uses, and hand back the words. Chrome and Android record
 * webm/opus and Safari records mp4/AAC; the server reads both. Nothing is kept
 * but the words: the clip only ever lives in memory.
 */

export type VoicePhase = "idle" | "starting" | "recording" | "transcribing";

/** Why the words did not come back, as a short line to show under the box. */
export type VoiceProblem = "permission" | "unavailable" | "silent" | "failed";

/** Longest clip, in step with the server's own limit. */
const MAX_MS = 120_000;
/** Below this the clip is a container and no speech. */
const MIN_BYTES = 1024;

export function voiceProblemMessage(problem: VoiceProblem): string {
  switch (problem) {
    case "permission":
      return "The microphone is blocked for this site. Allow it in the browser, or type instead.";
    case "unavailable":
      return "Speaking to fill in is not available right now. Type instead.";
    case "silent":
      return "No words were heard. Try again a little closer to the mic.";
    default:
      return "Could not turn that into text. Try again, or type instead.";
  }
}

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      // Older Safari throws instead of answering.
    }
  }
  return undefined;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function useVoiceRecorder({
  onText,
  onProblem,
}: {
  onText: (text: string) => void;
  onProblem: (problem: VoiceProblem) => void;
}) {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Set on unmount or cancel: a late answer must not write into a closed box. */
  const abandoned = useRef(false);
  const callbacks = useRef({ onText, onProblem });
  callbacks.current = { onText, onProblem };

  const release = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const stop = useCallback(() => {
    const r = recorder.current;
    if (r && r.state !== "inactive") r.stop();
  }, []);

  const start = useCallback(async () => {
    if (phase !== "idle") return;
    abandoned.current = false;
    const mimeType = pickMime();
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      callbacks.current.onProblem("unavailable");
      return;
    }
    setPhase("starting");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      setPhase("idle");
      const name = (error as { name?: string } | null)?.name;
      callbacks.current.onProblem(
        name === "NotAllowedError" || name === "SecurityError" ? "permission" : "unavailable",
      );
      return;
    }
    if (abandoned.current) {
      media.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.current = media;
    const chunks: Blob[] = [];
    const rec = mimeType ? new MediaRecorder(media, { mimeType }) : new MediaRecorder(media);
    recorder.current = rec;
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = async () => {
      release();
      recorder.current = null;
      if (abandoned.current) {
        setPhase("idle");
        return;
      }
      const type = rec.mimeType || mimeType || "audio/webm";
      const blob = new Blob(chunks, { type });
      if (blob.size < MIN_BYTES) {
        setPhase("idle");
        callbacks.current.onProblem("silent");
        return;
      }
      setPhase("transcribing");
      try {
        const audioBase64 = await blobToBase64(blob);
        const result = await transcribeVoiceNote({ data: { audioBase64, mimeType: type } });
        if (abandoned.current) return;
        const text = (result?.text ?? "").trim();
        if (text) callbacks.current.onText(text);
        else callbacks.current.onProblem("silent");
      } catch (error) {
        if (abandoned.current) return;
        const status = (error as { status?: unknown } | null)?.status;
        callbacks.current.onProblem(
          status === 403 || status === 404 || status === 503 ? "unavailable" : "failed",
        );
      } finally {
        if (!abandoned.current) setPhase("idle");
      }
    };
    const began = Date.now();
    setElapsedMs(0);
    timer.current = setInterval(() => {
      const ms = Date.now() - began;
      setElapsedMs(ms);
      if (ms >= MAX_MS) stop();
    }, 250);
    rec.start();
    setPhase("recording");
  }, [phase, release, stop]);

  /** Drop whatever is in flight without delivering it. */
  const cancel = useCallback(() => {
    abandoned.current = true;
    stop();
    release();
    setPhase("idle");
  }, [release, stop]);

  useEffect(
    () => () => {
      abandoned.current = true;
      const r = recorder.current;
      if (r && r.state !== "inactive") r.stop();
      if (timer.current) clearInterval(timer.current);
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  return { phase, elapsedMs, start, stop, cancel };
}

export function formatVoiceElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

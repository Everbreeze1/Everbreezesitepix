import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Loader2, Mic, SendHorizontal, Square, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  formatVoiceElapsed,
  useVoiceRecorder,
  voiceProblemMessage,
} from "@/hooks/use-voice-recorder";
import {
  editTemplateWithAi,
  getTemplateAiStatus,
  type TemplateAiStatus,
} from "@/lib/template-ai.functions";
import {
  assembleBlocks,
  firstDifference,
  joinBlocks,
  nameImages,
  placePhotoSlots,
  splitBlocks,
  whatIsGone,
  type TemplateBlock,
} from "@/lib/template-blocks";
import { cn } from "@/lib/utils";

/**
 * "Change with AI": say how the template should be different, look at the
 * result, keep it or not.
 *
 * Nothing reaches the template until Keep is pressed. Until then the change is
 * held here, the page shows it with the new parts marked, and autosave has
 * nothing new to write.
 */

interface Turn {
  role: "user" | "assistant";
  text: string;
}

interface Proposal {
  blocks: TemplateBlock[];
  /** The first block that is not as it was, which is where to look. */
  at: number;
}

/** What the panel needs to know, whatever kind of template it is changing. */
export interface TemplateAi<P = unknown, S = unknown> {
  status: TemplateAiStatus | null;
  turns: Turn[];
  busy: boolean;
  error: string | null;
  proposal: P | null;
  /** What the proposal takes out, by name. */
  gone: string[];
  /** Resolves true when the request went through, so the box can be cleared. */
  send: (request: string) => Promise<boolean>;
  /** Resolves to the template as it then is, or null if it was not kept. */
  keep: () => Promise<S | null>;
  discard: () => void;
  /** Whether any change was kept since this template opened, for the way out. */
  keptAny: boolean;
  justKept: boolean;
  putBack: () => void;
}

interface Answer<P> {
  reply: string;
  used: number;
  limit: number | null;
  /** null when the answer was a question rather than a change. */
  change: { proposal: P; gone: string[] } | null;
}

/**
 * Asking, and holding the answer until the person keeps it or not.
 *
 * P is a proposed change. S is a copy of the whole template, good enough to
 * put back. `ask` works from the proposal on screen when there is one, so
 * "and make it shorter" means the version being looked at.
 */
export function useTemplateAiChat<P, S>({
  ask,
  read,
  apply,
  restore,
  isCurrent,
  undone,
  resetKey,
}: {
  ask: (request: string, history: Turn[], proposal: P | null) => Promise<Answer<P>>;
  read: () => S;
  /** Put the proposal in the editor; returns the template as it then is, or
   *  null when that failed and the proposal should stay up. */
  apply: (proposal: P) => S | null | Promise<S | null>;
  restore: (before: S) => void;
  isCurrent: (kept: S) => boolean;
  undone: string;
  /** Start over when this changes: another template is open now. */
  resetKey?: string;
}): TemplateAi<P, S> {
  const [status, setStatus] = useState<TemplateAiStatus | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [change, setChange] = useState<Answer<P>["change"]>(null);
  const [kept, setKept] = useState<{ before: S; after: S } | null>(null);
  const [keptAny, setKeptAny] = useState(false);
  const keeping = useRef(false);

  useEffect(() => {
    let live = true;
    getTemplateAiStatus()
      .then((s) => live && setStatus(s))
      // Includes an API that does not know this operation yet: no button.
      .catch(() => live && setStatus(null));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    setTurns([]);
    setError(null);
    setChange(null);
    setKept(null);
    setKeptAny(false);
  }, [resetKey]);

  async function send(request: string): Promise<boolean> {
    if (busy || keeping.current) return false;
    setBusy(true);
    setError(null);
    try {
      const res = await ask(request, turns.slice(-8), change?.proposal ?? null);
      setTurns((prev) => [
        ...prev,
        { role: "user", text: request },
        { role: "assistant", text: res.reply },
      ]);
      setStatus((prev) => prev && { ...prev, used: res.used, limit: res.limit });
      if (res.change) {
        setChange(res.change);
        setKept(null);
      }
      return true;
    } catch (e) {
      setError((e as Error)?.message || "That didn't work. Try again in a moment.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function keep(): Promise<S | null> {
    if (!change || keeping.current) return null;
    keeping.current = true;
    try {
      const before = read();
      const after = await apply(change.proposal);
      if (after === null) return null;
      setChange(null);
      setKept({ before, after });
      setKeptAny(true);
      return after;
    } finally {
      keeping.current = false;
    }
  }

  function discard() {
    if (keeping.current) return;
    setChange(null);
    setTurns((prev) => [...prev, { role: "assistant", text: undone }]);
  }

  function putBack() {
    if (!kept) return;
    restore(kept.before);
    setKept(null);
  }

  return {
    status,
    turns,
    busy,
    error,
    proposal: change?.proposal ?? null,
    gone: change?.gone ?? [],
    send,
    keep,
    discard,
    keptAny,
    // Only while nothing has been edited since, so it cannot lose later work.
    justKept: !!kept && isCurrent(kept.after),
    putBack,
  };
}

/** The document template editor's side of it. */
export function useTemplateAi({
  readHtml,
  applyHtml,
  currentHtml,
  name,
  trade,
  photoSlots,
  labelFor,
}: {
  /** The document as the editor holds it, which is always safe to render. */
  readHtml: () => string;
  /** Put a new document in the editor; returns it as the editor stored it. */
  applyHtml: (html: string) => string;
  currentHtml: string;
  name: string;
  trade?: string;
  photoSlots: Record<string, string>;
  labelFor: (token: string) => string;
}) {
  return useTemplateAiChat<Proposal, string>({
    ask: async (request, history, proposal) => {
      const original = readHtml();
      const current =
        proposal?.blocks ?? splitBlocks(original).map((html) => ({ html, changed: false }));
      const images = nameImages(current.map((b) => b.html));
      const { pieces, ...res } = await editTemplateWithAi({
        data: {
          request,
          name: name.trim().slice(0, 200) || undefined,
          trade,
          blocks: images.blocks,
          history,
        },
      });
      if (!pieces) return { ...res, change: null };
      const blocks = assembleBlocks(pieces, current, (html) =>
        placePhotoSlots(images.restore(html), photoSlots),
      );
      const gone = whatIsGone(original, joinBlocks(blocks), labelFor);
      return {
        ...res,
        change: {
          proposal: { blocks, at: firstDifference(splitBlocks(original), blocks) },
          gone: [...gone.sections, ...gone.fields],
        },
      };
    },
    read: readHtml,
    apply: (proposal) => applyHtml(joinBlocks(proposal.blocks)),
    restore: applyHtml,
    isCurrent: (after) => after === currentHtml,
    undone: "Undone. Your template is as it was.",
  });
}

export interface TemplateAiCopy {
  title: string;
  intro: string;
  examples: string[];
  working: string;
  /** Above Keep and Undo. */
  review: string;
  kept: string;
  placeholder: string;
}

const DOCUMENT_COPY: TemplateAiCopy = {
  title: "Change with AI",
  intro: "Say how you want this template to be different. You see the change before it is saved.",
  examples: [
    "Make this fit an HVAC job",
    "Add a table for labor and materials",
    "Make it shorter and simpler",
    "Add a customer signature section at the end",
  ],
  working: "Changing your template...",
  review: "New parts are marked green on the page. Nothing is saved yet.",
  kept: "Kept. This is your template now.",
  placeholder: "Take out the contract number and add a parts list",
};

export function TemplateAiPanel({
  ai,
  onClose,
  copy = DOCUMENT_COPY,
  className,
}: {
  ai: TemplateAi;
  onClose: () => void;
  copy?: TemplateAiCopy;
  className?: string;
}) {
  const [text, setText] = useState("");
  const [voiceProblem, setVoiceProblem] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const { status, turns, busy, error, proposal, gone } = ai;

  const onText = useCallback((words: string) => {
    setVoiceProblem(null);
    setText((prev) => (prev.trim() ? `${prev.trim()} ${words}` : words));
  }, []);
  const recorder = useVoiceRecorder({
    onText,
    onProblem: (p) => setVoiceProblem(voiceProblemMessage(p)),
  });
  const listening = recorder.phase === "recording";

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length, busy, proposal, error]);

  const limit = status?.limit ?? null;
  const usedUp = limit !== null && (status?.used ?? 0) >= limit;
  const canSend = !busy && !usedUp && recorder.phase === "idle" && !!text.trim();

  async function submit() {
    if (!canSend) return;
    if (await ai.send(text.trim())) setText("");
  }

  return (
    <aside
      className={cn(
        "flex w-80 shrink-0 flex-col border-l bg-card text-card-foreground lg:w-96",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2 border-b p-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">{copy.title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{copy.intro}</p>
        </div>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          onClick={onClose}
          aria-label={`Close ${copy.title}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {turns.length === 0 && !busy && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">For example</p>
            {copy.examples.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setText(example)}
                className="block w-full rounded-md border px-3 py-2 text-left text-sm text-foreground transition hover:border-primary/40 hover:bg-primary/5"
              >
                {example}
              </button>
            ))}
          </div>
        )}
        {turns.map((turn, i) => (
          <div
            key={i}
            className={cn(
              "w-fit max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm",
              turn.role === "user" ? "ml-auto bg-primary/10" : "bg-muted",
            )}
          >
            {turn.text}
          </div>
        ))}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {copy.working}
          </p>
        )}
        {error && (
          <p className="flex items-start gap-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </p>
        )}
        {!!proposal && !busy && (
          <div className="space-y-3 rounded-lg border border-primary/40 p-3">
            <p className="text-sm">{copy.review}</p>
            {gone.length > 0 && (
              <p className="text-sm">
                <span className="font-semibold">No longer in it:</span> {gone.join(", ")}
              </p>
            )}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void ai.keep()}>
                <Check className="mr-1 h-4 w-4" /> Keep
              </Button>
              <Button size="sm" variant="outline" onClick={ai.discard}>
                <Undo2 className="mr-1 h-4 w-4" /> Undo
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Not quite right? Ask for another change.
            </p>
          </div>
        )}
        {ai.justKept && !proposal && !busy && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Check className="h-4 w-4 text-emerald-600" /> {copy.kept}
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={ai.putBack}
            >
              Put it back
            </button>
          </p>
        )}
        <div ref={endRef} />
      </div>

      <div className="space-y-2 border-t p-4">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          maxLength={2000}
          rows={3}
          disabled={busy || usedUp}
          placeholder={proposal ? "Ask for another change" : copy.placeholder}
          aria-label="What should AI do?"
        />
        {listening && (
          <p className="text-xs text-destructive">
            Listening {formatVoiceElapsed(recorder.elapsedMs)}. Press the square when done.
          </p>
        )}
        {voiceProblem && <p className="text-xs text-muted-foreground">{voiceProblem}</p>}
        <div className="flex items-center gap-2">
          <p className="flex-1 text-xs text-muted-foreground">
            {usedUp
              ? "All changes for this month are used. They start over on the 1st."
              : limit !== null
                ? `${status?.used ?? 0} of ${limit} changes used this month`
                : null}
          </p>
          <Button
            type="button"
            size="icon"
            variant={listening ? "destructive" : "outline"}
            onClick={() => {
              setVoiceProblem(null);
              if (recorder.phase === "idle") void recorder.start();
              else if (listening) recorder.stop();
            }}
            disabled={
              busy || usedUp || recorder.phase === "starting" || recorder.phase === "transcribing"
            }
            aria-label={listening ? "Stop speaking" : "Speak your change"}
          >
            {recorder.phase === "transcribing" || recorder.phase === "starting" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : listening ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </Button>
          <Button
            type="button"
            size="icon"
            onClick={() => void submit()}
            disabled={!canSend}
            aria-label="Make this change"
          >
            <SendHorizontal className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </aside>
  );
}

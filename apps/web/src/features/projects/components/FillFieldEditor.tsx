import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { Loader2, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { FILL_FIELD_ATTR, FILL_FIELD_NAME } from "@/lib/tiptap-fill-field";
import {
  applyVoiceToFillField,
  fillFieldInputMode,
  fillFieldKind,
  fillFieldStoredText,
  nowForDocument,
  todayForDocument,
} from "@/lib/fill-field-input";
import {
  formatVoiceElapsed,
  useVoiceRecorder,
  voiceProblemMessage,
} from "@/hooks/use-voice-recorder";

/**
 * Tap a highlighted blank in a document, get a box to fill it in.
 *
 * A template's blanks (`[Customer name]`, `[Phone]`, `[Time]`) are empty
 * inline nodes inside the document's one contenteditable. With a mouse you
 * can just about click into one; on a tablet a tap lands beside it and the
 * keyboard never comes up, which is what Jon hit on a Service Call document.
 *
 * So a tap (or click) on a blank opens a small box anchored to it: the right
 * keyboard for what the blank asks for, a mic to say it instead, and Next to
 * go straight to the following blank. The value is written into the blank
 * itself, so the document still reads and prints as an ordinary document,
 * and the page's own autosave picks it up like any other edit.
 */

type Target = { pos: number; node: ProseMirrorNode };

/** Every blank's start position, in document order. */
function fieldStarts(doc: ProseMirrorNode): number[] {
  const out: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== FILL_FIELD_NAME) return true;
    out.push(pos);
    return false;
  });
  return out;
}

/** Where `node` is now, by identity: a stale position must not be written to. */
function locate(doc: ProseMirrorNode, target: Target): number | null {
  if (doc.nodeAt(target.pos) === target.node) return target.pos;
  let found: number | null = null;
  doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node === target.node) {
      found = pos;
      return false;
    }
    return true;
  });
  return found;
}

export function FillFieldEditor({ editor }: { editor: Editor | null }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  /** The value the blank held when the box opened: nothing is written if it is unchanged. */
  const original = useRef("");

  const label = target ? String(target.node.attrs.label ?? "") : "";
  const who = target ? String(target.node.attrs.who ?? "") : "";
  const isDate = target?.node.attrs.kind === "date";
  const kind = useMemo(() => (isDate ? "date" : fillFieldKind(label)), [isDate, label]);

  const open = useCallback(
    (pos: number) => {
      if (!editor) return;
      const node = editor.state.doc.nodeAt(pos);
      if (!node || node.type.name !== FILL_FIELD_NAME) return;
      original.current = node.textContent;
      setValue(node.textContent);
      setProblem(null);
      setTarget({ pos, node });
      const dom = editor.view.nodeDOM(pos);
      if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "center", behavior: "smooth" });
    },
    [editor],
  );

  // A tap or click on a blank opens its box.
  useEffect(() => {
    if (!editor) return;
    const root = editor.view.dom as HTMLElement;
    const onClick = (event: MouseEvent) => {
      if (!editor.isEditable) return;
      const el = (event.target as Element | null)?.closest?.(`span[${FILL_FIELD_ATTR}]`);
      if (!(el instanceof HTMLElement) || !root.contains(el)) return;
      let pos: number;
      try {
        pos = editor.view.posAtDOM(el, 0) - 1;
      } catch {
        return;
      }
      const node = editor.state.doc.nodeAt(pos);
      if (!node || node.type.name !== FILL_FIELD_NAME) return;
      // A drag that selected text reaching outside the blank is not a tap on it.
      // Nor is a ticked box or photo still selected from the click before.
      const { selection } = editor.state;
      const { from, to } = selection;
      const dragged = selection instanceof TextSelection && from !== to;
      if (dragged && (from < pos || to > pos + node.nodeSize)) return;
      open(pos);
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [editor, open]);

  /** Write the box's value into the blank. Returns where the blank now is. */
  const commit = useCallback((): number | null => {
    if (!editor || !target) return null;
    const { state } = editor;
    const at = locate(state.doc, target);
    if (at === null) return null;
    const next = fillFieldStoredText(value);
    if (next === fillFieldStoredText(original.current)) return at;
    const node = state.doc.nodeAt(at)!;
    const from = at + 1;
    const to = from + node.content.size;
    const tr = next
      ? state.tr.replaceWith(from, to, state.schema.text(next))
      : state.tr.delete(from, to);
    editor.view.dispatch(tr);
    return at;
  }, [editor, target, value]);

  const recorder = useVoiceRecorder({
    onText: (words) => {
      setProblem(null);
      setValue((current) => applyVoiceToFillField(current, words, kind));
    },
    onProblem: (p) => {
      setProblem(voiceProblemMessage(p));
      inputRef.current?.focus();
    },
  });
  const listening = recorder.phase === "recording" || recorder.phase === "starting";
  const transcribing = recorder.phase === "transcribing";

  const close = useCallback(() => {
    recorder.cancel();
    commit();
    setTarget(null);
  }, [commit, recorder]);

  const next = useCallback(() => {
    if (!editor) return;
    recorder.cancel();
    const at = commit();
    setTarget(null);
    if (at === null) return;
    const following = fieldStarts(editor.state.doc).find((p) => p > at);
    // After this render, so the box re-anchors to the next blank cleanly.
    if (following !== undefined) setTimeout(() => open(following), 0);
  }, [commit, editor, open, recorder]);

  const hasNext = useMemo(() => {
    if (!editor || !target) return false;
    return fieldStarts(editor.state.doc).some((p) => p > target.pos);
  }, [editor, target]);

  // Anchored to the blank's live box, read each time it is measured: the
  // page can scroll, and the blank's element is redrawn when it changes.
  const anchor = useRef({
    getBoundingClientRect: (): DOMRect => new DOMRect(),
  });
  anchor.current.getBoundingClientRect = () => {
    if (!editor || !target) return new DOMRect();
    const at = locate(editor.state.doc, target);
    const dom = at === null ? null : editor.view.nodeDOM(at);
    return dom instanceof HTMLElement ? dom.getBoundingClientRect() : new DOMRect();
  };

  const status = listening
    ? recorder.phase === "starting"
      ? "Starting the mic..."
      : `Listening ${formatVoiceElapsed(recorder.elapsedMs)}. Tap the square when done.`
    : transcribing
      ? "Writing down what you said..."
      : problem;

  const sharedInput = {
    value,
    placeholder: label || "Type here",
    inputMode: fillFieldInputMode(kind),
    "aria-label": label || "Fill in",
  } as const;

  return (
    <Popover open={target !== null} onOpenChange={(o) => (o ? undefined : close())}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        side="bottom"
        align="start"
        collisionPadding={12}
        className="w-[min(22rem,calc(100vw-1.5rem))] space-y-3 p-3"
        // Leave focus where the tap left it; pulling it back into the
        // document would bring the tablet keyboard straight back up.
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <div className="text-xs font-medium text-muted-foreground">
          {label || "Fill in"}
          {who ? ` · filled in by ${who}` : ""}
        </div>
        <div className="flex items-start gap-2">
          {kind === "long" ? (
            <Textarea
              {...sharedInput}
              ref={(el) => {
                inputRef.current = el;
              }}
              autoFocus
              rows={3}
              className="flex-1 text-base"
              onChange={(e) => setValue(e.target.value)}
            />
          ) : (
            <Input
              {...sharedInput}
              ref={(el) => {
                inputRef.current = el;
              }}
              autoFocus
              className="h-11 flex-1 text-base"
              enterKeyHint={hasNext ? "next" : "done"}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (hasNext) next();
                else close();
              }}
            />
          )}
          {/* On the right, where a right-handed thumb already is on a tablet. */}
          <button
            type="button"
            onClick={() => {
              setProblem(null);
              if (recorder.phase === "idle") void recorder.start();
              else if (recorder.phase === "recording") recorder.stop();
            }}
            disabled={transcribing || recorder.phase === "starting"}
            aria-label={listening ? "Stop and fill in" : `Speak ${label || "the answer"}`}
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border",
              "transition-colors",
              listening
                ? "border-destructive bg-destructive text-destructive-foreground"
                : "border-input bg-background text-primary hover:bg-accent",
              "disabled:opacity-60",
            )}
          >
            {transcribing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : listening ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </button>
        </div>
        {status ? (
          <p className={cn("text-xs", listening ? "text-destructive" : "text-muted-foreground")}>
            {status}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          {kind === "date" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setValue(todayForDocument())}
            >
              Today
            </Button>
          ) : kind === "time" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setValue(nowForDocument())}
            >
              Now
            </Button>
          ) : null}
          {value ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setValue("")}>
              Clear
            </Button>
          ) : null}
          <div className="flex-1" />
          <Button type="button" variant="outline" size="sm" onClick={close}>
            Done
          </Button>
          {hasNext ? (
            <Button type="button" size="sm" onClick={next}>
              Next
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

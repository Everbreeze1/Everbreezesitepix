import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, Mic, Sparkles, Square, Trash2 } from "lucide-react";
import { todayCalendarDate } from "@everlumen/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/hooks/use-confirm";
import {
  formatVoiceElapsed,
  useVoiceRecorder,
  voiceProblemMessage,
} from "@/hooks/use-voice-recorder";
import {
  draftTasksFromNote,
  getTemplateAiStatus,
  type DraftTask,
  type TemplateAiStatus,
} from "@/lib/template-ai.functions";

/**
 * "From a note": say everything that needs doing, get a draft task for each
 * piece of work, check them, add them.
 *
 * The AI never picks a person. Assigning sends an alert, so every draft starts
 * unassigned and somebody chooses. Nothing is saved until Add is pressed, and
 * the saving itself belongs to the tasks panel (`onAdd`).
 */

export interface NoteTask extends DraftTask {
  assigneeUserId: string | null;
}

const PRIORITIES: Array<{ value: DraftTask["priority"]; label: string }> = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

interface Props {
  /** Who this person may hand work to. */
  people: Array<{ id: string; name: string }>;
  /** Saves them all; resolves true when they were saved. */
  onAdd: (tasks: NoteTask[]) => Promise<boolean>;
}

export function TasksFromNoteButton(props: Props) {
  const [status, setStatus] = useState<TemplateAiStatus | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    getTemplateAiStatus()
      .then((s) => live && setStatus(s))
      // Includes an API that does not know this operation yet: no button.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!status?.available) return null;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-8 rounded-lg px-3 font-manrope text-xs font-bold"
      >
        <Sparkles className="mr-1.5 h-3.5 w-3.5" />
        From a note
      </Button>
      {open && (
        <TasksFromNoteDialog
          {...props}
          status={status}
          onUsed={(used, limit) => setStatus({ ...status, used, limit })}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function TasksFromNoteDialog({
  people,
  onAdd,
  status,
  onUsed,
  onClose,
}: Props & {
  status: TemplateAiStatus;
  onUsed: (used: number, limit: number | null) => void;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const [note, setNote] = useState("");
  const [drafts, setDrafts] = useState<Array<NoteTask & { key: number }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const onText = useCallback((words: string) => {
    setMessage(null);
    setNote((prev) => (prev.trim() ? `${prev.trim()} ${words}` : words));
  }, []);
  const recorder = useVoiceRecorder({
    onText,
    onProblem: (p) => setMessage(voiceProblemMessage(p)),
  });
  const listening = recorder.phase === "recording";
  const usedUp = status.limit !== null && status.used >= status.limit;

  async function sort() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await draftTasksFromNote({
        data: { note: note.trim(), today: todayCalendarDate() },
      });
      onUsed(res.used, res.limit);
      if (res.tasks.length) {
        setDrafts(res.tasks.map((t, key) => ({ ...t, key, assigneeUserId: null })));
      } else setMessage(res.reply);
    } catch (e) {
      setMessage((e as Error)?.message || "That didn't work. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const patch = (key: number, change: Partial<NoteTask>) =>
    setDrafts((prev) => prev && prev.map((d) => (d.key === key ? { ...d, ...change } : d)));

  const remove = (key: number) => {
    const left = (drafts ?? []).filter((d) => d.key !== key);
    // Removing the last one goes back to the note, which is still there.
    setDrafts(left.length ? left : null);
  };

  async function add() {
    if (!drafts) return;
    setBusy(true);
    const saved = await onAdd(
      drafts.map(({ key: _key, ...d }) => ({
        ...d,
        title: d.title.trim(),
        description: d.description?.trim() || null,
      })),
    );
    setBusy(false);
    if (saved) onClose();
  }

  async function close() {
    if (busy) return;
    if (drafts || note.trim()) {
      const ok = await confirm({
        title: drafts ? "Leave without adding these tasks?" : "Leave without using this note?",
        description: drafts ? "They are not saved yet." : "It is not saved.",
        confirmText: "Leave",
        variant: "destructive",
      });
      if (!ok) return;
    }
    onClose();
  }

  const count = drafts?.length ?? 0;
  return (
    <Dialog open onOpenChange={(o) => !o && void close()}>
      <DialogContent className="max-w-2xl gap-0 overflow-hidden rounded-3xl border-[0.8px] border-border p-0">
        <DialogHeader className="space-y-0 border-b border-border bg-muted/30 px-6 py-5 text-left">
          <DialogTitle className="font-display text-[26px] font-bold leading-[30px] text-foreground">
            {drafts ? "Check your tasks" : "Tasks from a note"}
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-sm">
            {drafts
              ? "Change anything, and choose who gets each one. Nothing is saved yet."
              : "Say or type everything that needs doing. You get a task for each thing."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-6 py-5">
          {drafts ? (
            drafts.map((d, i) => (
              <div key={d.key} className="space-y-2 rounded-2xl border border-border p-3">
                <div className="flex items-center gap-2">
                  <Input
                    value={d.title}
                    onChange={(e) => patch(d.key, { title: e.target.value })}
                    maxLength={200}
                    className="h-10 rounded-xl text-sm font-semibold"
                    aria-label={`Task ${i + 1}`}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                    disabled={busy}
                    onClick={() => remove(d.key)}
                    aria-label={`Remove ${d.title || `task ${i + 1}`}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {d.description !== null && (
                  <Textarea
                    value={d.description}
                    onChange={(e) => patch(d.key, { description: e.target.value })}
                    rows={2}
                    className="min-h-0 rounded-xl text-sm"
                    aria-label={`Details for task ${i + 1}`}
                  />
                )}
                <div className="grid gap-2 sm:grid-cols-3">
                  <Select
                    value={d.assigneeUserId ?? "__none__"}
                    onValueChange={(v) =>
                      patch(d.key, { assigneeUserId: v === "__none__" ? null : v })
                    }
                  >
                    <SelectTrigger
                      className="h-10 rounded-xl"
                      aria-label={`Who gets task ${i + 1}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Unassigned</SelectItem>
                      {people.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="date"
                    value={d.due_date ?? ""}
                    onChange={(e) => patch(d.key, { due_date: e.target.value || null })}
                    className="h-10 rounded-xl text-sm"
                    aria-label={`Due date for task ${i + 1}`}
                  />
                  <Select
                    value={d.priority}
                    onValueChange={(v) => patch(d.key, { priority: v as DraftTask["priority"] })}
                  >
                    <SelectTrigger
                      className="h-10 rounded-xl"
                      aria-label={`Priority for task ${i + 1}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))
          ) : (
            <>
              <Textarea
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setMessage(null);
                }}
                maxLength={4000}
                rows={6}
                autoFocus
                disabled={busy || usedUp}
                placeholder="The attic insulation failed, the blower belt is worn, and the condensate drain is clogged. Drain has to be done by Friday."
                className="rounded-xl text-sm"
                aria-label="Your note"
              />
              <Button
                type="button"
                variant={listening ? "destructive" : "outline"}
                disabled={
                  busy ||
                  usedUp ||
                  recorder.phase === "starting" ||
                  recorder.phase === "transcribing"
                }
                onClick={() => {
                  setMessage(null);
                  if (listening) recorder.stop();
                  else void recorder.start();
                }}
              >
                {listening ? (
                  <Square className="mr-2 h-4 w-4 fill-current" />
                ) : recorder.phase === "idle" ? (
                  <Mic className="mr-2 h-4 w-4" />
                ) : (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                {listening
                  ? `Stop (${formatVoiceElapsed(recorder.elapsedMs)})`
                  : recorder.phase === "transcribing"
                    ? "Writing it down..."
                    : "Speak"}
              </Button>
            </>
          )}
          {message && (
            <p role="status" className="flex items-start gap-2 text-sm text-foreground">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /> {message}
            </p>
          )}
        </div>

        <DialogFooter className="items-center gap-2 border-t border-border px-6 py-4 sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {drafts
              ? drafts.some((d) => d.assigneeUserId)
                ? "People you choose are alerted when you add the tasks."
                : ""
              : usedUp
                ? "All AI changes for this month are used. They start over on the 1st."
                : status.limit !== null
                  ? `${status.used} of ${status.limit} AI changes used this month`
                  : ""}
          </p>
          <div className="flex gap-2">
            {drafts ? (
              <>
                <Button variant="outline" disabled={busy} onClick={() => setDrafts(null)}>
                  Back to the note
                </Button>
                <Button
                  disabled={busy || drafts.some((d) => !d.title.trim())}
                  onClick={() => void add()}
                >
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {count === 1 ? "Add task" : `Add ${count} tasks`}
                </Button>
              </>
            ) : (
              <Button
                disabled={busy || usedUp || recorder.phase !== "idle" || !note.trim()}
                onClick={() => void sort()}
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {busy ? "Sorting your note..." : "Make tasks"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

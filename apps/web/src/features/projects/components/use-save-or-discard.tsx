import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { saveQuestion, type NewKind } from "@everlumen/shared";
import { keepNewReport, newReportKind } from "@/features/projects/utils/new-report";

/**
 * "Save this report?" on the way out of one that was just made, and "Save your
 * changes?" on the way out of an older one that was changed.
 *
 * `shouldStay` is for a router blocker: it opens the question and resolves true
 * when the person is staying. Neither answer leaves the page until its write
 * has landed, so a failed save or a failed discard keeps them where they are.
 */
export function useSaveOrDiscard({
  reportId,
  save,
  discard,
  revert,
  accept,
}: {
  reportId: string;
  /** Write anything still waiting. False when it did not land. */
  save: () => Promise<boolean>;
  /** Delete the one just made. */
  discard: () => Promise<void>;
  /** Put an older one back to how it was. */
  revert: () => Promise<void>;
  /** What is there now is kept: Discard goes back to here from now on. */
  accept: () => void;
}): {
  undecided: boolean;
  /** What was just made here, or null for an older one. */
  made: NewKind | null;
  keep: () => void;
  shouldStay: () => Promise<boolean>;
  dialog: ReactNode;
} {
  const [made, setMade] = useState<NewKind | null>(() => newReportKind(reportId));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"save" | "discard" | null>(null);
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  const answer = useRef<((stay: boolean) => void) | null>(null);

  useEffect(() => setMade(newReportKind(reportId)), [reportId]);

  const settle = useCallback((stay: boolean) => {
    answer.current?.(stay);
    answer.current = null;
    setOpen(false);
    setBusy(null);
  }, []);

  const keep = useCallback(() => {
    keepNewReport(reportId);
    setMade(null);
    acceptRef.current();
  }, [reportId]);

  const shouldStay = useCallback(() => {
    // Pressing Back again while being asked: the first press is answered "stay".
    answer.current?.(true);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);

  async function onSave() {
    setBusy("save");
    const saved = await save().catch(() => false);
    if (!saved) return settle(true);
    keep();
    toast.success(savedMessage(made));
    settle(false);
  }

  async function onDiscard() {
    setBusy("discard");
    try {
      await (made ? discard() : revert());
    } catch (e: any) {
      toast.error(made ? `Couldn't discard the ${made}` : "Couldn't discard your changes", {
        description: e?.message,
      });
      return settle(true);
    }
    keep();
    toast.success(made ? `${capital(made)} discarded` : "Changes discarded");
    settle(false);
  }

  const words = saveQuestion(made);
  const dialog = (
    <AlertDialog open={open} onOpenChange={(v) => !v && !busy && settle(true)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{words.title}</AlertDialogTitle>
          <AlertDialogDescription>{words.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={!!busy}>Keep editing</AlertDialogCancel>
          <Button variant="outline" disabled={!!busy} onClick={() => void onDiscard()}>
            {busy === "discard" ? "Discarding…" : words.discard}
          </Button>
          <Button disabled={!!busy} onClick={() => void onSave()}>
            {busy === "save" ? "Saving…" : words.save}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { undecided: made !== null, made, keep, shouldStay, dialog };
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

/** What the Save button and the question both say once it is stored. */
export function savedMessage(made: NewKind | null): string {
  return made ? `${capital(made)} saved` : "Changes saved";
}

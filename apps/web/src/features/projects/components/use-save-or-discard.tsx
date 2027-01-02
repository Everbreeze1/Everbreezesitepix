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
import { isNewReport, keepNewReport } from "@/features/projects/utils/new-report";

/**
 * "Save this report?" on the way out of one that was just made.
 *
 * `shouldStay` is for a router blocker: it opens the question and resolves true
 * when the person is staying. Neither answer leaves the page until its write
 * has landed, so a failed save or a failed discard keeps them where they are.
 */
export function useSaveOrDiscard({
  reportId,
  save,
  discard,
}: {
  reportId: string;
  /** Write anything still waiting. False when it did not land. */
  save: () => Promise<boolean>;
  discard: () => Promise<void>;
}): {
  undecided: boolean;
  keep: () => void;
  shouldStay: () => Promise<boolean>;
  dialog: ReactNode;
} {
  const [undecided, setUndecided] = useState(() => isNewReport(reportId));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"save" | "discard" | null>(null);
  const answer = useRef<((stay: boolean) => void) | null>(null);

  useEffect(() => setUndecided(isNewReport(reportId)), [reportId]);

  const settle = useCallback((stay: boolean) => {
    answer.current?.(stay);
    answer.current = null;
    setOpen(false);
    setBusy(null);
  }, []);

  const keep = useCallback(() => {
    keepNewReport(reportId);
    setUndecided(false);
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
    toast.success("Report saved");
    settle(false);
  }

  async function onDiscard() {
    setBusy("discard");
    try {
      await discard();
    } catch (e: any) {
      toast.error("Couldn't discard the report", { description: e?.message });
      return settle(true);
    }
    keep();
    toast.success("Report discarded");
    settle(false);
  }

  const dialog = (
    <AlertDialog open={open} onOpenChange={(v) => !v && !busy && settle(true)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Save this report?</AlertDialogTitle>
          <AlertDialogDescription>
            Save keeps it in this project&apos;s Reports. Discard deletes it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={!!busy}>Keep editing</AlertDialogCancel>
          <Button variant="outline" disabled={!!busy} onClick={() => void onDiscard()}>
            {busy === "discard" ? "Discarding…" : "Discard"}
          </Button>
          <Button disabled={!!busy} onClick={() => void onSave()}>
            {busy === "save" ? "Saving…" : "Save report"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { undecided, keep, shouldStay, dialog };
}

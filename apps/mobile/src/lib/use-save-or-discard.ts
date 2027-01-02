import { useEffect, useRef, useState } from "react";
import { Alert, Keyboard } from "react-native";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useQueryClient } from "@tanstack/react-query";
import { saveQuestion } from "@everlumen/shared";
import { deletePage } from "@/api/pages";
import { deleteReport } from "@/api/reports";
import {
  claimNewReport,
  isNewReport,
  keepNewReport,
  newReportKind,
  releaseNewReport,
} from "@/lib/new-reports";

/**
 * "Save this report?" when leaving one that was just made, and "Save your
 * changes?" when leaving an older one that was changed, by the back arrow, a
 * swipe or Android's Back. `usePreventRemove` rather than a `beforeRemove`
 * listener, because only it holds the native back arrow and swipe.
 */
export function useSaveOrDiscard({
  kind,
  id,
  onDiscarded,
  changed = false,
  revert,
}: {
  kind: "page" | "report";
  id: string | undefined;
  /** Runs before the screen goes, so it can drop any write still waiting. */
  onDiscarded?: () => void;
  /** Something here differs from how it was opened, or last saved by hand. */
  changed?: boolean;
  /** Put it back to how it was. */
  revert?: () => Promise<void>;
}): {
  /** Keep what is there now and leave, without being asked. */
  leaveSaved: (go: () => void) => void;
} {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const [asks, setAsks] = useState(false);
  const saved = useRef(false);

  useEffect(() => {
    if (!id) return;
    const screen = Symbol(id);
    setAsks(claimNewReport(id, screen));
    return () => releaseNewReport(id, screen);
  }, [id]);

  usePreventRemove(asks || changed, ({ data }) => {
    const leave = () => navigation.dispatch(data.action);
    if (!id || saved.current) return leave();
    // Saved with the button, shared or deleted since it opened.
    const isNew = isNewReport(id);
    // A new report's editor, over the reader that asks about the whole report.
    if (isNew ? !asks : !changed) return leave();

    // Ends any typing first, so a field that saves when it is left has done so.
    Keyboard.dismiss();

    const made = isNew ? newReportKind(id) : null;
    const words = saveQuestion(made);

    const discard = async () => {
      try {
        if (!made) await revert?.();
        else if (kind === "page") await deletePage(id);
        else await deleteReport(id);
      } catch (error) {
        Alert.alert(
          made ? `Could not discard the ${made}` : "Could not discard your changes",
          error instanceof Error ? error.message : undefined,
        );
        return;
      }
      keepNewReport(id);
      onDiscarded?.();
      for (const key of [
        "all-reports",
        "project-reports",
        "project-report-pages",
        "document-tree",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      leave();
    };

    Alert.alert(words.title, words.body, [
      { text: "Keep editing", style: "cancel" },
      { text: words.discard, style: "destructive", onPress: () => void discard() },
      {
        text: words.save,
        onPress: () => {
          keepNewReport(id);
          leave();
        },
      },
    ]);
  });

  return {
    leaveSaved: (go) => {
      saved.current = true;
      if (id) keepNewReport(id);
      go();
    },
  };
}

import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useQueryClient } from "@tanstack/react-query";
import { deletePage } from "@/api/pages";
import { deleteReport } from "@/api/reports";
import { claimNewReport, isNewReport, keepNewReport, releaseNewReport } from "@/lib/new-reports";

/**
 * "Save this report?" when leaving one that was just made, by the back arrow,
 * a swipe or Android's Back. `usePreventRemove` rather than a `beforeRemove`
 * listener, because only it holds the native back arrow and swipe.
 */
export function useSaveOrDiscard({
  kind,
  id,
  onDiscarded,
}: {
  kind: "page" | "report";
  id: string | undefined;
  /** Runs before the screen goes, so it can drop any write still waiting. */
  onDiscarded?: () => void;
}): void {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const [asks, setAsks] = useState(false);

  useEffect(() => {
    if (!id) return;
    const screen = Symbol(id);
    setAsks(claimNewReport(id, screen));
    return () => releaseNewReport(id, screen);
  }, [id]);

  usePreventRemove(asks, ({ data }) => {
    const leave = () => navigation.dispatch(data.action);
    // Saved with the button, shared or deleted since it opened.
    if (!id || !isNewReport(id)) return leave();

    const discard = async () => {
      try {
        if (kind === "page") await deletePage(id);
        else await deleteReport(id);
      } catch (error) {
        Alert.alert(
          "Could not discard the report",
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

    Alert.alert(
      "Save this report?",
      "Save keeps it in this project's Reports. Discard deletes it.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => void discard() },
        {
          text: "Save",
          onPress: () => {
            keepNewReport(id);
            leave();
          },
        },
      ],
    );
  });
}

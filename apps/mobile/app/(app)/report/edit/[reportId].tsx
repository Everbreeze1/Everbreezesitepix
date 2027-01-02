import { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { ReportUndo } from "@everlumen/shared";
import { FormattingDock } from "@/components/FormattingDock";
import { ReportEditor } from "@/components/ReportEditor";
import { keepNewReport } from "@/lib/new-reports";
import { supabase } from "@/lib/supabase";
import { useSaveOrDiscard } from "@/lib/use-save-or-discard";
import { HIT_TARGET, spacing } from "@/theme";
import { Text } from "@/ui";

/**
 * The report builder, full screen, opened from a report's Edit button.
 *
 * Everything saves as it goes, so Save only closes, and leaving any other way
 * asks whether to keep the changes. On the way out the
 * report and its sections are read again, because the editor keeps its
 * sections in local state and the reader it returns to should show what was
 * just written rather than what was there before.
 */
export default function EditReportScreen() {
  const { reportId, projectId } = useLocalSearchParams<{
    reportId: string;
    projectId?: string;
  }>();
  const queryClient = useQueryClient();

  useEffect(
    () => () => {
      if (!reportId) return;
      void queryClient.invalidateQueries({ queryKey: ["report", reportId] });
      void queryClient.invalidateQueries({ queryKey: ["report-sections", reportId] });
      void queryClient.invalidateQueries({ queryKey: ["report-photo-urls", reportId] });
    },
    [queryClient, reportId],
  );

  /** What this visit has changed, so leaving can offer to put it back. */
  const [changed, setChanged] = useState(false);
  const undoRef = useRef<ReportUndo | null>(null);
  undoRef.current ??= new ReportUndo(() => setChanged(undoRef.current!.changed));
  const undo = undoRef.current;

  const { leaveSaved } = useSaveOrDiscard({
    kind: "report",
    id: reportId,
    changed,
    revert: () => undo.revert(supabase, reportId),
    onDiscarded: () => {
      undo.stopped = true;
    },
  });

  const close = () => {
    if (router.canGoBack()) router.back();
    else if (reportId) router.replace({ pathname: "/report/[reportId]", params: { reportId } });
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: "Edit report",
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save and close"
              onPress={() => {
                // A field saves when it is left.
                Keyboard.dismiss();
                leaveSaved(close);
              }}
              hitSlop={8}
              style={({ pressed }) => ({
                minHeight: HIT_TARGET - 8,
                paddingHorizontal: spacing.sm,
                justifyContent: "center",
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <Text variant="bodyStrong" tone="primary">
                Save
              </Text>
            </Pressable>
          ),
        }}
      />
      {reportId ? (
        <FormattingDock>
          <ReportEditor
            reportId={reportId}
            projectId={projectId ?? null}
            undo={undo}
            onDeleted={() => {
              keepNewReport(reportId);
              undo.stopped = true;
              undo.accept();
              /*
               * Deleted from inside the editor. One step back: the reader under
               * this screen reads the row again, finds it gone and closes itself.
               */
              leaveSaved(() => {
                if (router.canGoBack()) router.back();
              });
            }}
          />
        </FormattingDock>
      ) : null}
    </>
  );
}

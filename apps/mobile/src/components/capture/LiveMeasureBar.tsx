import { Pressable, StyleSheet, Text, View } from "react-native";
import type { LiveMeasureState } from "@/lib/live-measure";
import { HIT_TARGET, radius, spacing, useTheme } from "@/theme";
import { Icon } from "@/ui";
import { Plus, RotateCcw } from "@/ui/icons";

/** One line on what to do next, or what is in the way of measuring. */
export function liveMeasureHint({ state, pending, count }: LiveMeasureState): string {
  switch (state) {
    case "starting":
      return "Move the phone slowly to get started";
    case "failed":
      return "The measuring camera did not start. Pick another mode, then Measure again";
    case "moving":
      return "Slow down a little";
    case "dim":
      return "Needs more light, or something with more detail in view";
    case "tooFar":
      return "Move closer. It measures up to about 15 feet away";
    case "noReading":
      return "No reading here. Glass, mirrors and shiny metal are hard to measure";
    case "ready":
      if (pending) return "Point the dot at the other side and tap Add point";
      return count > 0
        ? "Take the photo to keep it, or measure something else"
        : "Drag from one side to the other, or point the dot and tap Add point";
  }
}

/**
 * The live Measure camera's words and buttons, above the mode bar. The numbers
 * themselves are drawn on the picture by the native view.
 */
export function LiveMeasureBar({
  state,
  onAddPoint,
  onUndo,
}: {
  state: LiveMeasureState;
  onAddPoint: () => void;
  onUndo: () => void;
}) {
  const theme = useTheme();
  const canAdd = state.state === "ready";
  const canUndo = state.pending || state.count > 0;
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Text style={styles.hint} accessibilityLiveRegion="polite">
        {liveMeasureHint(state)}
      </Text>
      <View style={styles.row} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Undo last point or measurement"
          accessibilityState={{ disabled: !canUndo }}
          disabled={!canUndo}
          onPress={onUndo}
          style={[styles.button, !canUndo && styles.off]}
        >
          <Icon icon={RotateCcw} size="sm" color="#ffffff" />
          <Text style={styles.label}>Undo</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Marks the spot under the dot in the middle of the picture"
          accessibilityState={{ disabled: !canAdd }}
          disabled={!canAdd}
          onPress={onAddPoint}
          style={[styles.button, { backgroundColor: theme.colors.primary }, !canAdd && styles.off]}
        >
          <Icon icon={Plus} size="sm" color="#ffffff" />
          <Text style={styles.label}>Add point</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", alignItems: "center", gap: spacing.sm },
  hint: {
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    textAlign: "center",
    backgroundColor: "rgba(10, 8, 6, 0.72)",
    borderRadius: radius.lg,
    overflow: "hidden",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  row: { flexDirection: "row", gap: spacing.sm },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: HIT_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: "rgba(10, 8, 6, 0.72)",
  },
  off: { opacity: 0.45 },
  label: { color: "#ffffff", fontSize: 15, fontWeight: "700" },
});

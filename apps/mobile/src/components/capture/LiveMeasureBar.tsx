import { Pressable, StyleSheet, Text, View } from "react-native";
import { MEASURE_IS_ESTIMATE, type LiveMeasureState } from "@/lib/live-measure";
import { radius, spacing, useTheme } from "@/theme";
import { Icon } from "@/ui";
import { Plus, RotateCcw } from "@/ui/icons";

/** Android sizes can be inches out, so this stays up while there are any. */
const ESTIMATE_HINT = "Estimates only. Check with a tape measure";

/**
 * A few words on what to do next, or what is in the way of measuring. Null once
 * a measurement is down and nothing is wrong: the picture is what matters then.
 */
export function liveMeasureHint({ state, pending, count }: LiveMeasureState): string | null {
  switch (state) {
    case "starting":
      return "Move the phone slowly to start";
    case "failed":
      return "The measuring camera did not start. Pick another mode, then Measure again";
    case "moving":
      return "Slow down a little";
    case "dim":
      return "Needs more light";
    case "tooFar":
      return "Move closer";
    case "noReading":
      return "Can't read this surface. Try next to it";
    case "ready":
      if (pending) return "Now the other side, then tap +";
      if (count > 0) return MEASURE_IS_ESTIMATE ? ESTIMATE_HINT : null;
      return "Point at one side and tap +, or drag across";
  }
}

/**
 * The live Measure camera's controls: undo, add a point, take the photo. The
 * same three places as Apple's Measure, with nothing else on the picture. The
 * numbers themselves are drawn on it by the native view.
 */
export function LiveMeasureBar({
  state,
  shutterReady,
  onAddPoint,
  onUndo,
  onShoot,
}: {
  state: LiveMeasureState;
  shutterReady: boolean;
  onAddPoint: () => void;
  onUndo: () => void;
  onShoot: () => void;
}) {
  const theme = useTheme();
  const canAdd = state.state === "ready";
  const canUndo = state.pending || state.count > 0;
  const hint = liveMeasureHint(state);
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      {hint ? (
        <Text style={styles.hint} accessibilityLiveRegion="polite" pointerEvents="none">
          {hint}
        </Text>
      ) : null}
      <View style={styles.row} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Undo last point or measurement"
          accessibilityState={{ disabled: !canUndo }}
          disabled={!canUndo}
          onPress={onUndo}
          style={[styles.side, styles.undo, !canUndo && styles.hidden]}
        >
          <Icon icon={RotateCcw} size="md" color="#ffffff" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add point"
          accessibilityHint="Marks the spot under the dot in the middle of the picture"
          accessibilityState={{ disabled: !canAdd }}
          disabled={!canAdd}
          onPress={onAddPoint}
          style={[styles.add, { backgroundColor: theme.colors.primary }, !canAdd && styles.off]}
        >
          <Icon icon={Plus} size="lg" color="#ffffff" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Take photo"
          accessibilityHint="Takes the photo with its measurements on it"
          accessibilityState={{ disabled: !shutterReady }}
          disabled={!shutterReady}
          onPress={onShoot}
          style={[styles.side, styles.shutter, !shutterReady && styles.off]}
        >
          <View style={styles.shutterInner} />
        </Pressable>
      </View>
    </View>
  );
}

const SIDE = 60;

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch", alignItems: "center", gap: spacing.lg },
  hint: {
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    textAlign: "center",
    backgroundColor: "rgba(10, 8, 6, 0.6)",
    borderRadius: radius.lg,
    overflow: "hidden",
    paddingHorizontal: spacing.lg,
    paddingVertical: 6,
  },
  row: {
    width: "100%",
    maxWidth: 420,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
  },
  side: {
    width: SIDE,
    height: SIDE,
    borderRadius: SIDE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  undo: { backgroundColor: "rgba(24, 20, 16, 0.6)" },
  /* Keeps its place, so the other two do not jump when it appears. */
  hidden: { opacity: 0 },
  off: { opacity: 0.45 },
  add: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  shutter: { borderWidth: 5, borderColor: "rgba(24, 20, 16, 0.6)", backgroundColor: "#ffffff" },
  shutterInner: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#ffffff" },
});

import { StyleSheet, Text, View } from "react-native";
import Animated, {
  SensorType,
  useAnimatedSensor,
  useAnimatedStyle,
  useDerivedValue,
} from "react-native-reanimated";
import { readLevel } from "@/lib/camera-level";

/**
 * The camera's level: a short bar that stays parallel to the real horizon and
 * turns green when the phone is square to it.
 *
 * Web reads `deviceorientation.gamma`. The phone reads gravity through
 * Reanimated's sensor hook, which is already in the app, so no sensor package
 * was added for it. The whole thing runs on the UI thread: a level that lags a
 * frame behind the hand holding it is worse than none.
 *
 * The maths is in `readLevel`, which gives the same answer whichever way round
 * the platform signs gravity. Pointed almost straight down there is no horizon,
 * so the bar goes grey and straight, and green once the phone is truly flat.
 */
export function LevelIndicator({ size = 56 }: { size?: number }) {
  const sensor = useAnimatedSensor(SensorType.GRAVITY, { interval: 50 });

  const reading = useDerivedValue(() => {
    const { x, y, z } = sensor.sensor.value;
    return readLevel(x, y, z);
  });

  const barStyle = useAnimatedStyle(() => {
    const { angle, level, flat } = reading.value;
    return {
      transform: [{ rotate: `${angle}deg` }],
      backgroundColor: level ? "#34d399" : flat ? "rgba(255,255,255,0.7)" : "#fbbf24",
    };
  });

  if (!sensor.isAvailable) {
    return (
      <View
        style={[styles.box, { width: size, height: size }]}
        accessibilityLabel="Level not available"
      >
        <Text style={styles.off}>LVL</Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.box, { width: size, height: size }]}
      accessibilityLabel="Level indicator"
      pointerEvents="none"
    >
      <View style={[styles.reference, { width: size * 0.62 }]} />
      <Animated.View style={[styles.bar, { width: size * 0.62 }, barStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  /* Web's rounded square beside the shutter, translucent over the live view. */
  box: {
    borderRadius: 16,
    backgroundColor: "rgba(24, 20, 16, 0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  reference: {
    position: "absolute",
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  bar: { position: "absolute", height: 3, borderRadius: 1.5 },
  off: { color: "rgba(255,255,255,0.55)", fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
});

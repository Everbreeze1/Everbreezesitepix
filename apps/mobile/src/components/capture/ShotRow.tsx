import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { spacing } from "@/theme";

/**
 * The measurements and scans just taken, newest first, along the bottom of the
 * camera. Each is saved already; a tap opens it for its size, note and tags.
 */
export function ShotRow({
  shots,
  onOpen,
}: {
  shots: { id: string; source: string; thumb?: string; scan: boolean; failed?: boolean }[];
  onOpen: (id: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      style={styles.row}
      contentContainerStyle={styles.content}
      showsHorizontalScrollIndicator={false}
    >
      {shots.map((shot) => (
        <Pressable
          key={shot.id}
          accessibilityRole="button"
          accessibilityLabel={`${shot.scan ? "Scan" : "Measurement"}, ${
            shot.failed ? "not saved on this device yet. Open it to try again" : "saved. Open it"
          }`}
          onPress={() => onOpen(shot.id)}
        >
          <Image
            source={{ uri: shot.thumb ?? shot.source }}
            style={styles.thumb}
            allowDownscaling
            transition={0}
          />
          {shot.failed ? (
            <View style={styles.failed} pointerEvents="none">
              <Text style={styles.failedText}>!</Text>
            </View>
          ) : null}
        </Pressable>
      ))}
    </ScrollView>
  );
}

const SIZE = 56;

const styles = StyleSheet.create({
  row: { alignSelf: "stretch", flexGrow: 0, flexShrink: 0, height: SIZE },
  content: { gap: spacing.sm },
  thumb: {
    width: SIZE,
    height: SIZE,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.85)",
    backgroundColor: "#222",
  },
  failed: {
    position: "absolute",
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(180,35,24,0.95)",
  },
  failedText: { color: "#fff", fontSize: 12, fontWeight: "800" },
});

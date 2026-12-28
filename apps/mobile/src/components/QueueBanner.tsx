import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { queueDetail, queueTitle } from "@/offline/queue-words";
import { useQueue } from "@/offline/use-queue";
import { radius, spacing, useTheme } from "@/theme";
import { ChevronRight, CloudUpload, TriangleAlert } from "@/ui/icons";
import { Icon, Text } from "@/ui";

/**
 * Standing indicator that work is still on the phone.
 *
 * Deliberately not a toast. A toast is gone in three seconds, and the thing it
 * would be reporting can outlive a whole drive back from site. Until the queue
 * is empty the user should be able to look at any screen and see that their
 * photos have not been delivered yet, and tap through to find out why.
 *
 * The icon and chevron are the part that changed. This was two lines of text on
 * a coloured block, which reads as a notice rather than a control, so nobody
 * tapped it. A cloud on the left says what it is about and a chevron on the
 * right says it goes somewhere.
 *
 * The words come from `queueTitle`, which names what is actually waiting:
 * photos, videos, or a walkthrough's summary. It used to say "3 changes" for
 * three photos, which nobody read as their pictures (Aj, 2026-12-28). "Change"
 * is kept for edits, since the outbox carries those too.
 */
export function QueueBanner() {
  const queue = useQueue();
  const { pending, sending, failed, outstanding } = queue;
  const theme = useTheme();

  if (outstanding === 0) return null;

  const hasFailures = failed > 0;
  const waiting = pending + sending;

  /*
   * Both fills are palette colours with a matching foreground token, so the
   * text colour is not a judgement call: amber takes the dark ink, red takes
   * the light one, and dark mode does not change either.
   */
  const ink = hasFailures ? theme.colors.destructiveForeground : theme.colors.safetyForeground;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        hasFailures
          ? `${failed} uploads need attention. Opens the upload queue.`
          : `${queueTitle(queue)}. Opens the upload queue.`
      }
      onPress={() => router.push("/queue")}
      style={({ pressed }) => [
        styles.root,
        {
          backgroundColor: hasFailures ? theme.colors.destructive : theme.colors.safety,
          borderColor: theme.colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Icon icon={hasFailures ? TriangleAlert : CloudUpload} size="md" color={ink} />

      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" style={{ color: ink }}>
          {hasFailures
            ? `${failed} upload${failed === 1 ? " needs" : "s need"} attention`
            : queueTitle(queue)}
        </Text>
        <Text variant="caption" style={{ color: ink, opacity: 0.85 }}>
          {hasFailures && waiting > 0
            ? `${waiting} still queued. Tap to review.`
            : hasFailures
              ? "Tap to retry or discard."
              : queueDetail(queue)}
        </Text>
      </View>

      <Icon icon={ChevronRight} size="md" color={ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});

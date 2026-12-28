import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, spacing, useLayout, useTheme } from "@/theme";
import { Button, Card, Icon, Text, type LucideIcon } from "@/ui";
import { Camera, Mic, Sparkles, Video } from "@/ui/icons";

const STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Mic, title: "Walk and talk", body: "Record the site and say what you see." },
  { icon: Camera, title: "Snap photos as you go", body: "They save to this project too." },
  {
    icon: Sparkles,
    title: "Get the video and an AI Summary",
    body: "A write-up from your words and photos.",
  },
];

/**
 * A project's Walkthroughs page before anything has been recorded.
 *
 * Its own layout rather than the shared `EmptyState`, because this is the
 * page's whole content and not a note inside a list: it fills the space under
 * the header, sits in the middle of it, and shows what a walkthrough is as
 * three short steps instead of one long sentence.
 *
 * On its side the two halves go next to each other, with the record button on
 * the right where the other capture buttons are.
 */
export function WalkthroughsEmpty({ onRecord }: { onRecord: () => void }) {
  const theme = useTheme();
  const { spread } = useLayout();
  const insets = useSafeAreaInsets();

  const half = spread ? ({ flex: 1, maxWidth: 480 } as const) : ({ width: "100%" } as const);

  const intro = (
    <View style={{ alignItems: "center", gap: spacing.md }}>
      <View
        style={{
          width: 88,
          height: 88,
          borderRadius: radius.pill,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.accent,
        }}
      >
        <Icon icon={Video} size="xxl" color={theme.colors.accentForeground} />
      </View>
      <Text variant="title" align="center">
        No walkthroughs yet
      </Text>
      <Text variant="body" tone="muted" align="center">
        Walk the site once and leave with the report.
      </Text>
    </View>
  );

  const steps = (
    <Card style={{ gap: spacing.lg }}>
      {STEPS.map((step) => (
        <View
          key={step.title}
          style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
        >
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: radius.md,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.secondary,
            }}
          >
            <Icon icon={step.icon} size="md" tone="primary" />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">{step.title}</Text>
            <Text variant="caption" tone="muted">
              {step.body}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );

  const record = (
    <Button
      label="Record walkthrough"
      icon={Video}
      size="lg"
      fullWidth
      accessibilityHint="Starts recording a walkthrough of this site"
      onPress={onRecord}
    />
  );

  return (
    <View
      style={{
        flexGrow: 1,
        flexDirection: spread ? "row" : "column",
        alignItems: "center",
        justifyContent: "center",
        gap: spread ? spacing.xxxl : spacing.xl,
        paddingBottom: insets.bottom,
      }}
    >
      {spread ? (
        <>
          <View style={half}>{steps}</View>
          <View style={[half, { gap: spacing.xl }]}>
            {intro}
            {record}
          </View>
        </>
      ) : (
        <View style={[half, { maxWidth: 480, gap: spacing.xl }]}>
          {intro}
          {steps}
          {record}
        </View>
      )}
    </View>
  );
}

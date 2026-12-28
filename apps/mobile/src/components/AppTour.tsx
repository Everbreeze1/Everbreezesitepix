import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Modal,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BrandMark } from "@/components/BrandMark";
import type { TourScene, TourStep } from "@/lib/app-tour";
import { HIT_TARGET, radius, spacing, useLayout, useTheme } from "@/theme";
import {
  Camera,
  Check,
  ChevronRight,
  ClipboardCheck,
  FolderKanban,
  LayoutTemplate,
  ListTodo,
  Menu,
  Mic,
  Search,
  Users,
} from "@/ui/icons";
import { Button, Icon, Text, type LucideIcon } from "@/ui";

/**
 * The tour itself: five full-screen pages, swiped or stepped through, with Skip
 * always in reach.
 *
 * The pictures are drawn from the app's own shapes and colours rather than
 * saved as screenshots. A screenshot is out of date the next time a screen
 * changes, is one size, and does not follow dark mode.
 *
 * Full-screen pages rather than arrows pointing at live buttons: a new account
 * has no project yet, so most of what the tour is about is not on screen to
 * point at.
 */

/** The picture's box. Every scene is drawn to fit it. */
const ART_WIDTH = 280;
const ART_HEIGHT = 260;

/** What stands above and below the picture: Skip, the button and dots, and upright the words. */
const CHROME_LANDSCAPE = 160;
const CHROME_PORTRAIT = 390;

/**
 * How large to draw the picture. A small phone, or any phone on its side, has
 * less than the full height to give it, and the words must not be the part that
 * goes below the fold. A tablet has room to spare, up to half as big again.
 */
function artScale(width: number, height: number, landscape: boolean): number {
  const room = height - (landscape ? CHROME_LANDSCAPE : CHROME_PORTRAIT);
  const across = (landscape ? width / 2 : width) - spacing.xl * 2;
  return Math.max(0.5, Math.min(1.5, room / ART_HEIGHT, across / ART_WIDTH));
}

/** Words stop growing here on a tablet, where a full-width line is hard to read. */
const TEXT_WIDTH = 420;

export function AppTour({
  visible,
  steps,
  onClose,
}: {
  visible: boolean;
  steps: TourStep[];
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height, landscape } = useLayout();
  const pager = useRef<ScrollView>(null);
  const [index, setIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setIndex(0);
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!cancelled) setReduceMotion(enabled);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible]);

  // A rotation changes the page width, so the offset has to be set again or the
  // pager stops between two pages.
  const indexRef = useRef(0);
  indexRef.current = index;
  useEffect(() => {
    pager.current?.scrollTo({ x: indexRef.current * width, animated: false });
  }, [width]);

  const go = (next: number) => {
    setIndex(next);
    pager.current?.scrollTo({ x: next * width, animated: !reduceMotion });
    AccessibilityInfo.announceForAccessibility(`${steps[next].title}. ${steps[next].body}`);
  };

  const onSwiped = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    setIndex(Math.max(0, Math.min(steps.length - 1, next)));
  };

  const scale = artScale(width, height - insets.top - insets.bottom, landscape);
  const last = index === steps.length - 1;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      supportedOrientations={["portrait", "landscape"]}
      // Android's Back steps back through the pages, then leaves.
      onRequestClose={() => (index > 0 ? go(index - 1) : onClose())}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          paddingTop: insets.top,
          paddingBottom: insets.bottom + spacing.lg,
        }}
      >
        <View
          style={{
            height: HIT_TARGET,
            flexDirection: "row",
            justifyContent: "flex-end",
            paddingHorizontal: spacing.sm,
            marginRight: insets.right,
          }}
        >
          {last ? null : (
            <Button
              label="Skip"
              variant="ghost"
              accessibilityLabel="Skip the tour"
              onPress={onClose}
            />
          )}
        </View>

        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onSwiped}
          style={{ flex: 1 }}
        >
          {steps.map((step, i) => (
            // Scrolls on its own, so large text or a short screen cuts nothing off.
            <View key={step.scene} style={{ width }}>
              <ScrollView
                contentContainerStyle={{
                  flexGrow: 1,
                  flexDirection: landscape ? "row" : "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: landscape ? spacing.xxxl : spacing.xxl,
                  paddingHorizontal: spacing.xl + Math.max(insets.left, insets.right),
                  paddingVertical: spacing.md,
                }}
                accessibilityElementsHidden={i !== index}
                importantForAccessibility={i === index ? "auto" : "no-hide-descendants"}
              >
                <View
                  style={{
                    width: ART_WIDTH * scale,
                    height: ART_HEIGHT * scale,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <View
                    style={{
                      width: ART_WIDTH,
                      height: ART_HEIGHT,
                      justifyContent: "center",
                      transform: [{ scale }],
                    }}
                  >
                    <Scene scene={step.scene} />
                  </View>
                </View>
                <View style={{ flexShrink: 1, maxWidth: TEXT_WIDTH, gap: spacing.md }}>
                  <Text
                    variant="title"
                    align={landscape ? "left" : "center"}
                    accessibilityRole="header"
                  >
                    {step.title}
                  </Text>
                  <Text variant="body" tone="muted" align={landscape ? "left" : "center"}>
                    {step.body}
                  </Text>
                </View>
              </ScrollView>
            </View>
          ))}
        </ScrollView>

        <View
          style={{
            width: "100%",
            maxWidth: landscape ? undefined : TEXT_WIDTH + spacing.xl * 2,
            alignSelf: "center",
            flexDirection: landscape ? "row" : "column",
            alignItems: "center",
            justifyContent: "space-between",
            gap: spacing.xl,
            paddingTop: spacing.md,
            paddingHorizontal: spacing.xl + Math.max(insets.left, insets.right),
          }}
        >
          <View
            accessible
            accessibilityLabel={`Page ${index + 1} of ${steps.length}`}
            style={{ flexDirection: "row", gap: spacing.sm }}
          >
            {steps.map((step, i) => (
              <View
                key={step.scene}
                style={{
                  width: i === index ? 22 : 8,
                  height: 8,
                  borderRadius: radius.pill,
                  backgroundColor: i === index ? theme.colors.primary : theme.colors.input,
                }}
              />
            ))}
          </View>
          {/* On its side the button sits at the right, under the thumb. */}
          <Button
            label={last ? "Get started" : "Next"}
            size="lg"
            fullWidth={!landscape}
            style={landscape ? { minWidth: 200, alignSelf: "center" } : undefined}
            onPress={() => (last ? onClose() : go(index + 1))}
          />
        </View>
      </View>
    </Modal>
  );
}

function Scene({ scene }: { scene: TourScene }) {
  switch (scene) {
    case "welcome":
      return <WelcomeArt />;
    case "projects":
      return <ProjectsArt />;
    case "camera":
      return <CameraArt />;
    case "walkthrough":
      return <WalkthroughArt />;
    case "tasks":
      return <TasksArt />;
    case "menu":
      return <MenuArt />;
  }
}

function WelcomeArt() {
  const theme = useTheme();
  return (
    <View style={{ alignItems: "center" }}>
      <BrandMark size={240} gapColor={theme.colors.background} />
    </View>
  );
}

/** A card in the app's own card style, for the pictures to be built from. */
function Panel({ children, gap = spacing.md }: { children: ReactNode; gap?: number }) {
  const theme = useTheme();
  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderColor: theme.colors.border,
        borderWidth: 1,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap,
      }}
    >
      {children}
    </View>
  );
}

/** A line of writing, without the writing. */
function Bar({ width, strong = false }: { width: number; strong?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width,
        height: strong ? 10 : 8,
        borderRadius: radius.pill,
        backgroundColor: strong ? theme.colors.mutedForeground : theme.colors.input,
      }}
    />
  );
}

function ProjectsArt() {
  const theme = useTheme();
  const jobs = [
    { title: 120, line: 84, tile: theme.colors.primary },
    { title: 92, line: 112, tile: theme.colors.safety },
    { title: 132, line: 70, tile: theme.colors.success },
  ];
  return (
    <View style={{ gap: spacing.md }}>
      {jobs.map((job) => (
        <Panel key={job.title}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: radius.md,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: job.tile,
              }}
            >
              <Icon icon={FolderKanban} size="lg" tone="inverse" />
            </View>
            <View style={{ flex: 1, gap: spacing.sm }}>
              <Bar width={job.title} strong />
              <Bar width={job.line} />
            </View>
            <Icon icon={ChevronRight} size="md" tone="muted" />
          </View>
        </Panel>
      ))}
    </View>
  );
}

/** The camera is dark in both themes, so its picture is too. */
const VIEWFINDER = "#18130d";
const VIEWFINDER_INK = "#f9f4ee";

function CameraArt() {
  const theme = useTheme();
  return (
    <View
      style={{
        alignSelf: "center",
        width: 196,
        height: ART_HEIGHT,
        borderRadius: radius.xl,
        backgroundColor: VIEWFINDER,
        alignItems: "center",
        justifyContent: "space-between",
        padding: spacing.lg,
      }}
    >
      <View style={{ flex: 1, justifyContent: "center" }}>
        <Icon icon={Camera} size="xxl" color={VIEWFINDER_INK} strokeWidth={1.5} />
      </View>
      <View style={{ flexDirection: "row", gap: spacing.sm, marginBottom: spacing.lg }}>
        {["BEFORE", "AFTER"].map((label, i) => (
          <View
            key={label}
            style={{
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.xs,
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: i === 0 ? theme.colors.primary : VIEWFINDER_INK,
              backgroundColor: i === 0 ? theme.colors.primary : "transparent",
            }}
          >
            <Text variant="overline" maxFontSizeMultiplier={1} style={{ color: VIEWFINDER_INK }}>
              {label}
            </Text>
          </View>
        ))}
      </View>
      <View
        style={{
          width: 60,
          height: 60,
          borderRadius: radius.pill,
          borderWidth: 4,
          borderColor: VIEWFINDER_INK,
          padding: 4,
        }}
      >
        <View style={{ flex: 1, borderRadius: radius.pill, backgroundColor: VIEWFINDER_INK }} />
      </View>
    </View>
  );
}

function WalkthroughArt() {
  const theme = useTheme();
  // A voice, as a row of uneven bars.
  const voice = [14, 26, 40, 22, 48, 32, 18, 42, 28, 50, 24, 36, 16];
  return (
    <Panel gap={spacing.lg}>
      <View
        style={{
          height: 104,
          borderRadius: radius.md,
          backgroundColor: VIEWFINDER,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: spacing.xs,
        }}
      >
        <View style={{ marginRight: spacing.sm }}>
          <Icon icon={Mic} size="lg" color={VIEWFINDER_INK} />
        </View>
        {voice.map((height, i) => (
          <View
            key={i}
            style={{
              width: 5,
              height,
              borderRadius: radius.pill,
              backgroundColor: theme.colors.primaryGlow,
            }}
          />
        ))}
      </View>
      {[150, 118].map((line) => (
        <View key={line} style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: radius.sm,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.accent,
            }}
          >
            <Icon icon={Camera} size="md" color={theme.colors.accentForeground} />
          </View>
          <View style={{ gap: spacing.sm }}>
            <Bar width={line} />
            <Bar width={line - 40} />
          </View>
        </View>
      ))}
    </Panel>
  );
}

function TasksArt() {
  const theme = useTheme();
  const rows = [
    { width: 150, done: true },
    { width: 118, done: true },
    { width: 138, done: false },
  ];
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <TabPill icon={ListTodo} label="Tasks" on />
        <TabPill icon={ClipboardCheck} label="Checklists" />
      </View>
      <Panel gap={spacing.lg}>
        {rows.map((row) => (
          <View
            key={row.width}
            style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: radius.sm,
                borderWidth: 2,
                borderColor: row.done ? theme.colors.success : theme.colors.input,
                backgroundColor: row.done ? theme.colors.success : "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {row.done ? (
                <Icon icon={Check} size="sm" color={theme.colors.successForeground} />
              ) : null}
            </View>
            <Bar width={row.width} strong={!row.done} />
          </View>
        ))}
      </Panel>
    </View>
  );
}

function TabPill({ icon, label, on = false }: { icon: LucideIcon; label: string; on?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: radius.pill,
        backgroundColor: on ? theme.colors.primary : theme.colors.secondary,
      }}
    >
      <Icon icon={icon} size="sm" tone={on ? "inverse" : "default"} />
      <Text variant="caption" tone={on ? "inverse" : "default"} maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </View>
  );
}

function MenuArt() {
  const theme = useTheme();
  const rows: { icon: LucideIcon; label: string }[] = [
    { icon: LayoutTemplate, label: "Templates" },
    { icon: ClipboardCheck, label: "Checklists" },
    { icon: Users, label: "Teams" },
  ];
  return (
    <View style={{ gap: spacing.md }}>
      {/* The right end of every page's header, as it is drawn there. */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: spacing.md,
        }}
      >
        <Icon icon={Search} size="lg" />
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: radius.pill,
            borderWidth: 3,
            borderColor: theme.colors.primary,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: radius.pill,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.foreground,
            }}
          >
            <Icon icon={Menu} size="md" color={theme.colors.background} strokeWidth={2.5} />
          </View>
        </View>
      </View>
      <Panel gap={spacing.lg}>
        {rows.map((row) => (
          <View
            key={row.label}
            style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
          >
            <Icon icon={row.icon} size="md" tone="primary" />
            <Text variant="bodyStrong" maxFontSizeMultiplier={1}>
              {row.label}
            </Text>
          </View>
        ))}
      </Panel>
    </View>
  );
}

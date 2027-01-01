import { Pressable, View } from "react-native";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { spacing, useRightRail, useTheme } from "@/theme";
import { Icon, Text } from "@/ui";
import { useFeedCamera } from "@/lib/use-company-feed";
import { Camera } from "@/ui/icons";
import { withAlpha } from "./AppMenu";

/**
 * The bottom tab bar.
 *
 * Until now the app was a single 18-screen `Stack`, so every top-level surface
 * was reached by going back to the project list first and the app had less
 * navigation than the website has when you open it on the same phone: web ships
 * a `MobileTabBar` with Projects, Map, Gallery and Account, and the native app
 * shipped none.
 *
 * **Camera is the last button, where Account was** (Aj, 2027-01-01: "that space
 * is premium space, so we shouldn't waste it on account stuff"). It opens the
 * camera with no project picked, and its photos go to the company feed. A camera
 * here was taken out once because it had to guess which job the photos were for
 * (Jon, 2026-09-29); this one guesses nothing. Each project's own Capture button
 * still files to that project, and Home's "Capture photo" to the nearest one.
 *
 * Account is still a tab underneath, reached from the picture on Home and from
 * the app menu. It has its own Back, so the bar is not drawn over it.
 *
 * **On a tablet, or any screen in landscape, there is no bar at all.** A
 * full-height rail and then a floating menu button stood on the right edge
 * there. Now the menu is at the top right of every page, Home included (Aj,
 * 2026-12-28), and `AppMenu` lists these screens with everything else, so the
 * page keeps the full width.
 */
export function TabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const theme = useTheme();
  const rail = useRightRail();
  const openCamera = useFeedCamera();

  /*
   * The bar is always-dark chrome, in both schemes, so the inactive tint is the
   * chrome's own foreground dimmed rather than `mutedForeground`: that token is
   * a mid-brown chosen for a cream canvas and all but disappears on near-black.
   * Dimmed with alpha rather than a second token, so it moves with the chrome.
   */
  const inactive = withAlpha(theme.colors.chromeForeground, 0.6);

  const renderTab = (route: (typeof state.routes)[number]) => {
    const index = state.routes.indexOf(route);
    const focused = state.index === index;
    const { options } = descriptors[route.key];
    const label =
      typeof options.tabBarLabel === "string" ? options.tabBarLabel : (options.title ?? route.name);
    const tint = focused ? theme.colors.primary : inactive;

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
        onPress={() => {
          const event = navigation.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });
          /*
           * `navigate` rather than a fresh push, so returning to a tab restores
           * where it was left. Someone who scrolled a long photo grid, stepped
           * into the camera and came back should land on the same rows.
           */
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        }}
        style={({ pressed }) => ({
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          paddingVertical: spacing.sm,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        {options.tabBarIcon?.({ focused, color: tint, size: 22 })}
        {/*
          Sentence case, not caps.
         
          `overline` is the right size and weight for a tab label and the wrong
          casing: it exists for section headings like TODAY and WORKSPACE, where
          caps mark a divider between blocks of content. Applied to the five
          words a person reads most often it does two things, both bad. It dates
          the app - full-caps navigation is a 2014 look. And it is measurably
          slower to read, because capitals strip the ascender and descender
          shapes the eye uses to recognise a word without spelling it out, which
          is exactly the recognition a tab bar depends on.
         
          `caption` keeps the size and drops the caps and the letter-spacing.
        */}
        {/*
          Semibold, which the caption variant is not: light text on a dark bar
          loses weight to halation, and a regular-weight label at this size
          reads thinner on the chrome than the same label did on a white bar.
        */}
        <Text variant="caption" style={{ color: tint, fontWeight: "600" }} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  };

  if (rail) return null;
  // Account is a page about the account and nothing else, and it has Back.
  if (state.routes[state.index]?.name === "account") return null;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: theme.colors.chrome,
        /*
         * No keyline on the light palette, where the dark bar already separates
         * itself from a cream screen. On the dark palette the chrome and the
         * canvas are a few shades apart, so the hairline is what marks the edge.
         */
        borderTopWidth: theme.scheme === "dark" ? 1 : 0,
        borderTopColor: theme.colors.border,
        paddingTop: spacing.xs,
        /*
         * The home indicator occupies the bottom 34pt on a modern iPhone. Without
         * the inset the tab labels sit under it, and on Android with gesture
         * navigation the bar competes with the system swipe area.
         */
        paddingBottom: insets.bottom > 0 ? insets.bottom : spacing.sm,
      }}
    >
      {state.routes.filter((route) => route.name !== "account").map(renderTab)}
      {/* Not a tab: it opens the camera over whichever tab is showing. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Camera"
        accessibilityHint="Takes photos for the company feed, with no project needed"
        onPress={openCamera}
        style={({ pressed }) => ({
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          paddingVertical: spacing.sm,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Icon icon={Camera} size="lg" color={inactive} />
        <Text variant="caption" style={{ color: inactive, fontWeight: "600" }} numberOfLines={1}>
          Camera
        </Text>
      </Pressable>
    </View>
  );
}

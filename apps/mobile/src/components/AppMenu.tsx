import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Modal, Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { router, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { canSeeGatedItem } from "@/lib/access";
import { webAppLink } from "@/lib/api";
import { APP_MENU, isMenuItemActive, type AppMenuIcon, type AppMenuItem } from "@/lib/app-menu";
import { fieldMenu } from "@/lib/field-app";
import { usePlatformAdmin, usePortfolioAccess, useWorkspaceAccess } from "@/lib/use-access";
import { ProjectSearchButton } from "@/components/ProjectSearchButton";
import { tasksTabLabel } from "@/api/dashboard-view";
import { useMyTaskCount } from "@/lib/use-my-tasks";
import { radius, spacing, useTheme } from "@/theme";
import {
  Activity,
  ChartColumn,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleQuestionMark,
  ExternalLink,
  FolderKanban,
  Folders,
  Images,
  Kanban,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  Library,
  LifeBuoy,
  ListTodo,
  MapPin,
  Menu,
  ShieldCheck,
  UserRound,
  Users,
  X,
} from "@/ui/icons";
import { CountBadge, Icon, Text, type LucideIcon } from "@/ui";

/** The glyph for each row. */
const MENU_ICONS: Record<AppMenuIcon, LucideIcon> = {
  overview: LayoutDashboard,
  projects: FolderKanban,
  tasks: ListTodo,
  photos: Images,
  map: MapPin,
  pipelines: Kanban,
  schedule: CalendarClock,
  timeline: ChartColumn,
  groups: Folders,
  activity: Activity,
  templates: LayoutTemplate,
  library: Library,
  team: Users,
  portfolio: Layers,
  account: UserRound,
  help: CircleQuestionMark,
  feedback: LifeBuoy,
  admin: ShieldCheck,
};

/** How wide the panel is when the screen has room for more. */
const PANEL_WIDTH = 320;

type AppMenuContextValue = {
  open: () => void;
  close: () => void;
};

const AppMenuContext = createContext<AppMenuContextValue>({
  open: () => {},
  close: () => {},
});

/** Opens and closes the app menu from anywhere inside the signed-in app. */
export function useAppMenu(): AppMenuContextValue {
  return useContext(AppMenuContext);
}

/**
 * The app menu: every destination the web sidebar has, one tap away.
 *
 * It replaced a dark rail that ran the full height of a tablet's right edge
 * and carried four tabs. The rail spent a strip of screen on chrome that was
 * mostly empty, and it still reached less of the product than the website's
 * sidebar does. The menu is the other way round: nothing on screen until it is
 * asked for, then the whole list, and gone again once a row is picked, so the
 * page underneath gets the full width.
 *
 * A panel over a light scrim rather than a drawer that pushes the page: the
 * page stays visible behind it, which keeps the sense of where you are, and a
 * tap anywhere outside the panel is a way out that needs no aiming.
 *
 * Mounted once, around the signed-in stack, so every page's header opens the
 * same panel through `useAppMenu`.
 */
export function AppMenuProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  // Folded again on every plain open, so the menu always starts short.
  const open = useCallback(() => {
    setUnfolded(false);
    setVisible(true);
  }, []);
  const close = useCallback(() => setVisible(false), []);
  const value = useMemo(() => ({ open, close }), [open, close]);

  return (
    <AppMenuContext.Provider value={value}>
      {children}
      <AppMenuPanel
        visible={visible}
        unfolded={unfolded}
        onToggleFold={() => setUnfolded((now) => !now)}
        onClose={close}
      />
    </AppMenuContext.Provider>
  );
}

function AppMenuPanel({
  visible,
  unfolded,
  onToggleFold,
  onClose,
}: {
  visible: boolean;
  unfolded: boolean;
  onToggleFold: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pathname = usePathname();

  // The same server answers the web sidebar reads: staff for Admin, role and plan for Portfolio.
  const { isAdmin } = usePlatformAdmin(visible);
  const { canOpen: canOpenPortfolio } = usePortfolioAccess(visible);
  const { canManageTemplates } = useWorkspaceAccess(visible);
  // Said here too: a tablet, or a phone on its side, has no bottom bar to show it.
  const tasks = useMyTaskCount();
  const canOpenWeb = webAppLink("/") !== null;

  const go = (item: AppMenuItem) => {
    onClose();
    if (item.web) {
      const url = webAppLink(item.href);
      if (url) void WebBrowser.openBrowserAsync(url);
      return;
    }
    if (isMenuItemActive(item, pathname)) return;
    if (item.tab) {
      /*
       * Back to the tabs first. Pushing Home from inside Reports would stack
       * a second Home on top of it, and Back would then lead somewhere odd.
       */
      if (router.canDismiss()) router.dismissAll();
      router.navigate(item.href as never);
      return;
    }
    router.push(item.href as never);
  };

  const groups = fieldMenu(APP_MENU)
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          canSeeGatedItem(item, {
            isPlatformAdmin: isAdmin,
            canOpenPortfolio,
            canManageTemplates,
          }) &&
          (!item.web || canOpenWeb),
      ),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={{ flex: 1 }}>
        {/* Anywhere outside the panel closes it. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={onClose}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: withAlpha(theme.colors.chrome, 0.28),
          }}
        />

        <View
          accessibilityViewIsModal
          style={[
            {
              position: "absolute",
              top: insets.top + spacing.sm,
              right: insets.right + spacing.md,
              bottom: insets.bottom + spacing.md,
              width: Math.min(PANEL_WIDTH, width - spacing.md * 2),
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: theme.colors.border,
              /*
               * Translucent rather than blurred: a blur view is a native
               * dependency, and a nearly opaque themed surface reads as glass
               * over the page while keeping every label legible.
               */
              backgroundColor: withAlpha(theme.colors.card, 0.94),
              overflow: "hidden",
            },
            Platform.select({
              ios: {
                shadowColor: "#000",
                shadowOpacity: 0.2,
                shadowRadius: 24,
                shadowOffset: { width: 0, height: 8 },
              },
              android: { elevation: 12 },
              default: {},
            }),
          ]}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingLeft: spacing.lg,
              paddingRight: spacing.xs,
              paddingVertical: spacing.xs,
              borderBottomWidth: 1,
              borderBottomColor: theme.colors.border,
            }}
          >
            <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
              Menu
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => ({
                width: 48,
                height: 48,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Icon icon={X} size="lg" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: spacing.sm, gap: spacing.md }}>
            {groups.map((group) => (
              <View key={group.title ?? "more"} style={{ gap: 2 }}>
                {group.folded ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={group.title ?? "More"}
                    accessibilityState={{ expanded: unfolded }}
                    onPress={onToggleFold}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.md,
                      minHeight: 48,
                      paddingHorizontal: spacing.md,
                      borderRadius: radius.md,
                      backgroundColor: pressed ? theme.colors.secondary : "transparent",
                    })}
                  >
                    <Icon icon={LayoutGrid} size="md" color={theme.colors.mutedForeground} />
                    <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                      {group.title}
                    </Text>
                    <Icon icon={unfolded ? ChevronDown : ChevronRight} size="sm" tone="muted" />
                  </Pressable>
                ) : group.title ? (
                  <Text
                    variant="overline"
                    tone="muted"
                    style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.xs }}
                  >
                    {group.title.toUpperCase()}
                  </Text>
                ) : (
                  <View
                    style={{
                      height: 1,
                      backgroundColor: theme.colors.border,
                      marginHorizontal: spacing.md,
                      marginBottom: spacing.xs,
                    }}
                  />
                )}
                {(group.folded && !unfolded ? [] : group.items).map((item) => {
                  const active = isMenuItemActive(item, pathname);
                  const tint = active ? theme.colors.primary : theme.colors.foreground;
                  return (
                    <Pressable
                      key={item.href}
                      accessibilityRole="button"
                      accessibilityLabel={
                        item.icon === "tasks"
                          ? tasksTabLabel(tasks.open, tasks.overdue)
                          : item.label
                      }
                      accessibilityState={{ selected: active }}
                      onPress={() => go(item)}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.md,
                        minHeight: 48,
                        paddingHorizontal: spacing.md,
                        borderRadius: radius.md,
                        backgroundColor: active
                          ? withAlpha(theme.colors.primary, 0.12)
                          : pressed
                            ? theme.colors.secondary
                            : "transparent",
                      })}
                    >
                      <Icon
                        icon={MENU_ICONS[item.icon]}
                        size="md"
                        color={active ? theme.colors.primary : theme.colors.mutedForeground}
                      />
                      <Text variant="bodyStrong" style={{ flex: 1, color: tint }} numberOfLines={1}>
                        {item.label}
                      </Text>
                      {item.icon === "tasks" ? (
                        <CountBadge
                          count={tasks.open}
                          tone={tasks.overdue > 0 ? "danger" : "primary"}
                        />
                      ) : null}
                      {item.web ? <Icon icon={ExternalLink} size="sm" tone="muted" /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/**
 * The button that opens the menu, for a header: the last thing at the right
 * end, on every page but Account, which has only Back.
 *
 * A solid inverted disc, the strongest contrast the palette has. It used to be
 * a bare glyph, which read as one more page action, or was not noticed at all.
 * Home floated a bigger one over the page until Aj (2026-12-28) found it
 * misplaced there.
 */
export function MenuButton() {
  const theme = useTheme();
  const { open } = useAppMenu();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open menu"
      accessibilityHint="Lists every part of the app"
      onPress={open}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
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
    </Pressable>
  );
}

/**
 * A `headerRight` with the project search and the menu at its right end, after
 * the screen's own actions. A screen that sets `headerRight` without this loses
 * both. Only the search page itself turns `search` off.
 */
export function withMenu(
  actions?: () => ReactNode,
  { search = true }: { search?: boolean } = {},
): () => ReactNode {
  return function HeaderRightWithMenu() {
    return (
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {actions?.()}
        {search ? <ProjectSearchButton /> : null}
        <MenuButton />
      </View>
    );
  };
}

/**
 * A `#rrggbb` token at the given opacity.
 *
 * Anything that is not a six-digit hex comes back unchanged: the dark palette
 * already writes some tokens as `rgba()`, and guessing at those would be worse
 * than leaving the colour at full strength.
 */
export function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return hex;
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

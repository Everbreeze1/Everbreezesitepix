import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardOverlap } from "@/components/capture/keyboard-overlap";
import { revealShift } from "@/lib/doc-reveal";
import { spacing, useTheme } from "@/theme";

/**
 * Where the formatting bar lives while somebody is writing.
 *
 * The bar used to be drawn above whichever paragraph had the caret, so it
 * pushed the text down and jumped to a new place at every Enter (Aj,
 * 2026-12-28: "every time I type, I see those options"). Wrapped round a
 * screen, this gives it one place that does not move: directly on top of the
 * keyboard, as in the phone's own Notes.
 *
 * It also shortens the page by the height of the keyboard and scrolls the line
 * being typed into view. `Screen` picks the scroll half up by itself; a screen
 * with its own `ScrollView` spreads `useDockScroll()` onto it.
 */

type Measurable = {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type DockValue = {
  /** Show this editor's bar, or take it away. Only its owner can remove a bar. */
  setBar: (owner: string, bar: ReactNode | null) => void;
  /**
   * Keep this field's caret line in view, now and when the keyboard moves.
   * Null forgets the last field, so a page that is resizing does not scroll
   * back to where the caret used to be.
   */
  reveal: (field: Measurable | null, fraction: number) => void;
  scroll: {
    ref: RefObject<ScrollView | null>;
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollEventThrottle: number;
  };
};

const DockContext = createContext<DockValue | null>(null);

export function useFormattingDock(): DockValue | null {
  return useContext(DockContext);
}

/** Props for the page's `ScrollView`. Empty outside a dock. */
export function useDockScroll(): DockValue["scroll"] | null {
  return useContext(DockContext)?.scroll ?? null;
}

export function FormattingDock({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOverlap();
  const [bar, setBarState] = useState<{ owner: string; node: ReactNode } | null>(null);
  const page = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  const offset = useRef(0);
  const target = useRef<{ field: Measurable; fraction: number } | null>(null);

  const setBar = useCallback((owner: string, node: ReactNode | null) => {
    if (node === null) {
      setBarState((now) => (now?.owner === owner ? null : now));
      return;
    }
    setBarState({ owner, node });
  }, []);

  const runReveal = useCallback(() => {
    const wanted = target.current;
    if (!wanted) return;
    page.current?.measureInWindow((_x, viewTop, _w, viewHeight) => {
      wanted.field.measureInWindow((_fx, fieldTop, _fw, fieldHeight) => {
        // A newer field may have taken over while this one was being measured.
        if (target.current !== wanted) return;
        const shift = revealShift({
          viewTop,
          viewHeight,
          fieldTop,
          fieldHeight,
          fraction: wanted.fraction,
        });
        if (shift === 0) return;
        scrollRef.current?.scrollTo({ y: Math.max(0, offset.current + shift), animated: true });
      });
    });
  }, []);

  const reveal = useCallback(
    (field: Measurable | null, fraction: number) => {
      target.current = field ? { field, fraction } : null;
      runReveal();
    },
    [runReveal],
  );

  const value = useMemo<DockValue>(
    () => ({
      setBar,
      reveal,
      scroll: {
        ref: scrollRef,
        onScroll: (event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        },
        scrollEventThrottle: 16,
      },
    }),
    [reveal, setBar],
  );

  return (
    <DockContext.Provider value={value}>
      <View
        ref={keyboard.ref}
        onLayout={keyboard.onLayout}
        style={{
          flex: 1,
          paddingBottom: keyboard.overlap,
          backgroundColor: theme.colors.background,
        }}
      >
        <View
          ref={page}
          collapsable={false}
          style={{ flex: 1 }}
          // The keyboard or the bar just took some of the page away.
          onLayout={() => {
            if (bar) runReveal();
          }}
        >
          {children}
        </View>
        {bar ? (
          <View
            style={{
              backgroundColor: theme.colors.card,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              paddingHorizontal: Math.max(insets.left, insets.right, spacing.xs),
              // With a hardware keyboard the bar sits at the bottom of the screen.
              paddingBottom: keyboard.visible ? 0 : insets.bottom,
            }}
          >
            {bar.node}
          </View>
        ) : null}
      </View>
    </DockContext.Provider>
  );
}

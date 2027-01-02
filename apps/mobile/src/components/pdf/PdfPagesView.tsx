import { useMemo, useRef } from "react";
import { PanResponder, Pressable, Text as PlainText, View } from "react-native";
import { Image } from "expo-image";
import {
  dragPdfBox,
  isDrawnBox,
  PDF_BOX_NAMES,
  pdfPersonColor,
  pdfTextSize,
  type PdfBox,
} from "@everlumen/shared";
import type { PdfPages } from "@/api/pages";
import { withAlpha } from "@/components/AppMenu";
import { spacing } from "@/theme";

/** A box with a number of its own, so it stays itself while others come and go. */
export type PlacedBox = PdfBox & { id: number };

/** Between pages. Fixed, so a screen can work out which page is in view. */
export const PAGE_GAP = spacing.md;
/** A box on the page can be a few points across: this is how far outside it a finger may land. */
const SLOP = 14;
const HANDLE = 40;

/**
 * A PDF's pages with their boxes. Tap a box to pick it; the picked one is
 * dragged into place, or resized by its corner. Only the picked one, so that
 * scrolling a page full of boxes never moves any of them.
 */
export function PdfPagesView({
  pages,
  boxes,
  people,
  width,
  selected = null,
  onSelect,
  onChange,
  onDragging,
}: {
  pages: PdfPages["pages"];
  boxes: PlacedBox[];
  people: string[];
  width: number;
  selected?: number | null;
  /** Left out, the boxes are only shown. */
  onSelect?: (id: number | null) => void;
  onChange?: (id: number, box: PlacedBox) => void;
  /** True while a box is under the finger, so the page behind it stays still. */
  onDragging?: (dragging: boolean) => void;
}) {
  return (
    <View style={{ gap: PAGE_GAP }}>
      {pages.map((page, n) => {
        const height = (width * page.height) / page.width;
        return (
          <View key={n} style={{ width, height, backgroundColor: "#fff" }}>
            <Pressable
              accessibilityLabel={`Page ${n + 1} of ${pages.length}`}
              disabled={!onSelect}
              onPress={() => onSelect?.(null)}
            >
              <Image
                // The address is signed again each time; the picture is the same one.
                source={{ uri: page.url, cacheKey: page.url.split("?")[0] }}
                style={{ width, height }}
                contentFit="fill"
              />
            </Pressable>
            {boxes
              .filter((b) => b.page === n)
              // The picked box last, so its corner is never under another box.
              .sort((a, b) => Number(a.id === selected) - Number(b.id === selected))
              .map((box) => (
                <BoxOnPage
                  key={box.id}
                  box={box}
                  color={pdfPersonColor(people, box.who)}
                  page={page}
                  size={{ width, height }}
                  selected={box.id === selected}
                  onSelect={onSelect && (() => onSelect(box.id))}
                  onChange={(next) => onChange?.(box.id, next)}
                  onDragging={onDragging}
                />
              ))}
          </View>
        );
      })}
    </View>
  );
}

function BoxOnPage({
  box,
  color,
  page,
  size,
  selected,
  onSelect,
  onChange,
  onDragging,
}: {
  box: PlacedBox;
  color: string;
  page: { width: number; height: number };
  size: { width: number; height: number };
  selected: boolean;
  onSelect?: () => void;
  onChange: (box: PlacedBox) => void;
  onDragging?: (dragging: boolean) => void;
}) {
  const now = useRef({ box, page, size, onChange, onDragging });
  now.current = { box, page, size, onChange, onDragging };

  const [move, resize] = useMemo(() => {
    const drag = (pull: boolean) => {
      let from: PlacedBox | null = null;
      const end = () => {
        from = null;
        now.current.onDragging?.(false);
      };
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Once a box is held, the page under it must not take the finger back.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          from = now.current.box;
          now.current.onDragging?.(true);
        },
        onPanResponderMove: (_event, { dx, dy }) => {
          // A press that wobbles is still a press.
          if (!from || Math.hypot(dx, dy) < 3) return;
          const { size: on, page: sheet } = now.current;
          const by = { dx: dx / on.width, dy: dy / on.height };
          now.current.onChange(dragPdfBox(from, by, pull, sheet));
        },
        onPanResponderRelease: end,
        onPanResponderTerminate: end,
      });
    };
    return [drag(false), drag(true)];
  }, []);

  const rect = {
    left: box.x * size.width,
    top: box.y * size.height,
    width: box.w * size.width,
    height: box.h * size.height,
  };
  const text = box.value || box.label;
  const fontSize =
    (pdfTextSize(box.w * page.width, box.h * page.height, text) * size.width) / page.width;
  const drawn = isDrawnBox(box.kind);
  const name = `${box.who} ${drawn ? PDF_BOX_NAMES[box.kind].toLowerCase() : box.label}`;

  const face = (
    <View
      pointerEvents="none"
      style={{
        flex: 1,
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: 2,
        borderWidth: !onSelect && box.value ? 0 : selected ? 2 : 1,
        borderColor: color,
        backgroundColor: box.value ? "transparent" : withAlpha(color, 0.15),
      }}
    >
      {drawn && box.value ? (
        <Image
          source={{ uri: box.value }}
          style={{ flex: 1 }}
          contentFit="contain"
          contentPosition="left"
        />
      ) : box.kind === "check" ? (
        box.value ? (
          <PlainText
            allowFontScaling={false}
            style={{ textAlign: "center", fontWeight: "700", fontSize, color: "#111" }}
          >
            ✓
          </PlainText>
        ) : null
      ) : (
        // Sized to the box on the paper, so the phone's text size must not change it.
        <PlainText
          allowFontScaling={false}
          style={{ fontSize, lineHeight: fontSize * 1.2, color: box.value ? "#111" : color }}
        >
          {text}
        </PlainText>
      )}
    </View>
  );

  if (!onSelect) return <View style={[{ position: "absolute" }, rect]}>{face}</View>;
  if (!selected) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        hitSlop={SLOP}
        onPress={onSelect}
        style={[{ position: "absolute" }, rect]}
      >
        {face}
      </Pressable>
    );
  }
  return (
    <>
      <View
        {...move.panHandlers}
        accessible
        accessibilityLabel={`${name}, picked. Drag it into place.`}
        style={{
          position: "absolute",
          left: rect.left - SLOP,
          top: rect.top - SLOP,
          width: rect.width + SLOP * 2,
          height: rect.height + SLOP * 2,
          padding: SLOP,
        }}
      >
        {face}
      </View>
      <View
        {...resize.panHandlers}
        accessible
        accessibilityLabel={`Resize ${name}`}
        style={{
          position: "absolute",
          // Mostly outside the box, so a tick box still has room to be dragged by.
          left: rect.left + rect.width - HANDLE / 4,
          top: rect.top + rect.height - HANDLE / 4,
          width: HANDLE,
          height: HANDLE,
        }}
      >
        <View
          pointerEvents="none"
          style={{
            width: HANDLE / 2,
            height: HANDLE / 2,
            borderRadius: HANDLE / 4,
            borderWidth: 2,
            borderColor: "#fff",
            backgroundColor: color,
          }}
        />
      </View>
    </>
  );
}

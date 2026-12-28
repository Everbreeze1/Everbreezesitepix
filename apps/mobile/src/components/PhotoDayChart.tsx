import { useState } from "react";
import { Pressable, View } from "react-native";
import { chartTop, dayInWords, labelsDay, tappedDay, type DayBar } from "@/api/timeline-view";
import { withAlpha } from "@/components/ProjectStatusPill";
import { spacing, useTheme } from "@/theme";
import { Text } from "@/ui";

const PLOT_HEIGHT = 180;
/** Room above the tallest bar for its count. */
const COUNT_ROOM = 20;
const SCALE_WIDTH = 32;
/** Below this many points per day, only every fifth day is numbered. */
const EVERY_DAY_LABEL_WIDTH = 20;

/** Lets a label be wider than the narrow column it is centred on. */
const OVERHANG = { position: "absolute", left: -16, right: -16 } as const;

/**
 * Photos per day for one month, a bar for each day.
 *
 * The whole month fits the width, so a quiet week or a busy one shows without
 * scrolling. The count is written on the busiest day and on the picked one;
 * the scale covers the rest.
 */
export function PhotoDayChart({
  bars,
  selected,
  onSelect,
}: {
  bars: DayBar[];
  selected: string | null;
  onSelect: (date: string | null) => void;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);

  const top = chartTop(bars);
  const busiest = bars.reduce<DayBar | null>(
    (best, bar) => (bar.count > (best?.count ?? 0) ? bar : best),
    null,
  );
  const numberEveryDay = width / Math.max(1, bars.length) >= EVERY_DAY_LABEL_WIDTH;

  return (
    <View style={{ flexDirection: "row" }}>
      <View style={{ width: SCALE_WIDTH, height: PLOT_HEIGHT + COUNT_ROOM }}>
        {[top, top / 2, 0].map((value) => (
          <Text
            key={value}
            variant="overline"
            tone="muted"
            maxFontSizeMultiplier={1.2}
            style={{ position: "absolute", left: 0, bottom: (value / top) * PLOT_HEIGHT - 7 }}
          >
            {value}
          </Text>
        ))}
      </View>

      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {[top, top / 2, 0].map((value) => (
          <View
            key={value}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: COUNT_ROOM + PLOT_HEIGHT - (value / top) * PLOT_HEIGHT,
              height: 1,
              backgroundColor: theme.colors.border,
            }}
          />
        ))}

        <View style={{ flexDirection: "row" }}>
          {bars.map((bar, position) => {
            const picked = bar.date === selected;
            // At least 3pt, so one photo in a busy month is still a bar.
            const height = bar.count > 0 ? Math.max(3, (bar.count / top) * PLOT_HEIGHT) : 0;
            const counted = bar.count > 0 && (selected ? picked : bar.date === busiest?.date);
            return (
              <Pressable
                key={bar.date}
                // A screen reader steps through the days that have photos.
                accessible={bar.count > 0}
                accessibilityRole="button"
                accessibilityState={{ selected: picked }}
                accessibilityLabel={`${dayInWords(bar.date)}, ${bar.count} photo${bar.count === 1 ? "" : "s"}`}
                onPress={() => {
                  if (picked) return onSelect(null);
                  const date = tappedDay(bars, position);
                  if (date) onSelect(date);
                }}
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    height: PLOT_HEIGHT + COUNT_ROOM,
                    alignItems: "center",
                    justifyContent: "flex-end",
                  }}
                >
                  {counted ? (
                    <Text
                      variant="overline"
                      align="center"
                      maxFontSizeMultiplier={1.2}
                      style={[OVERHANG, { bottom: height + 3 }]}
                    >
                      {bar.count}
                    </Text>
                  ) : null}
                  <View
                    style={{
                      width: "72%",
                      maxWidth: 24,
                      height,
                      borderTopLeftRadius: 3,
                      borderTopRightRadius: 3,
                      backgroundColor:
                        selected && !picked
                          ? withAlpha(theme.colors.primary, 0.4)
                          : theme.colors.primary,
                    }}
                  />
                </View>
                <View style={{ height: 20, marginTop: spacing.xs }}>
                  {numberEveryDay || labelsDay(bar.day) ? (
                    <Text
                      variant="overline"
                      tone={picked ? "default" : "muted"}
                      align="center"
                      maxFontSizeMultiplier={1.2}
                      style={[OVERHANG, { letterSpacing: 0 }]}
                    >
                      {bar.day}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

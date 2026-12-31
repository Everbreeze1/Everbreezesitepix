import { useState } from "react";
import { Pressable, View } from "react-native";
import { formatCalendarDate, parseCalendarDate } from "@everlumen/shared";
import { isoDaysFromToday } from "@/api/task-dates";
import {
  monthGrid,
  monthLabel,
  shiftMonth,
  thisMonth,
  weekdayLabels,
  type Month,
} from "@/api/timeline-view";
import { HIT_TARGET, radius, spacing, useTheme } from "@/theme";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "@/ui/icons";
import { Chip, Icon, IconButton, Text } from "@/ui";

/**
 * A date (a task's due date, unless `label` says otherwise): one box that opens a month calendar.
 *
 * Drawn in JavaScript rather than with `@react-native-community/datetimepicker`
 * so it looks the same on both platforms and needs no new native module. It
 * opens in place, not in a second modal, because it lives inside a sheet.
 */
export function DueDateField({
  value,
  onChange,
  label: title = "Due date",
  quickPicks = true,
}: {
  /** `YYYY-MM-DD`, or null for no date. */
  value: string | null;
  onChange: (next: string | null) => void;
  /** What the date is for, over the box. */
  label?: string;
  /** Today and Tomorrow above the calendar. Off where the caller has its own. */
  quickPicks?: boolean;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Month>(() => thisMonth());

  const today = isoDaysFromToday(0);
  const label = value
    ? formatCalendarDate(value, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Choose a date";

  const toggle = () => {
    // Opens on the month of the date already set, not wherever it was left.
    if (!open) setMonth(thisMonth(parseCalendarDate(value) ?? new Date()));
    setOpen(!open);
  };

  const pick = (date: string | null) => {
    onChange(date);
    setOpen(false);
  };

  const cells = monthGrid(month);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="caption" tone="muted">
        {title}
      </Text>
      <View
        style={{
          borderWidth: 1,
          borderColor: open ? theme.colors.primary : theme.colors.border,
          borderRadius: radius.md,
          backgroundColor: theme.colors.card,
          overflow: "hidden",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${value ? label : "not set"}`}
          accessibilityState={{ expanded: open }}
          onPress={toggle}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.md,
            minHeight: HIT_TARGET,
            paddingHorizontal: spacing.md,
            backgroundColor: pressed ? theme.colors.secondary : "transparent",
          })}
        >
          <Icon icon={Calendar} size="md" tone="primary" />
          <Text variant="body" tone={value ? "default" : "muted"} style={{ flex: 1 }}>
            {label}
          </Text>
          <Icon icon={ChevronDown} size="md" tone="muted" />
        </Pressable>

        {open ? (
          <View style={{ padding: spacing.sm, gap: spacing.sm }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
              {quickPicks ? (
                <>
                  <Chip label="Today" selected={value === today} onPress={() => pick(today)} />
                  <Chip
                    label="Tomorrow"
                    selected={value === isoDaysFromToday(1)}
                    onPress={() => pick(isoDaysFromToday(1))}
                  />
                </>
              ) : null}
              {value ? <Chip label="No date" onPress={() => pick(null)} /> : null}
            </View>

            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <IconButton
                icon={ChevronLeft}
                accessibilityLabel="Previous month"
                surface={false}
                onPress={() => setMonth((current) => shiftMonth(current, -1))}
              />
              <Text variant="bodyStrong" align="center" style={{ flex: 1 }}>
                {monthLabel(month)}
              </Text>
              <IconButton
                icon={ChevronRight}
                accessibilityLabel="Next month"
                surface={false}
                onPress={() => setMonth((current) => shiftMonth(current, 1))}
              />
            </View>

            <View style={{ flexDirection: "row" }}>
              {weekdayLabels().map((day, index) => (
                <Text
                  key={`${day}-${index}`}
                  variant="overline"
                  tone="muted"
                  align="center"
                  style={{ flex: 1 }}
                >
                  {day}
                </Text>
              ))}
            </View>

            <View>
              {weeks.map((week, row) => (
                <View key={row} style={{ flexDirection: "row" }}>
                  {week.map((cell, column) => {
                    if (!cell) return <View key={`blank-${column}`} style={{ flex: 1 }} />;
                    const picked = cell.date === value;
                    return (
                      <Pressable
                        key={cell.date}
                        accessibilityRole="button"
                        accessibilityLabel={formatCalendarDate(cell.date, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                        })}
                        accessibilityState={{ selected: picked }}
                        onPress={() => pick(cell.date)}
                        style={{ flex: 1, height: 44, alignItems: "center" }}
                      >
                        {({ pressed }) => (
                          <View
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 20,
                              alignItems: "center",
                              justifyContent: "center",
                              borderWidth: cell.date === today ? 1 : 0,
                              borderColor: theme.colors.primary,
                              backgroundColor: picked
                                ? theme.colors.primary
                                : pressed
                                  ? theme.colors.secondary
                                  : "transparent",
                            }}
                          >
                            <Text variant="body" tone={picked ? "inverse" : "default"}>
                              {cell.day}
                            </Text>
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

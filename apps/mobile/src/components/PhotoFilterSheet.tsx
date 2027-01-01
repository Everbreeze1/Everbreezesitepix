import { useState } from "react";
import { View } from "react-native";
import { siteDayLabel, siteDayMonths, type SiteDay } from "@everlumen/shared";
import {
  PHASE_FILTER_LABELS,
  type MediaFilter,
  type PhaseFilter,
  type PhotoOrder,
  type PhotoSize,
  type TagLogic,
} from "@/api/photo-filter-view";
import { spacing } from "@/theme";
import { Button, Chip, Sheet, Text } from "@/ui";

/**
 * Everything that narrows or arranges the project grid, behind its dot menu:
 * the day it was taken, before or after, the tags on this job's photos, photos against videos, how
 * big the tiles are and which end of the job comes first. The phase and tag
 * rows used to sit over the grid and crowd the photos off a phone.
 */
export function PhotoFilterSheet({
  visible,
  onClose,
  days,
  day,
  onDay,
  phase,
  onPhase,
  tags,
  selectedTags,
  onToggleTag,
  activeCount,
  onClear,
  logic,
  onLogic,
  media,
  onMedia,
  hasVideos,
  size,
  onSize,
  order,
  onOrder,
}: {
  visible: boolean;
  onClose: () => void;
  /** The days this job has photos from, first day first. */
  days: SiteDay[];
  day: string | null;
  onDay: (next: string | null) => void;
  phase: PhaseFilter;
  onPhase: (next: PhaseFilter) => void;
  /** Tags on the loaded photos, most used first. */
  tags: { tag: string; count: number }[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  /** How many filters are on, for the Clear button. */
  activeCount: number;
  onClear: () => void;
  logic: TagLogic;
  onLogic: (next: TagLogic) => void;
  media: MediaFilter;
  onMedia: (next: MediaFilter) => void;
  hasVideos: boolean;
  size: PhotoSize;
  onSize: (next: PhotoSize) => void;
  order: PhotoOrder;
  onOrder: (next: PhotoOrder) => void;
}) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filter photos"
      footer={
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Button
            label="Clear"
            variant="outline"
            disabled={activeCount === 0}
            onPress={onClear}
            style={{ flex: 1 }}
          />
          <Button label="Done" onPress={onClose} style={{ flex: 1 }} />
        </View>
      }
    >
      {/* A one-day job has nothing to choose between. */}
      {days.length > 1 ? <DayChoices days={days} day={day} onDay={onDay} /> : null}

      <View style={{ gap: spacing.sm }}>
        <Text variant="overline" tone="muted">
          SHOW
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {PHASE_FILTER_LABELS.map((option) => (
            <Chip
              key={option.id}
              label={option.label}
              selected={phase === option.id}
              onPress={() => onPhase(option.id)}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text variant="overline" tone="muted">
          TAGS
        </Text>
        {tags.length === 0 ? (
          <Text variant="caption" tone="muted">
            None of the loaded photos are tagged yet.
          </Text>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            {tags.map(({ tag, count }) => (
              <Chip
                key={tag}
                label={tag}
                count={count}
                selected={selectedTags.includes(tag)}
                onPress={() => onToggleTag(tag)}
              />
            ))}
          </View>
        )}
        {/* Any or every only means something once two tags are picked. */}
        {selectedTags.length > 1 ? (
          <View style={{ flexDirection: "row", gap: spacing.sm }}>
            <Chip label="Match any tag" selected={logic === "or"} onPress={() => onLogic("or")} />
            <Chip
              label="Match every tag"
              selected={logic === "and"}
              onPress={() => onLogic("and")}
            />
          </View>
        ) : null}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text variant="overline" tone="muted">
          TYPE
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          <Chip label="All" selected={media === "all"} onPress={() => onMedia("all")} />
          <Chip
            label="Photos only"
            selected={media === "photos"}
            onPress={() => onMedia("photos")}
          />
          <Chip
            label="Videos only"
            selected={media === "videos"}
            onPress={() => onMedia("videos")}
          />
        </View>
        {!hasVideos ? (
          <Text variant="caption" tone="muted">
            No site videos on this project yet.
          </Text>
        ) : null}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text variant="overline" tone="muted">
          PHOTO SIZE
        </Text>
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Chip label="Small" selected={size === "sm"} onPress={() => onSize("sm")} />
          <Chip label="Medium" selected={size === "md"} onPress={() => onSize("md")} />
          <Chip label="Large" selected={size === "lg"} onPress={() => onSize("lg")} />
        </View>
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text variant="overline" tone="muted">
          ORDER
        </Text>
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Chip
            label="Newest first"
            selected={order === "newest"}
            onPress={() => onOrder("newest")}
          />
          <Chip
            label="Oldest first"
            selected={order === "oldest"}
            onPress={() => onOrder("oldest")}
          />
        </View>
      </View>
    </Sheet>
  );
}

/** A chip per day on the job. A long job shows its months, each opening to its days. */
function DayChoices({
  days,
  day,
  onDay,
}: {
  days: SiteDay[];
  day: string | null;
  onDay: (next: string | null) => void;
}) {
  const months = siteDayMonths(days);
  const [openMonth, setOpenMonth] = useState<string | null>(day?.slice(0, 7) ?? null);
  const shown = months ? (months.find((month) => month.key === openMonth)?.days ?? []) : days;
  const dayChips = shown.map((entry) => (
    <Chip
      key={entry.date}
      label={siteDayLabel(entry.date, days)}
      count={entry.count}
      selected={day === entry.date}
      onPress={() => onDay(day === entry.date ? null : entry.date)}
    />
  ));
  const row = { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm } as const;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text variant="overline" tone="muted">
        DAY
      </Text>
      <View style={row}>
        <Chip label="All days" selected={day === null} onPress={() => onDay(null)} />
        {months
          ? months.map((month) => (
              <Chip
                key={month.key}
                label={month.label}
                selected={openMonth === month.key}
                onPress={() => setOpenMonth(openMonth === month.key ? null : month.key)}
              />
            ))
          : dayChips}
      </View>
      {months && shown.length > 0 ? (
        <View style={[row, { paddingLeft: spacing.md }]}>{dayChips}</View>
      ) : null}
    </View>
  );
}

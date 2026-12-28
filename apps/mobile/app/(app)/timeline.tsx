import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Image } from "expo-image";
import { router, Stack } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { listTimelineActivity } from "@/api/timeline";
import {
  byDate,
  dayHeading,
  dayInWords,
  isFutureMonth,
  monthBars,
  monthLabel,
  monthRange,
  monthSummary,
  shiftMonth,
  stepDay,
  thisMonth,
  type Month,
} from "@/api/timeline-view";
import { PhotoDayChart } from "@/components/PhotoDayChart";
import { radius, spacing, useTheme } from "@/theme";
import { ChartColumn, ChevronLeft, ChevronRight, Images } from "@/ui/icons";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Screen,
  SkeletonList,
  Text,
} from "@/ui";

/**
 * Daily Pulse: the pulse of the business, as photos taken per day. Called
 * Timeline until 2026-12-28, and still so in the route and the code.
 *
 * One month at a time, a bar for each day, with a tapped day opening below it.
 * A bar chart and not a month grid (Aj, 2026-12-28): the shaded grid looked like
 * the calendar, which is where work is booked, and shading does not say how much
 * busier one day was than another.
 *
 * Counts come from the server aggregate rather than from downloading photos and
 * counting them. A busy month overruns any row limit, and a count that has
 * quietly come up short is worse than no count.
 */
export default function TimelineScreen() {
  const theme = useTheme();
  const [month, setMonth] = useState<Month>(() => thisMonth());
  const [selected, setSelected] = useState<string | null>(null);

  const range = useMemo(() => monthRange(month), [month]);

  const query = useQuery({
    queryKey: ["timeline", range.from, range.to],
    queryFn: () => listTimelineActivity(range),
    // A month that has already been drawn does not change often, and paging
    // back and forth is the normal way this screen is used.
    staleTime: 5 * 60 * 1000,
  });

  /*
   * Its own memo, not a `?? []` inline. A fresh array literal per render
   * changes the identity of every dependency list it appears in, which
   * re-derives every bar on each tap of a day.
   */
  const days = useMemo(() => query.data?.days ?? [], [query.data]);
  const index = useMemo(() => byDate(days), [days]);
  const bars = useMemo(() => monthBars(month, days), [month, days]);
  const summary = monthSummary(days, query.data?.capped ?? false);

  const selectedDay = selected ? index.get(selected) : undefined;

  const empty = days.length === 0 && !query.isLoading && !query.error;
  const before = selected ? stepDay(bars, selected, -1) : null;
  const after = selected ? stepDay(bars, selected, 1) : null;

  return (
    <>
      <Stack.Screen options={{ title: "Daily Pulse" }} />

      <Screen
        scroll
        padded={false}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        bottomInset={spacing.xxl}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.lg,
          }}
        >
          <IconButton
            icon={ChevronLeft}
            accessibilityLabel="Previous month"
            surface={false}
            onPress={() => {
              setSelected(null);
              setMonth((current) => shiftMonth(current, -1));
            }}
          />
          <Text variant="bodyStrong">{monthLabel(month)}</Text>
          <IconButton
            icon={ChevronRight}
            accessibilityLabel="Next month"
            surface={false}
            /*
              Disabled at the current month. There are no photos in the future,
              and letting somebody page into empty months reads as the app
              failing to load rather than as there being nothing there.
            */
            disabled={isFutureMonth(month)}
            onPress={() => {
              setSelected(null);
              setMonth((current) => shiftMonth(current, 1));
            }}
          />
        </View>

        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
          {query.isLoading ? (
            <SkeletonList rows={5} />
          ) : query.error ? (
            <ErrorState
              title="Could not load Daily Pulse"
              message={query.error instanceof Error ? query.error.message : undefined}
              onRetry={() => void query.refetch()}
            />
          ) : empty ? null : (
            <>
              <PhotoDayChart bars={bars} selected={selected} onSelect={setSelected} />
              <Text variant="caption" tone="muted" style={{ paddingTop: spacing.sm }}>
                {summary.text}
                {query.data?.capped ? " (a floor, the month is busier than the limit)" : ""}
                {selected ? "" : ". Tap a bar to see that day."}
              </Text>
            </>
          )}
        </View>

        {selected ? (
          <>
            {/*
              Steps between the days that have photos: neighbouring bars are
              closer together than a fingertip.
            */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: spacing.lg,
              }}
            >
              <IconButton
                icon={ChevronLeft}
                accessibilityLabel="Previous day with photos"
                surface={false}
                disabled={!before}
                onPress={() => setSelected(before)}
              />
              <Text variant="bodyStrong">{dayInWords(selected)}</Text>
              <IconButton
                icon={ChevronRight}
                accessibilityLabel="Next day with photos"
                surface={false}
                disabled={!after}
                onPress={() => setSelected(after)}
              />
            </View>
            <View style={{ paddingHorizontal: spacing.lg }}>
              <Card>
                <View style={{ gap: spacing.md }}>
                  {selectedDay?.coverUrl ? (
                    <Image
                      source={{ uri: selectedDay.coverUrl }}
                      style={{
                        width: "100%",
                        aspectRatio: 16 / 9,
                        borderRadius: radius.md,
                        backgroundColor: theme.colors.secondary,
                      }}
                      contentFit="cover"
                    />
                  ) : null}

                  <Text variant="bodyStrong">{dayHeading(selectedDay)}</Text>

                  {selectedDay && selectedDay.projectNames.length > 0 ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
                      {selectedDay.projectNames.map((name) => (
                        <Badge key={name} label={name} tone="neutral" variant="outline" />
                      ))}
                    </View>
                  ) : null}

                  {selectedDay && selectedDay.photoCount > 0 ? (
                    /*
                      Opens the library filtered to this one day, not the whole
                      library: the day was the question. The library buckets a
                      photo by when it was taken, as this chart does, so the
                      photos it shows are the ones counted here.
                    */
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open the photos from ${dayInWords(selected)}`}
                      onPress={() =>
                        router.push({
                          pathname: "/gallery",
                          params: { from: selected, to: selected, nonce: String(Date.now()) },
                        })
                      }
                      style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}
                    >
                      <Icon icon={Images} size="md" tone="primary" />
                      <Text variant="body" tone="primary">
                        {`See ${selectedDay.photoCount === 1 ? "this photo" : `these ${selectedDay.photoCount} photos`}`}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </Card>
            </View>
          </>
        ) : empty ? (
          <EmptyState
            icon={ChartColumn}
            title="Nothing captured this month"
            body="Page back to a month you were on site, or take some photos and they will appear here the same day."
          />
        ) : null}
      </Screen>
    </>
  );
}

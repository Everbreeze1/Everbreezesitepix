import { useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { projectDisplayName } from "@everlumen/shared";
import { formatAddress, listProjects, type ProjectListItem } from "@/api/projects";
import { commonMarks, matchingMarks, projectSearchRank } from "@/api/project-search";
import { listProjectTagNames } from "@/api/project-tags";
import { withMenu } from "@/components/AppMenu";
import { LabelChip, useLabelCatalog } from "@/components/ProjectLabels";
import { cardTitle } from "@/components/ProjectListCard";
import { spacing, useLayout, useTheme } from "@/theme";
import { ChevronRight, Search } from "@/ui/icons";
import { Badge, Card, EmptyState, ErrorState, Icon, SearchField, SkeletonList, Text } from "@/ui";

/** Labels and tags offered before anything is typed. */
const SUGGESTIONS = 12;
/** Chips on one result: the ones that matched, then the rest while there is room. */
const CHIPS_PER_RESULT = 3;

/**
 * Find a project from any page, by name, address, label or tag.
 *
 * Reached from the magnifier beside the menu. It is a page rather than a sheet,
 * so Back from a project returns to the results, and Back again to wherever the
 * search began. Archived jobs are included and say so: somebody searching for a
 * job by name wants it wherever it is filed.
 */
export default function SearchScreen() {
  const theme = useTheme();
  const { safeSide } = useLayout();
  const [search, setSearch] = useState("");
  const { colorOf } = useLabelCatalog();

  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: listProjects });
  const tagsQuery = useQuery({
    queryKey: ["project-tag-names"],
    queryFn: listProjectTagNames,
    staleTime: 60_000,
  });

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const tags = tagsQuery.data;
  const searching = search.trim().length > 0;

  const results = useMemo(() => {
    // Nothing typed: the jobs last worked on, without the archived ones.
    if (!searching) return projects.filter((project) => !project.archived);
    return projects
      .map((project) => ({
        project,
        rank: projectSearchRank(
          {
            name: projectDisplayName(project),
            client: project.client_name,
            address: formatAddress(project),
            labels: project.labels,
            tags: tags?.[project.id],
          },
          search,
        ),
      }))
      .filter((hit): hit is { project: ProjectListItem; rank: number } => hit.rank !== null)
      .sort(
        (a, b) =>
          Number(Boolean(a.project.archived)) - Number(Boolean(b.project.archived)) ||
          a.rank - b.rank,
      )
      .map((hit) => hit.project);
  }, [projects, tags, search, searching]);

  const suggestions = useMemo(
    () =>
      commonMarks(
        projects
          .filter((project) => !project.archived)
          .map((project) => ({ labels: project.labels, tags: tags?.[project.id] })),
        SUGGESTIONS,
      ),
    [projects, tags],
  );

  const chipColor = (name: string, kind: "label" | "tag") =>
    kind === "label" ? colorOf(name) : theme.colors.mutedForeground;

  return (
    <View
      style={{ flex: 1, paddingHorizontal: safeSide, backgroundColor: theme.colors.background }}
    >
      {/* No search button here: it would open this page on top of itself. */}
      <Stack.Screen
        options={{ title: "Find a project", headerRight: withMenu(undefined, { search: false }) }}
      />

      <View style={{ paddingTop: spacing.sm, paddingBottom: spacing.sm, gap: spacing.sm }}>
        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Name, address, label or tag"
          accessibilityLabel="Search projects"
          autoFocus
        />
        {tagsQuery.isError ? (
          <Text variant="caption" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
            Tags could not be loaded, so this searches names, addresses and labels only.
          </Text>
        ) : null}
      </View>

      {projectsQuery.isLoading ? (
        <SkeletonList rows={6} />
      ) : projectsQuery.error && projects.length === 0 ? (
        <ErrorState
          message={
            projectsQuery.error instanceof Error
              ? projectsQuery.error.message
              : "Failed to load projects"
          }
          onRetry={() => void projectsQuery.refetch()}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.xxl,
            gap: spacing.sm,
            flexGrow: 1,
          }}
          ListHeaderComponent={
            searching ? null : (
              <View style={{ gap: spacing.md, paddingTop: spacing.sm }}>
                {suggestions.length > 0 ? (
                  <>
                    <Text variant="overline" tone="muted">
                      LABELS AND TAGS
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                      {suggestions.map((mark) => (
                        <Pressable
                          key={`${mark.kind}-${mark.name}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Find projects with the ${mark.kind} ${mark.name}`}
                          onPress={() => setSearch(mark.name)}
                          hitSlop={4}
                          style={({ pressed }) => ({
                            minHeight: 40,
                            justifyContent: "center",
                            opacity: pressed ? 0.6 : 1,
                          })}
                        >
                          <LabelChip
                            name={mark.kind === "tag" ? `#${mark.name}` : mark.name}
                            color={chipColor(mark.name, mark.kind)}
                          />
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : null}
                {results.length > 0 ? (
                  <Text variant="overline" tone="muted">
                    RECENT PROJECTS
                  </Text>
                ) : null}
              </View>
            )
          }
          ListEmptyComponent={
            searching && tagsQuery.isLoading ? (
              // A tag could still match; "nothing" would be a guess.
              <SkeletonList rows={3} />
            ) : searching ? (
              <EmptyState
                icon={Search}
                title="No project matches"
                body="Check the spelling, or try part of the name, the street, a label or a tag."
              />
            ) : (
              <EmptyState
                icon={Search}
                title="No projects yet"
                body="Once there is a project, find it here by name, address, label or tag."
              />
            )
          }
          renderItem={({ item }) => {
            const labels = item.labels ?? [];
            const own = tags?.[item.id] ?? [];
            const chips = [
              ...matchingMarks(labels, search).map((name) => ({ name, kind: "label" as const })),
              ...matchingMarks(own, search).map((name) => ({ name, kind: "tag" as const })),
              ...labels.map((name) => ({ name, kind: "label" as const })),
              ...own.map((name) => ({ name, kind: "tag" as const })),
            ].filter(
              (chip, index, all) =>
                all.findIndex((other) => other.kind === chip.kind && other.name === chip.name) ===
                index,
            );
            return (
              <ResultCard
                project={item}
                chips={chips.slice(0, CHIPS_PER_RESULT).map((chip) => ({
                  name: chip.kind === "tag" ? `#${chip.name}` : chip.name,
                  color: chipColor(chip.name, chip.kind),
                }))}
              />
            );
          }}
        />
      )}
    </View>
  );
}

function ResultCard({
  project,
  chips,
}: {
  project: ProjectListItem;
  chips: { name: string; color: string }[];
}) {
  const title = cardTitle(project);
  const address = formatAddress(project);
  return (
    <Card
      onPress={() => router.push(`/project/${project.id}`)}
      accessibilityLabel={[
        title,
        address,
        project.archived ? "Archived" : null,
        ...chips.map((chip) => chip.name),
      ]
        .filter(Boolean)
        .join(", ")}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {title}
          </Text>
          {address ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {address}
            </Text>
          ) : null}
          {chips.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
              {chips.map((chip) => (
                <LabelChip key={chip.name} name={chip.name} color={chip.color} size="sm" />
              ))}
            </View>
          ) : null}
        </View>
        {project.archived ? <Badge label="Archived" tone="neutral" /> : null}
        <Icon icon={ChevronRight} size="sm" tone="muted" />
      </View>
    </Card>
  );
}

import { useMemo, useState } from "react";
import { CalendarClock, FolderPlus, Plus, Search } from "@/ui/icons";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { formatCalendarDate, PROJECT_STATUS_LABELS, projectDisplayName } from "@everlumen/shared";
import { formatAddress, listProjects } from "@/api/projects";
import { listProjectBoards } from "@/api/pipelines";
import type { PipelineStage } from "@/api/pipeline-view";
import { projectSearchRank } from "@/api/project-search";
import { listProjectTagNames } from "@/api/project-tags";
import { listProjectCardExtras } from "@/api/project-cards";
import { listProjectFilterFacts } from "@/api/project-filters";
import {
  EMPTY_PROJECT_FILTERS,
  activeProjectFilterCount,
  matchesProjectFilters,
  needsProjectFacts,
  projectFilterChips,
  withoutProjectFilterChip,
  type ProjectFilters,
} from "@/api/project-filters-view";
import { listCrewCandidates } from "@/api/project-assignees";
import { crewName } from "@/api/project-assignees-view";
import { cardColumns } from "@/api/project-cards-view";
import { MenuButton } from "@/components/AppMenu";
import { ActionRail } from "@/components/ActionRail";
import { QueueBanner } from "@/components/QueueBanner";
import { useLabelCatalog } from "@/components/ProjectLabels";
import { FilterGlyph } from "@/components/ProjectGlyphs";
import { useProjectCrews } from "@/components/ProjectCrewAvatars";
import { ProjectListCard } from "@/components/ProjectListCard";
import {
  ActiveFilterChips,
  ProjectFilterSheet,
  type ArchiveMode,
  type FilterPane,
} from "@/components/ProjectFilterSheet";
import {
  DateFilterPill,
  ProjectFilterPills,
  type ProjectFilterOption,
} from "@/components/ProjectStatusPill";
import { HIT_TARGET, spacing, useLayout, useTheme } from "@/theme";
import { EmptyState, ErrorState, IconButton, PageHeader, SearchField, SkeletonList } from "@/ui";
import { useTabBack } from "@/lib/navigation";
import { useRefreshProjectsOnFocus } from "@/lib/use-refresh-projects";
import { useMyPermissions } from "@/lib/use-access";

/*
 * "archived" is not a status, it is the `archived` flag. It sits in the same
 * row because that is where the web puts it, and so an archived job has one
 * place to be found rather than being mixed in among the live ones under All.
 */
type StatusFilter = "all" | "active" | "on_hold" | "completed" | "archived";

/** What a card shows when its photos could not be read at all. */
const FAILED = { urls: [], count: null, latestAt: null, stageId: null };

export default function ProjectsScreen() {
  const { can } = useMyPermissions();
  const tabBack = useTabBack();
  const theme = useTheme();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  /*
   * The search field is behind the magnifier rather than always open, so the
   * first screen of jobs starts under the filter row instead of under a field
   * most visits never type into. It stays open while it holds text: hiding a
   * field that is still filtering the list is how a list looks broken.
   */
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterSheet, setFilterSheet] = useState(false);
  // Which pane the sheet opens on: the Date pill goes straight to its own.
  const [filterPane, setFilterPane] = useState<FilterPane>("views");
  const openFilters = (pane: FilterPane) => {
    setFilterPane(pane);
    setFilterSheet(true);
  };
  // Only a pull shows the spinner; the quiet refresh on return does not.
  const [pulling, setPulling] = useState(false);
  /*
   * The web's Filters popover refinements (Views, Stage, Tags, Labels, People,
   * Date), composed with the status row above rather than replacing it.
   */
  const [filters, setFilters] = useState<ProjectFilters>(EMPTY_PROJECT_FILTERS);
  const filterCount = activeProjectFilterCount(filters) + (filters.includeArchived ? 1 : 0);
  const archiveMode: ArchiveMode =
    status === "archived" ? "only" : filters.includeArchived ? "include" : "hide";

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects,
  });

  useRefreshProjectsOnFocus();

  const all = useMemo(() => data ?? [], [data]);

  /*
   * Crews for the whole list in one round trip, keyed on the ids so a rename or
   * a status change does not refetch every card's avatars. Sorted, because the
   * list reorders whenever a job is worked on and that is not a new set.
   */
  const projectIds = useMemo(() => all.map((project) => project.id).sort(), [all]);
  const newestActivity = all[0]?.last_activity_at ?? null;
  const crews = useProjectCrews(projectIds);

  /*
   * Photos for every card in one read (plus one signing batch), keyed on the
   * ids like the crews. Separate from the list query so the cards draw the
   * moment the jobs arrive and the strips fill in behind them; a failure here
   * leaves the strips saying so and the jobs still reachable. The newest
   * activity is in the key so a fresh photo reaches its card; the old strips
   * stay up while it loads.
   */
  const extrasQuery = useQuery({
    queryKey: ["project-card-extras", projectIds.join(","), newestActivity],
    queryFn: () => listProjectCardExtras(projectIds),
    enabled: projectIds.length > 0,
    placeholderData: keepPreviousData,
    // Signed URLs last an hour; refetching well inside that keeps them live.
    staleTime: 10 * 60 * 1000,
  });
  const extras = extrasQuery.data;

  // Same key as the status chip and the Pipelines screen: one shared fetch.
  const boardsQuery = useQuery({
    queryKey: ["project-boards"],
    queryFn: listProjectBoards,
    staleTime: 60_000,
  });
  const stages = useMemo(() => {
    const out: Record<string, PipelineStage> = {};
    for (const board of boardsQuery.data ?? []) {
      for (const stage of board.stages ?? []) out[stage.id] = stage;
    }
    return out;
  }, [boardsQuery.data]);

  const { colorOf, rows: labelRows } = useLabelCatalog();

  /*
   * Creators, stages, tags and photo contributors: read only once the
   * sheet is open or a refinement needs them, so the everyday list pays nothing.
   */
  const factsQuery = useQuery({
    queryKey: ["project-filter-facts"],
    queryFn: listProjectFilterFacts,
    enabled: filterSheet || needsProjectFacts(filters),
    staleTime: 60_000,
  });
  const facts = factsQuery.data;
  const peopleQuery = useQuery({
    queryKey: ["crew-candidates"],
    queryFn: listCrewCandidates,
    enabled: filterSheet || filters.people.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  /* Tag names, read once somebody searches: the same words find the same jobs
     here as on the search page every other header opens. */
  const tagNames = useQuery({
    queryKey: ["project-tag-names"],
    queryFn: listProjectTagNames,
    enabled: searchOpen || search.length > 0,
    staleTime: 60_000,
  }).data;

  /* Everybody who uploaded to or created a job, named from the team roster. */
  const people = useMemo(() => {
    const roster = new Map(
      (peopleQuery.data ?? []).map((person) => [person.userId, crewName(person)]),
    );
    const ids = new Set<string>();
    for (const fact of Object.values(facts?.byProject ?? {})) {
      for (const id of fact.contributorIds) ids.add(id);
      if (fact.created_by) ids.add(fact.created_by);
    }
    return Array.from(ids)
      .map((id) => ({ id, name: roster.get(id) ?? "Teammate" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [facts, peopleQuery.data]);

  const chips = projectFilterChips(filters, {
    stage: (id) => stages[id]?.name ?? "Stage",
    tag: (id) => facts?.tags.find((tag) => tag.id === id)?.name ?? "Tag",
    person: (id) => people.find((person) => person.id === id)?.name ?? "Teammate",
    day: (value) => formatCalendarDate(value, { month: "short", day: "numeric", year: "numeric" }),
  });

  /* One column on a phone, a grid of cards on a tablet. */
  const { width, safeSide } = useLayout();
  const columns = cardColumns(width);
  const gap = spacing.md;
  // Plus the side safe area, so a phone on its side keeps the first column
  // out from under the notch.
  const pad = (columns > 1 ? spacing.xl : spacing.lg) + safeSide;
  const cellWidth = (width - pad * 2 - gap * (columns - 1)) / columns;

  /*
   * Counts come off the unfiltered list, so a chip reading "On hold 3" keeps
   * saying 3 while you are looking at the active ones. Counting the filtered
   * list instead gives every unselected chip a zero, which reads as "there are
   * none" rather than "you are not looking at them".
   */
  const counts = useMemo(() => {
    // Archived jobs are counted once, under Archived, and nowhere else: the
    // other pills describe the live board, as they do on the web.
    const out: Record<string, number> = { all: 0, archived: 0 };
    for (const project of all) {
      if (project.archived) {
        out.archived += 1;
        continue;
      }
      out.all += 1;
      if (project.starred) out.starred = (out.starred ?? 0) + 1;
      out[project.status] = (out[project.status] ?? 0) + 1;
    }
    return out;
  }, [all]);

  /*
   * Most recent to oldest, the order `listProjects` returns, with nothing
   * pinned above it. Starred jobs used to jump the queue, which put a job
   * untouched for months over today's (Aj, 2026-12-31). They keep their star,
   * and Filters has "Starred only".
   */
  const projects = useMemo(() => {
    return all.filter((project) => {
      if (status === "archived") {
        if (!project.archived) return false;
      } else {
        if (project.archived && !filters.includeArchived) return false;
        if (status !== "all" && project.status !== status) return false;
      }
      if (!matchesProjectFilters(project, facts?.byProject[project.id] ?? null, filters)) {
        return false;
      }
      const searchable = {
        name: projectDisplayName(project),
        client: project.client_name,
        address: formatAddress(project),
        labels: project.labels,
        tags: tagNames?.[project.id],
      };
      return projectSearchRank(searchable, search) !== null;
    });
  }, [all, search, status, filters, facts, tagNames]);

  const statusOptions: ProjectFilterOption<StatusFilter>[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "active", label: PROJECT_STATUS_LABELS.active, count: counts.active ?? 0 },
    { id: "on_hold", label: PROJECT_STATUS_LABELS.on_hold, count: counts.on_hold ?? 0 },
    { id: "completed", label: PROJECT_STATUS_LABELS.completed, count: counts.completed ?? 0 },
    { id: "archived", label: "Archived", count: counts.archived ?? 0 },
  ];

  const showSearch = searchOpen || search.length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View
        style={{
          backgroundColor: theme.colors.card,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
        }}
      >
        <PageHeader
          title="Projects"
          menu={<MenuButton />}
          onBack={tabBack}
          actions={
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <IconButton
                icon={CalendarClock}
                accessibilityLabel="Schedule"
                surface={false}
                onPress={() => router.push("/schedule")}
              />
              <IconButton
                icon={Search}
                accessibilityLabel={showSearch ? "Hide search" : "Search projects"}
                surface={false}
                tone={showSearch ? "primary" : "default"}
                onPress={() => {
                  if (showSearch) {
                    setSearch("");
                    setSearchOpen(false);
                  } else {
                    setSearchOpen(true);
                  }
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  filterCount > 0 ? `Filter projects, ${filterCount} on` : "Filter projects"
                }
                onPress={() => openFilters("views")}
                style={({ pressed }) => [styles.glyphButton, { opacity: pressed ? 0.7 : 1 }]}
              >
                <FilterGlyph
                  color={
                    status === "all" && filterCount === 0
                      ? theme.colors.foreground
                      : theme.colors.primary
                  }
                />
              </Pressable>
            </View>
          }
        >
          {showSearch ? (
            <SearchField
              value={search}
              onChangeText={setSearch}
              placeholder="Name, address, label or tag"
              accessibilityLabel="Search projects"
            />
          ) : null}
          <ProjectFilterPills
            options={statusOptions}
            value={status}
            onChange={setStatus}
            label="Filter by status"
            leading={
              <DateFilterPill
                active={Boolean(filters.from || filters.to)}
                onPress={() => openFilters("date")}
              />
            }
          />
          <ActiveFilterChips
            chips={chips}
            onRemove={(key) => setFilters((current) => withoutProjectFilterChip(current, key))}
            onClearAll={() => setFilters(EMPTY_PROJECT_FILTERS)}
          />
        </PageHeader>
      </View>

      <QueueBanner />

      {isLoading ? (
        <SkeletonList rows={6} />
      ) : error ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load projects"}
          onRetry={() => void refetch()}
        />
      ) : (
        <FlatList
          key={`cols-${columns}`}
          data={projects}
          keyExtractor={(item) => item.id}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? { gap } : undefined}
          contentContainerStyle={{
            padding: pad,
            paddingTop: spacing.xl,
            gap,
            // Clears the raised camera button, which overhangs the bar by 22,
            // and the new-project button floating above the last card.
            paddingBottom: 140,
            flexGrow: 1,
          }}
          refreshControl={
            <RefreshControl
              refreshing={pulling}
              onRefresh={() => {
                setPulling(true);
                void refetch().finally(() => setPulling(false));
              }}
              tintColor={theme.colors.mutedForeground}
              colors={[theme.colors.primary]}
            />
          }
          ListEmptyComponent={
            search.trim() || status !== "all" || filterCount > 0 ? (
              <EmptyState
                title="Nothing matches"
                body="Try a different search, or clear your filters to see everything again."
                action={{
                  label: "Clear filters",
                  onPress: () => {
                    setSearch("");
                    setStatus("all");
                    setFilters(EMPTY_PROJECT_FILTERS);
                  },
                }}
              />
            ) : (
              <EmptyState
                icon={FolderPlus}
                title="No projects yet"
                body={
                  can("create_projects")
                    ? "A project is where photos, checklists and walkthroughs get filed. Start one from the site you are standing on."
                    : "Jobs show up here once an owner or manager puts you on one."
                }
                action={
                  can("create_projects")
                    ? {
                        label: "New project",
                        icon: Plus,
                        onPress: () => router.push("/project-new"),
                      }
                    : undefined
                }
              />
            )
          }
          renderItem={({ item }) => {
            const card = extras?.[item.id] ?? (extrasQuery.isError ? FAILED : undefined);
            const stageId = card?.stageId ?? null;
            return (
              <View style={columns > 1 ? { width: cellWidth } : undefined}>
                <ProjectListCard
                  project={item}
                  extras={card}
                  stage={stageId ? (stages[stageId] ?? null) : null}
                  crew={crews[item.id]}
                  colorOf={colorOf}
                  onPress={() => router.push(`/project/${item.id}`)}
                />
              </View>
            );
          }}
        />
      )}

      {/*
        The new-project button floats, like the design's, and hides while the
        list has no jobs at all: the empty state already offers "New project",
        and two controls for one intent is one too many. A filter that matches
        nothing still shows it, since "Nothing matches" offers only a reset.
      */}
      {!can("create_projects") || isLoading || error || all.length === 0 ? null : (
        <ActionRail
          actions={[
            {
              key: "new-project",
              icon: Plus,
              label: "New project",
              onPress: () => router.push("/project-new"),
            },
          ]}
        />
      )}

      <ProjectFilterSheet
        visible={filterSheet}
        initialPane={filterPane}
        value={filters}
        archiveMode={archiveMode}
        facts={facts}
        factsLoading={factsQuery.isLoading}
        boards={boardsQuery.data ?? []}
        labels={labelRows}
        people={people}
        starredCount={counts.starred ?? 0}
        archivedCount={counts.archived ?? 0}
        onClose={() => setFilterSheet(false)}
        onApply={(next, mode) => {
          setFilters(next);
          if (mode === "only") setStatus("archived");
          else if (status === "archived") setStatus("all");
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  glyphButton: {
    width: HIT_TARGET,
    height: HIT_TARGET,
    alignItems: "center",
    justifyContent: "center",
  },
});

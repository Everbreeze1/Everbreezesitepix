import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { projectDisplayName, titleWithinProject } from "@everlumen/shared";
import { getProject } from "@/api/projects";
import { listProjectReports } from "@/api/reports";
import { listProjectReportPages, listReportCardExtras } from "@/api/report-index";
import {
  mergeReportIndex,
  projectReportSubtitle,
  type ReportIndexItem,
} from "@/api/report-index-view";
import { ambiguousReportIds, reportClockTime } from "@/api/report-view";
import { withMenu } from "@/components/AppMenu";
import { GenerateReportSheet } from "@/components/GenerateReportSheet";
import { useReportActions, type ReportMenuTarget } from "@/components/ReportActionsSheet";
import { ReportCard } from "@/components/ReportCard";
import { ReportReader } from "@/components/ReportReader";
import { ReportsSplitView, useReportsTwoPane } from "@/components/ReportsSplitView";
import { radius, spacing, useTheme } from "@/theme";
import { FileText, Plus } from "@/ui/icons";
import { EmptyState, ErrorState, Icon, SkeletonList, Text } from "@/ui";

/**
 * Every report on the job in one list, newest first, each saying how it was
 * made: by AI from the whole job, photos or a walkthrough, or written by hand.
 *
 * The + asks the question the web's New report asks. Tapping a
 * hand-built report opens it ready to read; Edit on it opens the editor. On a
 * tablet the list stays on the left and the report reads beside it. Each row's
 * link, PDF and delete sit behind its kebab, as on the web's Reports list.
 */
export default function ProjectReportsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const twoPane = useReportsTwoPane();
  const [generating, setGenerating] = useState(false);
  const [openReport, setOpenReport] = useState<string | null>(null);

  const queryKey = useMemo(() => ["project-reports", id], [id]);

  const reportsQuery = useQuery({
    queryKey,
    queryFn: () => listProjectReports(id!),
    enabled: Boolean(id),
  });
  const pagesQuery = useQuery({
    queryKey: ["project-report-pages", id],
    queryFn: () => listProjectReportPages(id!),
    enabled: Boolean(id),
  });
  const projectQuery = useQuery({
    queryKey: ["project", id],
    queryFn: () => getProject(id!),
    enabled: Boolean(id),
  });
  const projectName = projectQuery.data ? projectDisplayName(projectQuery.data) : "";

  const reports = useMemo(() => reportsQuery.data ?? [], [reportsQuery.data]);
  const pages = useMemo(() => pagesQuery.data ?? [], [pagesQuery.data]);
  const items = useMemo(
    () =>
      [...mergeReportIndex(reports, [], new Map()), ...pages].sort(
        (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
      ),
    [reports, pages],
  );

  const ambiguous = useMemo(() => ambiguousReportIds(items), [items]);
  // Two with the same title would read as one row twice, so those show a time.
  const subtitle = (item: ReportIndexItem) =>
    ambiguous.has(item.id)
      ? `${projectReportSubtitle(item)}, ${reportClockTime(item.updatedAt)}`
      : projectReportSubtitle(item);

  const openBuilt = (reportId: string) => {
    if (twoPane) setOpenReport(reportId);
    else router.push({ pathname: "/report/[reportId]", params: { reportId, projectId: id! } });
  };
  const editBuilt = (reportId: string) =>
    router.push({ pathname: "/report/edit/[reportId]", params: { reportId, projectId: id! } });

  const reportIds = useMemo(() => reports.map((report) => report.id), [reports]);
  // Photos and blueprint chips fill in after the words, and never block them.
  const extrasQuery = useQuery({
    queryKey: ["project-reports-extras", reportIds.join(",")],
    queryFn: () => listReportCardExtras(reportIds),
    enabled: reportIds.length > 0,
    staleTime: 30 * 60 * 1000,
  });

  const menu = useReportActions({
    onOpen: (item: ReportMenuTarget) =>
      item.kind === "page"
        ? router.push({ pathname: "/page/[pageId]", params: { pageId: item.id } })
        : openBuilt(item.id),
    onEdit: (item) => editBuilt(item.id),
    onDeleted: (item) => {
      if (openReport === item.id) setOpenReport(null);
    },
  });

  const refetch = () => {
    void reportsQuery.refetch();
    void pagesQuery.refetch();
  };

  const loading = reportsQuery.isLoading && pagesQuery.isLoading;
  const empty = reports.length === 0 && pages.length === 0;

  const list = loading ? (
    <SkeletonList rows={4} />
  ) : reportsQuery.error ? (
    <ErrorState
      title="Could not load reports"
      message={reportsQuery.error instanceof Error ? reportsQuery.error.message : undefined}
      onRetry={refetch}
    />
  ) : (
    <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.sm }}>
      {empty ? (
        <EmptyState
          icon={FileText}
          title="No reports yet"
          body="Write one yourself from a template, or have AI write the first draft from your photos."
          action={{ label: "New report", onPress: () => setGenerating(true), icon: Plus }}
        />
      ) : null}

      {pagesQuery.error ? (
        <Text variant="caption" tone="muted">
          Some reports could not be loaded just now. Pull to refresh.
        </Text>
      ) : null}

      {items.map((item) =>
        item.kind === "page" ? (
          <ReportCard
            key={item.id}
            title={titleWithinProject(item.title, projectName)}
            subtitle={subtitle(item)}
            status={item.status}
            isPage
            onPress={() => router.push({ pathname: "/page/[pageId]", params: { pageId: item.id } })}
            onMenu={() => menu.open(item)}
          />
        ) : (
          <ReportCard
            key={item.id}
            title={titleWithinProject(item.title, projectQuery.data?.name)}
            subtitle={subtitle(item)}
            status={item.status}
            selected={twoPane && openReport === item.id}
            thumbUri={extrasQuery.data?.thumbs[item.id]}
            blueprint={extrasQuery.data?.blueprints[item.id]}
            onPress={() => openBuilt(item.id)}
            onMenu={() => menu.open({ ...item, kind: "report" })}
          />
        ),
      )}
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: "Reports",
          headerRight: withMenu(() => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New report"
              onPress={() => setGenerating(true)}
              style={({ pressed }) => ({
                width: 40,
                height: 40,
                borderRadius: radius.pill,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.colors.accent,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Icon icon={Plus} size="md" tone="primary" />
            </Pressable>
          )),
        }}
      />

      <ReportsSplitView
        list={list}
        refreshing={reportsQuery.isRefetching || pagesQuery.isRefetching}
        onRefresh={refetch}
        detail={
          openReport ? (
            <ReportReader
              key={openReport}
              reportId={openReport}
              projectId={id}
              onEdit={() => editBuilt(openReport)}
              onDeleted={() => setOpenReport(null)}
            />
          ) : null
        }
      />

      {menu.sheet}

      {generating && id ? (
        <GenerateReportSheet
          projectId={id}
          projectName={projectName}
          onClose={() => setGenerating(false)}
          onOpenBuiltReport={(report) => {
            // A new report is empty: straight to the editor, with it open
            // beside the list on a tablet for when Done comes back.
            if (twoPane) setOpenReport(report.id);
            editBuilt(report.id);
          }}
        />
      ) : null}
    </>
  );
}

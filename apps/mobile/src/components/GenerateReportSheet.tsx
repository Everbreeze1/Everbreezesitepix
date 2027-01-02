import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { relativeTime, type NewKind } from "@everlumen/shared";
import { createPage } from "@/api/pages";
import {
  generateFullReport,
  getTemplateGateFacts,
  type BuiltReport,
  type BuiltReportStart,
} from "@/api/report-builder";
import {
  generateOptions,
  generatePhotoError,
  MAX_GENERATE_PHOTOS,
  templatesLockedFor,
  type GenerateKind,
  type GenerateScope,
  type PhotosPerPage,
} from "@/api/report-builder-view";
import { reportAiWarning } from "@/api/report-view";
import type { AttachablePhoto } from "@/api/photo-selection-view";
import { createReportFromWalkthrough, listMyRecordedWalkthroughs } from "@/api/walkthroughs";
import { markNewReport } from "@/lib/new-reports";
import { radius, spacing, useTheme } from "@/theme";
import {
  ClipboardCheck,
  FileText,
  Images,
  Library,
  Lock,
  PenLine,
  Sparkles,
  Video,
} from "@/ui/icons";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Icon,
  ListGroup,
  ListRow,
  RowDivider,
  Sheet,
  SkeletonList,
  Text,
  type LucideIcon,
} from "@/ui";
import { TemplatePickerSheet } from "@/ui/TemplatePickerSheet";
import { NewBuiltReportSheet } from "./NewBuiltReportSheet";
import { PhotosPerPagePicker } from "./ReportControls";
import { ReportPhotoPickerSheet } from "./ReportPhotoPickerSheet";

const ICONS: Record<GenerateKind, LucideIcon> = {
  new_report: ClipboardCheck,
  blank_report: PenLine,
  report_template: Library,
  full_report: Sparkles,
  photo_report: Images,
  walkthrough_report: Video,
  template: Library,
  blank_page: FileText,
};

type Step =
  | "menu"
  | "full_report"
  | "photo_report"
  | "built_report"
  | "report_template"
  | "walkthrough_report"
  | "template"
  | null;

/**
 * New report, and the project's Create menu, for one job.
 *
 * New report asks the web's question in the web's words: write it myself, or
 * have AI write it. Each kind that needs photos
 * picks them first; each that needs a template picks it first; the result
 * opens straight away.
 *
 * Mounted only while in use: the parent renders it when somebody asks for a new
 * report and unmounts it on close, so every open starts from the menu.
 */
export function GenerateReportSheet({
  projectId,
  projectName,
  scope: openedAs = "reports",
  title: openedTitle = "New report",
  photoIds,
  attachPhotos,
  onClose,
  onOpenBuiltReport,
}: {
  projectId: string;
  projectName: string;
  scope?: GenerateScope;
  /** "Create" when it is the project header's menu, which also makes documents. */
  title?: string;
  /**
   * Photos already chosen, from a selection on a grid. The kinds that pick
   * photos open with these ticked, as the web's menu does from its bulk bar,
   * rather than asking for the photos twice.
   */
  photoIds?: string[];
  /** The same photos, to file into a report written by hand. */
  attachPhotos?: readonly AttachablePhoto[];
  onClose: () => void;
  /** Where a hand-built report opens. Defaults to its own screen. */
  onOpenBuiltReport?: (report: BuiltReport) => void;
}) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("menu");
  const [scope, setScope] = useState(openedAs);
  const [start, setStart] = useState<BuiltReportStart | undefined>();
  const title = scope === openedAs ? openedTitle : "New report";
  const [perPage, setPerPage] = useState<PhotosPerPage>(2);
  const [failure, setFailure] = useState<string | null>(null);

  const gate = useQuery({
    queryKey: ["report-template-gate"],
    queryFn: getTemplateGateFacts,
    staleTime: 10 * 60 * 1000,
  });
  const templatesLocked = templatesLockedFor(gate.data);

  /*
   * One modal at a time. iOS will not present a second modal while the first
   * is still animating out and drops it without a word, so the menu closes and
   * the next step opens a moment later.
   */
  const goTo = (next: Step) => {
    setStep(null);
    setTimeout(() => setStep(next), 350);
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["all-reports"] });
    void queryClient.invalidateQueries({ queryKey: ["project-reports", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-report-pages", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["document-tree", projectId] });
  };

  /** Leaving a new report asks whether to save or discard it. */
  const openReport = (reportId: string, isNew = true) => {
    if (isNew) markNewReport(reportId);
    refresh();
    onClose();
    router.push({ pathname: "/report/[reportId]", params: { reportId, projectId } });
  };

  const openPage = (pageId: string, kind: NewKind) => {
    markNewReport(pageId, kind);
    refresh();
    onClose();
    router.push({ pathname: "/page/[pageId]", params: { pageId } });
  };

  const fail = (fallback: string) => (error: unknown) =>
    setFailure(error instanceof Error ? error.message : fallback);

  /* The whole job when no photos are given. */
  const aiReport = useMutation({
    mutationFn: (chosen?: string[]) =>
      generateFullReport({
        projectId,
        photoIds: chosen,
        photosPerPage: perPage,
        idempotencyKey: randomUUID(),
      }),
    onSuccess: (result) => {
      const warning = reportAiWarning(result);
      if (warning) Alert.alert("Created without AI text", warning);
      openReport(result.reportId);
    },
    onError: fail("Could not write the report."),
  });

  const blank = useMutation({
    mutationFn: () => createPage({ projectId, template: "blank" }),
    onSuccess: (page) => openPage(page.id, "document"),
    onError: fail("Could not create the page."),
  });

  // Only your own: the server writes a report for the person who recorded it.
  const walkthroughs = useQuery({
    queryKey: ["report-walkthroughs", projectId],
    queryFn: () => listMyRecordedWalkthroughs(projectId),
    enabled: step === "walkthrough_report",
  });

  const fromWalkthrough = useMutation({
    mutationFn: (walkthroughId: string) => createReportFromWalkthrough(walkthroughId, perPage),
    onSuccess: ({ reportId, alreadyExisted }) => {
      if (!reportId) return setFailure("Could not write the report.");
      openReport(reportId, !alreadyExisted);
    },
    onError: fail("Could not write the report."),
  });

  const busy = blank.isPending;

  const choose = (kind: GenerateKind) => {
    setFailure(null);
    switch (kind) {
      case "new_report":
        setScope("reports");
        return;
      case "blank_report":
        setStart(undefined);
        goTo("built_report");
        return;
      case "walkthrough_report":
        if (templatesLocked) {
          Alert.alert(
            "Walkthroughs are on Pro and Team",
            "You can still have AI write a report from the whole job or from photos.",
          );
          return;
        }
        goTo("walkthrough_report");
        return;
      case "blank_page":
        blank.mutate();
        return;
      case "report_template":
      case "template":
        if (templatesLocked) {
          Alert.alert(
            "Templates are on Pro and Team",
            "Starter builds documents and reports by hand, with every layout control still available.",
          );
          return;
        }
        goTo(kind);
        return;
      default:
        goTo(kind);
    }
  };

  const options = generateOptions(scope);

  return (
    <>
      <Sheet
        visible={step === "menu"}
        onClose={onClose}
        title={title}
        subtitle={projectName || undefined}
      >
        <View style={{ gap: spacing.xs }}>
          {failure ? (
            <Text variant="caption" tone="destructive" style={{ marginBottom: spacing.sm }}>
              {failure}
            </Text>
          ) : null}
          {options.map((option, index) => {
            const newGroup = index === 0 || options[index - 1].group !== option.group;
            const lockedRow = option.pro && templatesLocked;
            const running = option.kind === "blank_page" && blank.isPending;
            return (
              <View key={option.kind}>
                {newGroup ? (
                  <Text
                    variant="overline"
                    tone="muted"
                    style={{ marginTop: index === 0 ? 0 : spacing.md, marginBottom: spacing.xs }}
                  >
                    {option.group.toUpperCase()}
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={option.title}
                  accessibilityHint={option.description}
                  accessibilityState={{ disabled: busy, busy: running }}
                  disabled={busy}
                  onPress={() => choose(option.kind)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.md,
                    minHeight: 60,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                    borderRadius: radius.md,
                    opacity: busy && !running ? 0.45 : 1,
                    backgroundColor: pressed ? theme.colors.secondary : "transparent",
                  })}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: radius.md,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: theme.colors.accent,
                    }}
                  >
                    {running ? (
                      <ActivityIndicator color={theme.colors.primary} />
                    ) : (
                      <Icon icon={lockedRow ? Lock : ICONS[option.kind]} size="md" tone="primary" />
                    )}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                      <Text variant="bodyStrong">{running ? "Creating" : option.title}</Text>
                      {lockedRow ? <Badge label="Pro" tone="neutral" variant="outline" /> : null}
                    </View>
                    <Text variant="caption" tone="muted">
                      {option.description}
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      </Sheet>

      <Sheet
        visible={step === "full_report"}
        onClose={() => (aiReport.isPending ? undefined : onClose())}
        title="The whole job"
        subtitle="AI reads every photo, label and note on this project"
      >
        <View style={{ gap: spacing.md }}>
          <PhotosPerPagePicker value={perPage} onChange={setPerPage} />
          {failure ? (
            <Text variant="caption" tone="destructive">
              {failure}
            </Text>
          ) : null}
          <Button
            label={aiReport.isPending ? "Writing. This can take a minute." : "Write the report"}
            icon={Sparkles}
            fullWidth
            loading={aiReport.isPending}
            disabled={aiReport.isPending}
            onPress={() => {
              setFailure(null);
              aiReport.mutate(undefined);
            }}
          />
        </View>
      </Sheet>

      <ReportPhotoPickerSheet
        visible={step === "photo_report"}
        projectId={projectId}
        title="Photos for the report"
        initial={photoIds}
        max={MAX_GENERATE_PHOTOS}
        confirmLabel={aiReport.isPending ? "Writing the report" : "Write the report"}
        busy={aiReport.isPending}
        options={
          <View style={{ gap: spacing.sm }}>
            <PhotosPerPagePicker value={perPage} onChange={setPerPage} />
            {failure ? (
              <Text variant="caption" tone="destructive">
                {failure}
              </Text>
            ) : null}
          </View>
        }
        onClose={() => (aiReport.isPending ? undefined : onClose())}
        onDone={(ids) => {
          const bad = generatePhotoError(ids.length);
          if (bad) setFailure(bad);
          else aiReport.mutate(ids);
        }}
      />

      {/* Keyed by its start, so it fills in from the template just picked. */}
      <NewBuiltReportSheet
        key={startKey(start)}
        visible={step === "built_report"}
        projectId={projectId}
        projectName={projectName}
        start={start}
        attachPhotos={attachPhotos}
        onClose={onClose}
        onCreated={(report) => {
          markNewReport(report.id);
          refresh();
          onClose();
          if (onOpenBuiltReport) onOpenBuiltReport(report);
          else
            // A new report has nothing to read yet: straight to the editor.
            router.push({
              pathname: "/report/edit/[reportId]",
              params: { reportId: report.id, projectId: report.project_id },
            });
        }}
      />

      <Sheet
        visible={step === "walkthrough_report"}
        onClose={() => (fromWalkthrough.isPending ? undefined : onClose())}
        title="Which walkthrough?"
        subtitle="AI writes the report from what you said and the photos you took"
      >
        {failure ? (
          <Text variant="caption" tone="destructive" style={{ marginBottom: spacing.sm }}>
            {failure}
          </Text>
        ) : null}
        <View style={{ marginBottom: spacing.md }}>
          <PhotosPerPagePicker value={perPage} onChange={setPerPage} />
        </View>
        {walkthroughs.isLoading ? (
          <SkeletonList rows={3} />
        ) : walkthroughs.error ? (
          <ErrorState
            title="Could not load your walkthroughs"
            onRetry={() => void walkthroughs.refetch()}
          />
        ) : (walkthroughs.data ?? []).length === 0 ? (
          <EmptyState
            icon={Video}
            title="No walkthroughs yet"
            body="Record one on this job and AI can write a report from it."
          />
        ) : (
          <ListGroup>
            {(walkthroughs.data ?? []).map((walk, i) => (
              <View key={walk.id}>
                {i > 0 ? <RowDivider /> : null}
                <ListRow
                  icon={Video}
                  title={walk.title || "Walkthrough"}
                  subtitle={
                    fromWalkthrough.isPending && fromWalkthrough.variables === walk.id
                      ? "Writing the report. This can take a minute."
                      : relativeTime(walk.created_at)
                  }
                  onPress={() => {
                    if (fromWalkthrough.isPending) return;
                    setFailure(null);
                    fromWalkthrough.mutate(walk.id);
                  }}
                />
              </View>
            ))}
          </ListGroup>
        )}
      </Sheet>

      <TemplatePickerSheet
        visible={step === "report_template"}
        projectId={projectId}
        kind="report"
        withPhotos={Boolean(attachPhotos?.length)}
        onPickBuilt={(picked) => {
          setStart(picked);
          goTo("built_report");
        }}
        onClose={onClose}
        onCreated={(page) => openPage(page.id, "report")}
      />

      <TemplatePickerSheet
        visible={step === "template"}
        projectId={projectId}
        onClose={onClose}
        onCreated={(page) => openPage(page.id, "document")}
      />
    </>
  );
}

function startKey(start: BuiltReportStart | undefined): string {
  if (!start || start.kind === "blank") return "blank";
  return start.kind === "starter" ? start.starter.id : start.template.id;
}

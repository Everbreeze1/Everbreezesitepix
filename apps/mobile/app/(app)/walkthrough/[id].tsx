import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  View,
} from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cleanWalkthroughMarkdown, relativeTime } from "@everlumen/shared";
import { signPhotoUrls } from "@/api/photos";
import {
  canOpenReport,
  newPhotosMessage,
  newPhotosSinceSummary,
  queuedWalkthroughPhotos,
  reportNote,
  reportResultMessage,
  uploadHoldMessage,
  type QueuedWalkthroughPhotos,
} from "@/api/walkthrough-report-view";
import { listRows } from "@/offline/outbox";
import { useQueue } from "@/offline/use-queue";
import {
  getWalkthroughDetail,
  setWalkthroughShare,
  signWalkthroughVideo,
  type WalkthroughShot,
  createReportFromWalkthrough,
  deleteWalkthrough,
  updateWalkthroughDetails,
} from "@/api/walkthroughs";
import {
  generateSummaryForWalkthrough,
  getSummary,
  listProjectSummaries,
  setSummaryShare,
  summaryShareUrl,
} from "@/api/summaries";
import { plainBody, stateMessage } from "@/api/summary-view";
import {
  aiSummaryLabel,
  aiSummaryStatus,
  aiSummaryTone,
  clockDuration,
  WALKTHROUGH_DELETE_WARNING,
  walkthroughEditPatch,
} from "@/api/walkthrough-list-view";
import { goBack } from "@/lib/navigation";
import { useMyPermissions } from "@/lib/use-access";
import { openShareSheet } from "@/api/sharing";
import { PhotosPerPagePicker } from "@/components/ReportControls";
import type { PhotosPerPage } from "@/api/report-builder-view";
import { SummaryReport } from "@/components/walkthrough/SummaryReport";
import { markNewReport } from "@/lib/new-reports";
import { radius, spacing, useLayout, useTheme } from "@/theme";
import {
  CloudUpload,
  FileText,
  Link2,
  Pencil,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  TriangleAlert,
  VideoOff,
} from "@/ui/icons";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Icon,
  IconButton,
  ListRow,
  PhotoThumb,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
} from "@/ui";

/** Outbox rows read when counting this walk's queued snaps. Far above any real queue. */
const OUTBOX_SCAN_LIMIT = 1000;

function timecode(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * One walkthrough: the recording on top, what it was written up as below.
 *
 * A walkthrough is two artefacts, and this screen used to show one of them.
 * The video played, and the AI Summary (a separate row the service writes from
 * the transcript, with each photo described from what was said near it) was
 * only reachable from a list on another screen. Now the player sits at the top,
 * the photos taken along the way under it, then the Summary. There is no
 * transcript tab: the transcript only exists to write the Summary.
 */
export default function WalkthroughDetailScreen() {
  const { canTrash } = useMyPermissions();
  const { id, play } = useLocalSearchParams<{ id: string; tab?: string; play?: string }>();
  const theme = useTheme();
  /*
   * On its side the recording and its title sit on the left and the summary
   * and transcript on the right, instead of a full-width video taller than the
   * screen with everything else below it. Upright is one column, as before.
   */
  const layout = useLayout();
  const sideBySide = layout.spread;
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [askingPages, setAskingPages] = useState(false);
  const [perPage, setPerPage] = useState<PhotosPerPage>(2);
  const [notice, setNotice] = useState<string | null>(null);
  /* The edit sheet's draft: null while closed. */
  const [draft, setDraft] = useState<{ title: string; notes: string } | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  /*
   * This walk's snaps still in the phone's upload queue.
   *
   * Counted from the outbox itself, re-read whenever the queue changes, so the
   * number falls as each one lands. A report written while they are in flight
   * is written without them.
   */
  const queue = useQueue();
  const [queued, setQueued] = useState<QueuedWalkthroughPhotos>({ uploading: 0, failed: 0 });
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    listRows(OUTBOX_SCAN_LIMIT)
      .then((rows) => {
        if (!cancelled) setQueued(queuedWalkthroughPhotos(rows, id));
      })
      .catch(() => {
        // The queue is a hint here. Unreadable, it holds nothing back.
        if (!cancelled) setQueued({ uploading: 0, failed: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [id, queue.pending, queue.sending, queue.failed, queue.outstanding]);
  const holdMessage = uploadHoldMessage(queued);

  const detailQuery = useQuery({
    queryKey: ["walkthrough", id],
    queryFn: () => getWalkthroughDetail(id!),
    enabled: Boolean(id),
  });

  const detail = detailQuery.data;

  // A snap that just landed is a new row in the timeline: show it.
  const lastUploading = useRef(queued.uploading);
  useEffect(() => {
    if (queued.uploading < lastUploading.current) void detailQuery.refetch();
    lastUploading.current = queued.uploading;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued.uploading]);

  const videoQuery = useQuery({
    queryKey: ["walkthrough-video", detail?.video_path],
    queryFn: () => signWalkthroughVideo(detail!.video_path!),
    enabled: Boolean(detail?.video_path),
    // Signed URLs last an hour. Re-signing sooner just spends requests.
    staleTime: 45 * 60 * 1000,
  });

  /*
   * The AI Summary of this recording.
   *
   * Found through the project's list rather than a per-walkthrough op, the way
   * the web page does it: the list is one call and already carries the link.
   * The newest wins, from when a walkthrough could have several.
   */
  const summariesQuery = useQuery({
    queryKey: ["project-summaries", detail?.project_id],
    queryFn: () => listProjectSummaries(detail!.project_id),
    enabled: Boolean(detail?.project_id),
  });
  const ownSummaries = useMemo(
    () =>
      (summariesQuery.data ?? [])
        .filter((s) => s.walkthroughId === id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [summariesQuery.data, id],
  );
  const current = ownSummaries[0] ?? null;

  const summaryQuery = useQuery({
    queryKey: ["summary", current?.id],
    queryFn: () => getSummary(current!.id),
    enabled: Boolean(current?.id),
  });

  const status = detail ? aiSummaryStatus(detail, summaryQuery.data?.summary ?? current) : "none";

  /* Photos on the walk that the summary on screen leaves out, usually late snaps. */
  const missingFromSummary =
    detail && summaryQuery.data
      ? newPhotosSinceSummary(
          detail.shots.map((shot) => shot.photo_id),
          summaryQuery.data.summary.photoNotes.map((note) => note.photoId),
        )
      : 0;

  /*
   * Late snaps are written in once, on their own. The server leaves an edited
   * summary alone, which is when the line on screen says how many are missing.
   */
  const caughtUp = useRef<string | null>(null);
  const [addingLate, setAddingLate] = useState(false);
  useEffect(() => {
    if (!id || !current || !missingFromSummary || holdMessage || status !== "ready") return;
    if (caughtUp.current === current.id) return;
    caughtUp.current = current.id;
    setAddingLate(true);
    generateSummaryForWalkthrough(id)
      .then(() => queryClient.invalidateQueries({ queryKey: ["summary", current.id] }))
      .catch(() => undefined)
      .finally(() => setAddingLate(false));
  }, [id, current, missingFromSummary, holdMessage, status, queryClient]);

  // Poll while the write-up is on its way, and stop as soon as it lands.
  useEffect(() => {
    if (status !== "generating") return;
    const timer = setInterval(() => {
      void detailQuery.refetch();
      void summariesQuery.refetch();
      if (current?.id) void summaryQuery.refetch();
    }, 10_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, current?.id]);

  const shotUrlsQuery = useQuery({
    queryKey: ["walkthrough-shots", id, detail?.shots.length ?? 0],
    queryFn: () =>
      signPhotoUrls(
        (detail?.shots ?? [])
          .filter((shot) => shot.storage_path)
          .map((shot) => ({
            id: shot.photo_id,
            caption: null,
            storage_path: shot.storage_path!,
            thumb_path: shot.thumb_path,
            image_url: null,
            created_at: "",
            taken_at: null,
            phase: null,
            tags: null,
          })),
      ),
    enabled: Boolean(detail?.shots.some((shot) => shot.storage_path)),
    staleTime: 45 * 60 * 1000,
  });

  const shotUrls = shotUrlsQuery.data ?? {};

  const player = useVideoPlayer(videoQuery.data ?? null, (instance) => {
    instance.loop = false;
  });

  // "Watch video" on the list lands here playing, not on a still frame.
  const autoplayed = useRef(false);
  useEffect(() => {
    if (play !== "1" || autoplayed.current || !videoQuery.data) return;
    autoplayed.current = true;
    player.play();
  }, [play, player, videoQuery.data]);

  /**
   * Jump the recording to a moment and bring the player into view.
   *
   * This is the reason the offsets are stored at all: the photo answers "what",
   * and the narration around it answers "why", so a tap on a photo's time
   * should land on the sentence that goes with it.
   */
  const seekTo = useCallback(
    (seconds: number) => {
      if (!videoQuery.data) return;
      player.currentTime = Math.max(0, seconds);
      player.play();
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    },
    [player, videoQuery.data],
  );

  const legacyReport = useMemo(
    () => (detail?.summary_markdown ? cleanWalkthroughMarkdown(detail.summary_markdown) : null),
    [detail?.summary_markdown],
  );

  function refreshAll() {
    void detailQuery.refetch();
    void summariesQuery.refetch();
    if (current?.id) void summaryQuery.refetch();
  }

  /** Write the AI Summary. One per walkthrough: after this it is edited. */
  async function makeSummary() {
    if (!id) return;
    setBusy("summary");
    setNotice(null);
    try {
      const result = await generateSummaryForWalkthrough(id);
      await queryClient.invalidateQueries({ queryKey: ["project-summaries"] });
      if (result.summaryId) {
        await queryClient.invalidateQueries({ queryKey: ["summary", result.summaryId] });
      }
      setNotice(
        result.aiFailed
          ? "Saved without AI text. The AI service did not answer."
          : "Summary ready.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not write the summary");
    } finally {
      setBusy(null);
    }
  }

  /**
   * Run a report action, or hold it while this walk's photos are still in the
   * upload queue. "Generate anyway" is always there: a photo stuck on a dead
   * connection must not keep the report hostage.
   */
  function whenUploaded(action: () => Promise<void>) {
    if (!holdMessage) {
      void action();
      return;
    }
    Alert.alert("Photos still on this phone", holdMessage, [
      { text: "Wait", style: "cancel" },
      { text: "Generate anyway", onPress: () => void action() },
    ]);
  }

  /**
   * Share the write-up on its own.
   *
   * The summary's link, not the video's: a client can be sent the report
   * without the footage of somebody narrating their building.
   */
  async function onShareSummary() {
    if (!current) return;
    setBusy("shareSummary");
    setNotice(null);
    try {
      const token = current.shareToken ?? (await setSummaryShare(current.id, true));
      const url = summaryShareUrl(token);
      void queryClient.invalidateQueries({ queryKey: ["project-summaries"] });
      if (!url) {
        setNotice("Sharing is not set up for this workspace, so there is no link to send.");
        return;
      }
      await openShareSheet(url, current.title);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not share the summary");
    } finally {
      setBusy(null);
    }
  }

  /**
   * Make the report a client actually receives.
   *
   * Nothing in `project_reports` exists until this runs. Idempotent on the
   * server by lookup rather than by key, so a second tap opens the same report
   * rather than making a second one, and the message says which happened.
   */
  async function onCreateClientReport() {
    if (!id) return;
    setBusy("clientReport");
    setNotice(null);
    try {
      const result = await createReportFromWalkthrough(id, perPage);
      setNotice(reportResultMessage(result));
      if (canOpenReport(result)) {
        if (!result.alreadyExisted) markNewReport(result.reportId!);
        router.push({
          pathname: "/report/[reportId]",
          params: { reportId: result.reportId! },
        });
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not create the report");
    } finally {
      setAskingPages(false);
      setBusy(null);
    }
  }

  async function onShareVideo() {
    if (!id) return;
    setBusy("share");
    setNotice(null);
    try {
      const token = detail?.share_token ?? (await setWalkthroughShare(id, true)).shareToken;
      if (!token) {
        setNotice("Sharing is not available for this walkthrough");
        return;
      }
      await detailQuery.refetch();
      // The system sheet, so the link can go wherever the crew already talks.
      await Share.share({
        message: `https://everlumen.co/share/walkthroughs/${token}`,
      });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not create the link");
    } finally {
      setBusy(null);
    }
  }

  /**
   * Save the title and notes, the web detail page's Save: the row's own
   * `title` and `summary_markdown`. The AI Summary has its own editor.
   */
  async function saveEdit() {
    if (!id || !draft) return;
    const result = walkthroughEditPatch(draft.title, draft.notes);
    if (!result.ok) {
      setDraftError(result.error);
      return;
    }
    setBusy("edit");
    try {
      await updateWalkthroughDetails(id, result.patch);
      await detailQuery.refetch();
      if (detail?.project_id) {
        void queryClient.invalidateQueries({
          queryKey: ["project-walkthroughs", detail.project_id],
        });
      }
      setDraft(null);
      setDraftError(null);
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : "Could not save the changes");
    } finally {
      setBusy(null);
    }
  }

  function confirmDelete() {
    if (!id) return;
    Alert.alert("Delete this walkthrough?", WALKTHROUGH_DELETE_WARNING, [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy("delete");
          try {
            await deleteWalkthrough(id);
            const projectId = detail?.project_id;
            if (projectId) {
              void queryClient.invalidateQueries({ queryKey: ["project-walkthroughs", projectId] });
            }
            queryClient.removeQueries({ queryKey: ["walkthrough", id] });
            goBack(projectId ? `/project/${projectId}/walkthroughs` : "/");
          } catch (e) {
            setNotice(e instanceof Error ? e.message : "Could not delete the walkthrough");
            setBusy(null);
          }
        },
      },
    ]);
  }

  const videoBox = {
    width: "100%" as const,
    aspectRatio: 16 / 9,
    borderRadius: radius.lg,
    overflow: "hidden" as const,
    backgroundColor: theme.colors.chrome,
  };

  const openSummary = (summaryId: string) =>
    router.push({ pathname: "/summary/[summaryId]", params: { summaryId } });

  return (
    <>
      <Stack.Screen options={{ title: "Walkthrough" }} />
      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        {detailQuery.isLoading ? (
          <SkeletonList rows={4} />
        ) : detailQuery.error || !detail ? (
          <ErrorState
            message={
              detailQuery.error instanceof Error
                ? detailQuery.error.message
                : "Walkthrough not found"
            }
            onRetry={() => void detailQuery.refetch()}
          />
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={{
              padding: spacing.lg,
              paddingHorizontal: spacing.lg + layout.safeSide,
              paddingBottom: spacing.xxxl,
              gap: spacing.lg,
            }}
            refreshControl={
              <RefreshControl
                refreshing={detailQuery.isRefetching}
                onRefresh={refreshAll}
                tintColor={theme.colors.mutedForeground}
                colors={[theme.colors.primary]}
              />
            }
          >
            <View
              style={
                sideBySide
                  ? { flexDirection: "row", alignItems: "flex-start", gap: spacing.xl }
                  : { gap: spacing.lg }
              }
            >
              <View style={sideBySide ? { flex: 1, gap: spacing.lg } : { gap: spacing.lg }}>
                {/* The recording. */}
                {detail.video_path ? (
                  videoQuery.data ? (
                    <VideoView
                      player={player}
                      style={videoBox}
                      nativeControls
                      contentFit="contain"
                    />
                  ) : (
                    <View style={[videoBox, { alignItems: "center", justifyContent: "center" }]}>
                      <ActivityIndicator color={theme.colors.primaryGlow} />
                    </View>
                  )
                ) : (
                  <View
                    style={[
                      videoBox,
                      { alignItems: "center", justifyContent: "center", gap: spacing.sm },
                    ]}
                  >
                    <Icon icon={VideoOff} size="xl" color={theme.colors.chromeForeground} />
                    <Text variant="caption" style={{ color: theme.colors.chromeForeground }}>
                      No video on this walkthrough
                    </Text>
                  </View>
                )}

                <View style={{ gap: spacing.xs }}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.sm }}>
                    <Text variant="title" style={{ flex: 1 }}>
                      {detail.title}
                    </Text>
                    <IconButton
                      icon={Pencil}
                      accessibilityLabel="Edit title and notes"
                      surface={false}
                      disabled={Boolean(busy)}
                      onPress={() => {
                        setDraftError(null);
                        setDraft({
                          title: detail.title ?? "",
                          notes: detail.summary_markdown ?? "",
                        });
                      }}
                    />
                  </View>
                  <Text variant="caption" tone="muted">
                    {[
                      relativeTime(detail.created_at),
                      clockDuration(detail.duration_seconds) || null,
                      detail.shots.length > 0
                        ? `${detail.shots.length} photo${detail.shots.length === 1 ? "" : "s"}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
              </View>

              <View style={sideBySide ? { flex: 1, gap: spacing.lg } : { gap: spacing.lg }}>
                {notice ? (
                  <Text variant="caption" tone="muted">
                    {notice}
                  </Text>
                ) : null}

                {detail.shots.length > 0 ? (
                  <View style={{ gap: spacing.sm }}>
                    <Text variant="overline" tone="muted">
                      {`PHOTOS FROM THIS WALK · ${detail.shots.length}`}
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ flexDirection: "row", gap: spacing.sm }}>
                        {detail.shots.map((shot: WalkthroughShot) => (
                          <Pressable
                            key={shot.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Photo at ${timecode(shot.offset_seconds)}`}
                            accessibilityHint="Jumps the recording to this moment"
                            onPress={() => seekTo(shot.offset_seconds)}
                            style={({ pressed }) => ({
                              width: 96,
                              gap: spacing.xs,
                              opacity: pressed ? 0.7 : 1,
                            })}
                          >
                            <PhotoThumb uri={shotUrls[shot.photo_id]} width={96} height={96} />
                            <Text variant="caption" tone="muted" align="center">
                              {timecode(shot.offset_seconds)}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </ScrollView>
                  </View>
                ) : null}

                <View style={{ gap: spacing.md }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <Icon icon={Sparkles} size="md" tone="primary" />
                    <Text variant="heading" style={{ flex: 1 }}>
                      AI Summary
                    </Text>
                    <Badge label={aiSummaryLabel(status)} tone={aiSummaryTone(status)} />
                  </View>

                  {status === "ready" && summaryQuery.data ? (
                    <>
                      <Text variant="caption" tone="muted">
                        {`${summaryQuery.data.summary.title} · written ${relativeTime(
                          summaryQuery.data.summary.updatedAt,
                        )}`}
                      </Text>
                      <View style={{ flexDirection: "row", gap: spacing.sm }}>
                        <View style={{ flex: 1 }}>
                          <Button
                            label="Share summary"
                            icon={Share2}
                            size="sm"
                            fullWidth
                            loading={busy === "shareSummary"}
                            disabled={Boolean(busy)}
                            onPress={() => void onShareSummary()}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Button
                            label="Open summary"
                            icon={FileText}
                            variant="secondary"
                            size="sm"
                            fullWidth
                            accessibilityHint="Opens the summary to edit, rename or delete it"
                            onPress={() => openSummary(summaryQuery.data!.summary.id)}
                          />
                        </View>
                      </View>
                      {newPhotosMessage(missingFromSummary, addingLate) ? (
                        <View style={{ flexDirection: "row", gap: spacing.sm }}>
                          <Icon icon={TriangleAlert} size="md" tone="safety" />
                          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                            {newPhotosMessage(missingFromSummary, addingLate)}
                          </Text>
                        </View>
                      ) : null}
                      <SummaryReport
                        summary={summaryQuery.data.summary}
                        photos={summaryQuery.data.photos}
                        onSeek={videoQuery.data ? seekTo : undefined}
                      />
                      {summaryQuery.data.summary.status === "failed" ? (
                        <Button
                          label="Try again"
                          icon={RefreshCw}
                          variant="outline"
                          fullWidth
                          loading={busy === "summary"}
                          disabled={Boolean(busy)}
                          onPress={() => whenUploaded(makeSummary)}
                        />
                      ) : null}
                    </>
                  ) : status === "ready" || (current && summaryQuery.isLoading) ? (
                    <SkeletonList rows={2} />
                  ) : status === "generating" ? (
                    <Card>
                      <View style={{ flexDirection: "row", gap: spacing.md, alignItems: "center" }}>
                        <ActivityIndicator color={theme.colors.primary} />
                        <Text variant="body" tone="muted" style={{ flex: 1 }}>
                          {stateMessage("pending")}
                        </Text>
                      </View>
                    </Card>
                  ) : (
                    <Card style={{ gap: spacing.md }}>
                      {status === "failed" ? (
                        <View style={{ flexDirection: "row", gap: spacing.sm }}>
                          <Icon icon={TriangleAlert} size="md" tone="safety" />
                          <Text variant="body" tone="muted" style={{ flex: 1 }}>
                            {stateMessage("failed")}
                          </Text>
                        </View>
                      ) : (
                        <Text variant="body" tone="muted">
                          AI writes a short summary of this walk from what you said and the photos
                          you took. You can edit it afterwards.
                        </Text>
                      )}
                      {!detail.transcript ? (
                        <Text variant="caption" tone="muted">
                          There is no transcript yet, so the summary will lean on the photos.
                        </Text>
                      ) : null}
                      {holdMessage ? <UploadHold message={holdMessage} /> : null}
                      <Button
                        label={status === "failed" ? "Try again" : "Generate summary"}
                        icon={Sparkles}
                        fullWidth
                        loading={busy === "summary"}
                        disabled={Boolean(busy)}
                        onPress={() => whenUploaded(makeSummary)}
                      />
                    </Card>
                  )}

                  {ownSummaries.length > 1 ? (
                    <>
                      <SectionHeader title="Earlier summaries" count={ownSummaries.length - 1} />
                      {ownSummaries.slice(1).map((earlier) => (
                        <ListRow
                          key={earlier.id}
                          icon={FileText}
                          title={earlier.title}
                          subtitle={`Written ${relativeTime(earlier.createdAt)}`}
                          onPress={() => openSummary(earlier.id)}
                        />
                      ))}
                    </>
                  ) : null}

                  {/*
                  A walkthrough from before summaries had their own table
                  carries its write-up on the row itself. Shown only when there
                  is no summary, so nothing old is lost and nothing is doubled.
                */}
                  {!current && legacyReport ? (
                    <>
                      <SectionHeader title="Earlier report" />
                      <Card>
                        <Text variant="body">{plainBody(legacyReport)}</Text>
                      </Card>
                    </>
                  ) : null}
                </View>

                <SectionHeader title="More" />
                <View style={{ gap: spacing.sm }}>
                  <Button
                    label={detail.share_token ? "Share video link" : "Get video link"}
                    icon={Link2}
                    variant="outline"
                    fullWidth
                    loading={busy === "share"}
                    disabled={Boolean(busy)}
                    onPress={() => void onShareVideo()}
                  />

                  {/*
                The end of the chain: this makes the `project_reports` row
                anybody outside the company ever sees.
              */}
                  <Button
                    label="Make a client report"
                    icon={FileText}
                    variant="outline"
                    fullWidth
                    loading={busy === "clientReport"}
                    disabled={Boolean(busy)}
                    onPress={() => whenUploaded(async () => setAskingPages(true))}
                  />
                  {/*
                    Not a refusal any more: the server builds from the photos
                    when nobody spoke, as the web does. This says so up front.
                  */}
                  {reportNote(Boolean(detail.transcript)) ? (
                    <Text variant="caption" tone="muted">
                      {reportNote(Boolean(detail.transcript))}
                    </Text>
                  ) : null}
                  {holdMessage ? <UploadHold message={holdMessage} /> : null}
                  {canTrash(detail.created_by) ? (
                    <Button
                      label="Delete walkthrough"
                      icon={Trash2}
                      variant="destructive"
                      fullWidth
                      loading={busy === "delete"}
                      disabled={Boolean(busy)}
                      onPress={confirmDelete}
                    />
                  ) : null}
                </View>
              </View>
            </View>
          </ScrollView>
        )}
      </View>

      <Sheet
        visible={askingPages}
        onClose={() => (busy === "clientReport" ? undefined : setAskingPages(false))}
        title="Make a client report"
        subtitle="AI writes it from what you said and the photos you took"
      >
        <View style={{ gap: spacing.md }}>
          <PhotosPerPagePicker value={perPage} onChange={setPerPage} />
          <Button
            label={
              busy === "clientReport" ? "Writing. This can take a minute." : "Write the report"
            }
            icon={Sparkles}
            fullWidth
            loading={busy === "clientReport"}
            disabled={Boolean(busy)}
            onPress={() => void onCreateClientReport()}
          />
        </View>
      </Sheet>

      <Sheet
        visible={draft !== null}
        onClose={() => (busy === "edit" ? undefined : setDraft(null))}
        title="Edit walkthrough"
        maxHeightRatio={0.92}
        footer={
          <Button
            label={busy === "edit" ? "Saving" : "Save"}
            fullWidth
            loading={busy === "edit"}
            disabled={busy === "edit"}
            onPress={() => void saveEdit()}
          />
        }
      >
        <View style={{ gap: spacing.md }}>
          <Field
            label="Title"
            value={draft?.title ?? ""}
            onChangeText={(title) => {
              setDraft((current) => (current ? { ...current, title } : current));
              if (draftError) setDraftError(null);
            }}
            error={draftError ?? undefined}
          />
          <Field
            label="Notes"
            value={draft?.notes ?? ""}
            onChangeText={(notes) =>
              setDraft((current) => (current ? { ...current, notes } : current))
            }
            multiline
            rows={10}
            placeholder="What was found, what was agreed, what happens next"
            hint="Kept with the recording. The AI Summary has its own editor."
          />
        </View>
      </Sheet>
    </>
  );
}

/** The queued-photos line, with the upload icon, beside the actions it holds back. */
function UploadHold({ message }: { message: string }) {
  return (
    <View style={{ flexDirection: "row", gap: spacing.sm }}>
      <Icon icon={CloudUpload} size="md" tone="muted" />
      <Text variant="caption" tone="muted" style={{ flex: 1 }}>
        {message}
      </Text>
    </View>
  );
}

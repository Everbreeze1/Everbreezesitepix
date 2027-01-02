import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type TextInputSelectionChangeEventData,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  calendarDueLabel,
  relativeTime,
  taskPhotoProgress,
  taskPhotoStatus,
} from "@everlumen/shared";
import { taskEditRights } from "@everlumen/shared/team-permissions";
import { Image } from "expo-image";
import {
  deleteTask,
  listProjectTasks,
  taskEditChanges,
  type TaskDraft,
  type TaskRow,
} from "@/api/tasks";
import {
  canDeleteTask,
  completionRights,
  isManagerRole,
  taskDoneConfirm,
} from "@/api/record-edit-rules";
import { getTaskPhotoState, type TaskPhoto } from "@/api/task-photos";
import {
  createTaskComment,
  listProjectPeople,
  listTaskCollaboration,
  type TaskComment,
  addTaskWatchers,
  deleteTaskComment,
  removeTaskWatcher,
  type TaskWatcher,
} from "@/api/task-comments";
import {
  addableWatchers,
  canDeleteTaskComment,
  commentAuthor,
  sortedWatchers,
  watcherName,
  watcherSummary,
} from "@/api/task-watchers-view";
import {
  applyMention,
  memberLabel,
  mentionMatches,
  mentionQueryAt,
  resolveMentions,
  type MentionMember,
} from "@/api/task-mentions";
import {
  normaliseStatus,
  TASK_PHOTO_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from "@/api/task-status";
import { ProjectSubPageHeader } from "@/components/ProjectSubPageHeader";
import { PhotoViewer } from "@/components/photo-viewer";
import { ReportPhotoPickerSheet } from "@/components/ReportPhotoPickerSheet";
import { TaskEditorSheet } from "@/components/TaskEditorSheet";
import { TaskPhotoStatusSheet, TASK_PHOTO_STATUS_ICONS } from "@/components/TaskPhotoStatusSheet";
import { useAuth } from "@/lib/auth";
import { revealOffset } from "@/lib/reveal-offset";
import { useTaskViewer } from "@/lib/use-access";
import { MY_OPEN_TASKS } from "@/lib/my-tasks-key";
import { taskPhotosKey, useChangeTaskPhotos } from "@/lib/use-change-task-photos";
import { useSetTaskPhotoStatus } from "@/lib/use-task-photo-status";
import { useSetTaskStatus } from "@/lib/use-task-status";
import { taskEditRowId, type TaskEditPayload } from "@/offline/handlers";
import { enqueue } from "@/offline/outbox";
import { refreshQueue, requestSync } from "@/offline/sync";
import { HIT_TARGET, radius, spacing, typography, useLayout, useTheme } from "@/theme";
import {
  Calendar,
  ChevronDown,
  Eye,
  ImagePlus,
  Images,
  MessageSquare,
  PenLine,
  Plus,
  Send,
  SquareCheckBig,
  Trash2,
  User,
} from "@/ui/icons";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  ProgressBar,
  SkeletonList,
  Text,
  type BadgeTone,
  type LucideIcon,
} from "@/ui";

const STATUS_TONE: Record<TaskStatus, BadgeTone> = {
  open: "neutral",
  in_progress: "warning",
  done: "success",
};

export default function TaskDetailScreen() {
  // `comment` is set by a notification about one comment: scroll to it and mark it.
  const {
    id,
    projectId,
    comment: linkedCommentId,
  } = useLocalSearchParams<{ id: string; projectId?: string; comment?: string }>();
  const theme = useTheme();
  // A reading column, not a stretched phone layout, on a tablet.
  // Centred upright on a tablet; spread and clear of the notch on its side.
  const inset = useLayout().inset(spacing.lg);
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState("");
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [composing, setComposing] = useState(false);
  const composer = useRef<TextInput>(null);

  const queryKey = useMemo(() => ["task-collaboration", id], [id]);
  const tasksKey = useMemo(() => ["project-tasks", projectId], [projectId]);

  const collaborationQuery = useQuery({
    queryKey,
    queryFn: () => listTaskCollaboration(id!),
    enabled: Boolean(id),
    // A thread read seconds ago does not hold the comment just announced.
    refetchOnMount: linkedCommentId ? "always" : true,
  });

  const membersQuery = useQuery({
    queryKey: ["project-people", projectId],
    queryFn: () => listProjectPeople(projectId!),
    enabled: Boolean(projectId),
    // Teammates change rarely, and this only feeds a picker.
    staleTime: 10 * 60 * 1000,
  });

  /*
   * The task row is read from the project list rather than fetched alone: the
   * list is already cached from the screen the user tapped through, so this
   * costs nothing and keeps `photo_ids` in one place.
   */
  const tasksQuery = useQuery({
    queryKey: tasksKey,
    queryFn: () => listProjectTasks(projectId!),
    enabled: Boolean(projectId),
  });

  const task = tasksQuery.data?.find((row) => row.id === id) ?? null;
  /** Deleted since the notification was sent, or no longer shared with you. */
  const missing = tasksQuery.isSuccess && !tasksQuery.isFetching && !task;
  const viewer = useTaskViewer();
  const rights = taskEditRights(viewer, task);

  const photosQuery = useQuery({
    queryKey: taskPhotosKey(id, task?.photo_ids),
    queryFn: () => getTaskPhotoState(id!, task?.photo_ids ?? []),
    enabled: Boolean(id) && Boolean(task?.photo_ids?.length),
  });

  const photoState = photosQuery.data;
  const progress = useMemo(
    () => (photoState ? taskPhotoProgress(task?.photo_ids ?? [], photoState.items) : null),
    [photoState, task?.photo_ids],
  );

  const setPhotoStatus = useSetTaskPhotoStatus();
  /** The photo open full screen, and the one whose status is being chosen. */
  const [openPhotoId, setOpenPhotoId] = useState<string | null>(null);
  const [statusPhotoId, setStatusPhotoId] = useState<string | null>(null);
  const changePhotos = useChangeTaskPhotos();
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const photosOnTask = useMemo(() => new Set(task?.photo_ids ?? []), [task?.photo_ids]);

  /** A finished task reopens when it gains a photo, so that is asked first. */
  const startAddingPhotos = () => {
    if (!task || normaliseStatus(task.status) !== "done") {
      setPickingPhotos(true);
      return;
    }
    Alert.alert(
      "This task is done",
      "Adding a photo opens it again, until that photo is marked done too.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Add photos", onPress: () => setPickingPhotos(true) },
      ],
    );
  };

  const photoUrls = useMemo(
    () => Object.fromEntries((photoState?.photos ?? []).map((photo) => [photo.id, photo.url])),
    [photoState?.photos],
  );

  /*
   * Bring the comment a notification was about into view. Run again on every
   * layout that moves it, because the photos above load later and push it down,
   * until the reader scrolls for themselves.
   */
  const scroller = useRef<ScrollView>(null);
  const spot = useRef({ section: 0, body: 0, top: 0, height: 0, viewport: 0 });
  const readerScrolled = useRef(false);
  const revealComment = useCallback((moved: Partial<typeof spot.current>) => {
    const at = Object.assign(spot.current, moved);
    if (readerScrolled.current || at.height === 0 || at.viewport === 0) return;
    scroller.current?.scrollTo({
      y: revealOffset({
        top: at.section + at.body + at.top,
        height: at.height,
        viewport: at.viewport,
        margin: spacing.lg,
      }),
      animated: false,
    });
  }, []);

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const byId = useMemo(() => new Map(members.map((member) => [member.user_id, member])), [members]);

  const setTaskStatus = useSetTaskStatus();
  const assignee = task?.assignee_user_id ? byId.get(task.assignee_user_id) : undefined;
  const assigneeName = assignee ? memberLabel(assignee) : (task?.assignee_email ?? "the assignee");
  const completion = completionRights(
    { assignedTo: task?.assignee_user_id ?? null, assignedBy: task?.assigned_by ?? null },
    {
      userId: user?.id ?? null,
      // Role not read yet, which is every cold start with no signal: offer it
      // with the confirm, and leave the refusal to the database.
      isManager: viewer.role === undefined || isManagerRole(viewer.role),
    },
    assigneeName,
  );

  /** Move the whole task. Done asks first when it closes more than it seems to. */
  const chooseStatus = (next: TaskStatus) => {
    if (!task) return;
    const copy =
      next === "done"
        ? taskDoneConfirm({
            title: task.title,
            who: assigneeName,
            isOverride: completion.isOverride,
            photos: photoState?.unavailable
              ? { total: 0, remaining: 0 }
              : taskPhotoProgress(task.photo_ids, photoState?.items),
          })
        : null;
    if (!copy) {
      void setTaskStatus(task, next);
      return;
    }
    Alert.alert(copy.title, copy.description, [
      { text: "Cancel", style: "cancel" },
      { text: copy.confirmText, onPress: () => void setTaskStatus(task, next) },
    ]);
  };

  const query = mentionQueryAt(draft, cursor);
  const matches = mentionMatches(members, query, user?.id ?? null);

  const post = useMutation({
    mutationFn: async () => {
      const body = draft.trim();
      if (!body || !id) return null;
      const mentions = resolveMentions(body, picked, members);
      return createTaskComment({ taskId: id, body, mentions });
    },
    onSuccess: (comment) => {
      if (!comment) return;
      queryClient.setQueryData<{ comments: TaskComment[]; watchers: unknown[] }>(
        queryKey,
        (current) =>
          current
            ? { ...current, comments: [...current.comments, comment] }
            : { comments: [comment], watchers: [] },
      );
      setDraft("");
      setPicked(new Set());
    },
  });

  /**
   * Save an edit.
   *
   * Optimistic against the project task list, because that is the cache this
   * screen reads the task out of. Queued on its own row id, separate from the
   * status row: a queued edit and a queued status change carry different fields
   * and must not replace one another.
   */
  const saveEdit = useCallback(
    async (next: Partial<TaskDraft>, assignedBy?: string | null) => {
      if (!id) return;
      const shown = assignedBy === undefined ? next : { ...next, assigned_by: assignedBy };

      queryClient.setQueryData<TaskRow[]>(tasksKey, (current) =>
        (current ?? []).map((row) => (row.id === id ? { ...row, ...shown } : row)),
      );
      setEditing(false);

      const payload: TaskEditPayload & { invalidate: unknown[][] } = {
        taskId: id,
        draft: next,
        invalidate: [tasksKey],
      };

      await enqueue({
        id: taskEditRowId(id),
        kind: "task_edit",
        projectId: projectId ?? null,
        payload,
      });

      await refreshQueue();
      requestSync();
    },
    [id, projectId, queryClient, tasksKey],
  );

  /**
   * Delete the task, after a confirm.
   *
   * Offered to its creator only, which is who RLS lets delete it. On success the
   * row leaves the cached list at once and the screen steps back to it, since a
   * detail screen for a task that no longer exists has nothing left to show.
   */
  const removeTask = useMutation({
    mutationFn: () => deleteTask(id!),
    onSuccess: () => {
      queryClient.setQueryData<TaskRow[]>(tasksKey, (current) =>
        (current ?? []).filter((row) => row.id !== id),
      );
      void queryClient.invalidateQueries({ queryKey: tasksKey });
      void queryClient.invalidateQueries({ queryKey: [MY_OPEN_TASKS] });
      if (router.canGoBack()) router.back();
      else if (projectId) router.replace(`/project/${projectId}/tasks`);
      else router.replace("/");
    },
    onError: (error) => {
      Alert.alert(
        "Could not delete the task",
        error instanceof Error ? error.message : "Try again when you have signal.",
      );
    },
  });

  const confirmDeleteTask = useCallback(() => {
    if (!task) return;
    Alert.alert(
      "Delete this task?",
      `"${task.title}" will be removed for everybody. This cannot be undone.`,
      [
        { text: "Keep", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => removeTask.mutate() },
      ],
    );
  }, [removeTask, task]);

  const onSelectionChange = useCallback(
    (event: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
      setCursor(event.nativeEvent.selection.start);
    },
    [],
  );

  const insert = useCallback(
    (member: MentionMember) => {
      const next = applyMention(draft, cursor, member);
      setDraft(next.text);
      setCursor(next.cursor);
      // Remembered here, then filtered again at send time against what the
      // message actually still says.
      setPicked((prev) => new Set(prev).add(member.user_id));
      composer.current?.focus();
    },
    [cursor, draft],
  );

  const comments = collaborationQuery.data?.comments ?? [];
  const watchers = collaborationQuery.data?.watchers ?? [];

  // Everyone on the project who is not already watching, and not the caller.
  // The server would accept both, but an action that visibly does nothing is
  // worse than one that is not offered.
  const addable = addableWatchers(members, watchers, user?.id ?? null);

  /**
   * Loop somebody in, or drop them.
   *
   * One mutation for both directions so the list cannot be mid-add and
   * mid-remove at once, which on a phone is a double tap away.
   */
  /**
   * Remove one of your own comments.
   *
   * Optimistic, and rolled back on failure. A comment that disappears and stays
   * gone after a failed delete reads as deleted, and the author never tries
   * again.
   */
  const removeComment = useMutation({
    mutationFn: (commentId: string) => deleteTaskComment(commentId),
    onMutate: async (commentId: string) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<{
        comments: TaskComment[];
        watchers: TaskWatcher[];
      }>(queryKey);
      queryClient.setQueryData<{ comments: TaskComment[]; watchers: TaskWatcher[] }>(
        queryKey,
        (current) =>
          current
            ? { ...current, comments: current.comments.filter((c) => c.id !== commentId) }
            : current,
      );
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
  });

  const confirmDeleteComment = useCallback(
    (comment: TaskComment) => {
      Alert.alert("Delete this comment?", "It will be removed for everybody on the task.", [
        { text: "Keep", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => removeComment.mutate(comment.id) },
      ]);
    },
    [removeComment],
  );

  const changeWatcher = useMutation({
    mutationFn: async (change: { kind: "add" | "remove"; userId: string }) => {
      if (change.kind === "add") await addTaskWatchers(String(id), [change.userId]);
      else await removeTaskWatcher(String(id), change.userId);
      return change;
    },
    onSuccess: (change) => {
      // Patched rather than refetched: the thread above is a long list and
      // rebuilding it to add one name loses the scroll position.
      queryClient.setQueryData<{ comments: TaskComment[]; watchers: TaskWatcher[] }>(
        queryKey,
        (current) => {
          if (!current) return current;
          if (change.kind === "remove") {
            return {
              ...current,
              watchers: current.watchers.filter((w) => w.userId !== change.userId),
            };
          }
          const member = members.find((m) => m.user_id === change.userId);
          if (current.watchers.some((w) => w.userId === change.userId)) return current;
          return {
            ...current,
            watchers: [
              ...current.watchers,
              {
                userId: change.userId,
                addedBy: user?.id ?? null,
                createdAt: new Date().toISOString(),
                fullName: member?.full_name ?? null,
                email: member?.email ?? null,
                avatarUrl: null,
              },
            ],
          };
        },
      );
    },
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <ProjectSubPageHeader
        projectId={projectId ?? task?.project_id}
        title="Task"
        actions={
          task ? (
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              {canDeleteTask(task, user?.id) ? (
                <IconButton
                  icon={Trash2}
                  accessibilityLabel="Delete task"
                  tone="destructive"
                  disabled={removeTask.isPending}
                  onPress={confirmDeleteTask}
                />
              ) : null}
              {rights.canEdit ? (
                <IconButton
                  icon={PenLine}
                  accessibilityLabel="Edit task"
                  tone="primary"
                  onPress={() => setEditing(true)}
                />
              ) : null}
            </View>
          ) : null
        }
      />

      {missing ? (
        <EmptyState
          icon={SquareCheckBig}
          title="This task is no longer here"
          body="It was deleted, or you no longer have access to it."
        />
      ) : collaborationQuery.isLoading ? (
        <SkeletonList rows={4} />
      ) : collaborationQuery.error ? (
        <ErrorState
          message={
            collaborationQuery.error instanceof Error
              ? collaborationQuery.error.message
              : "Could not load the conversation"
          }
          onRetry={() => void collaborationQuery.refetch()}
        />
      ) : (
        <ScrollView
          ref={scroller}
          onLayout={(e) => revealComment({ viewport: e.nativeEvent.layout.height })}
          onScrollBeginDrag={() => {
            readerScrolled.current = true;
          }}
          contentContainerStyle={{
            paddingHorizontal: inset,
            paddingVertical: spacing.lg,
            gap: spacing.md,
          }}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={collaborationQuery.isRefetching}
              onRefresh={() => void collaborationQuery.refetch()}
              tintColor={theme.colors.mutedForeground}
              colors={[theme.colors.primary]}
            />
          }
        >
          {/*
            The task itself, which this screen never showed.
            It opened straight into the comment thread, so the title, who it is
            on and when it is due were only visible on the screen behind.
          */}
          {task ? <TaskSummary task={task} /> : null}

          {/* Here on every task: with no photos there was no way to finish one from this page. */}
          {task ? (
            <TaskStatusPicker
              status={normaliseStatus(task.status)}
              blocked={completion.canComplete ? null : completion.reason}
              disabled={photosQuery.isLoading}
              onChoose={chooseStatus}
            />
          ) : null}

          {/* Team members cannot open the editor on somebody else's task. */}
          {task && viewer.role !== undefined && !rights.canEdit && rights.canTake ? (
            <Button
              label="Take this task"
              icon={User}
              onPress={() =>
                void saveEdit(
                  { assignee_user_id: user?.id ?? null, assignee_email: user?.email ?? null },
                  user?.id ?? null,
                )
              }
            />
          ) : task && viewer.role !== undefined && !rights.canEdit && rights.canGiveBack ? (
            <Button
              label="Give this task back"
              variant="secondary"
              onPress={() => void saveEdit({ assignee_user_id: null, assignee_email: null }, null)}
            />
          ) : null}

          {task ? (
            <TaskSection icon={Images} title="Photos" count={photoState?.photos.length ?? 0}>
              {progress && progress.total > 0 && !photoState?.unavailable ? (
                <ProgressBar
                  value={progress.done}
                  total={progress.total}
                  tone={progress.done === progress.total ? "success" : "primary"}
                  showLabel
                />
              ) : null}
              {photoState && photoState.photos.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: spacing.sm }}>
                    {photoState.photos.map((photo) => (
                      <TaskPhotoTile
                        key={photo.id}
                        photo={photo}
                        status={
                          photoState.unavailable || photo.markedUp
                            ? null
                            : taskPhotoStatus(photoState.items, photo.id)
                        }
                        onOpen={() => setOpenPhotoId(photo.id)}
                        onStatus={() => setStatusPhotoId(photo.id)}
                      />
                    ))}
                  </View>
                </ScrollView>
              ) : photosQuery.error ? (
                <Text variant="caption" tone="destructive">
                  Could not load this task's photos.
                </Text>
              ) : null}
              <Button
                label={photosOnTask.size > 0 ? "Add more photos" : "Add photos from this project"}
                icon={ImagePlus}
                variant="secondary"
                fullWidth
                onPress={startAddingPhotos}
              />
            </TaskSection>
          ) : null}

          {/*
            Watchers sit above the thread because they decide who READS it.
            Adding somebody emails them, so the section says that out loud
            rather than leaving it to be discovered by the person interrupted.
          */}
          <TaskSection icon={Eye} title="Watching" count={watchers.length}>
            <Text variant="caption" tone="muted">
              {watcherSummary(watchers)}
            </Text>

            {sortedWatchers(watchers).map((watcher) => (
              <View
                key={watcher.userId}
                style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}
              >
                <Avatar name={watcherName(watcher)} uri={watcher.avatarUrl} size="sm" />
                <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                  {watcherName(watcher)}
                </Text>
                <Button
                  label="Remove"
                  variant="secondary"
                  size="sm"
                  disabled={changeWatcher.isPending}
                  onPress={() => changeWatcher.mutate({ kind: "remove", userId: watcher.userId })}
                />
              </View>
            ))}

            {addable.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: "row", gap: spacing.sm }}>
                  {addable.map((member) => (
                    <Pressable
                      key={member.user_id}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${memberLabel(member)} as a watcher`}
                      disabled={changeWatcher.isPending}
                      onPress={() => changeWatcher.mutate({ kind: "add", userId: member.user_id })}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.xs,
                        paddingVertical: spacing.xs,
                        paddingHorizontal: spacing.sm,
                        borderRadius: radius.md,
                        backgroundColor: theme.colors.accent,
                        opacity: pressed ? 0.6 : 1,
                      })}
                    >
                      <Icon icon={Plus} size="sm" tone="primary" />
                      <Text variant="caption" style={{ color: theme.colors.accentForeground }}>
                        {memberLabel(member)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            ) : null}

            {changeWatcher.error ? (
              <Text variant="caption" tone="destructive">
                {changeWatcher.error instanceof Error
                  ? changeWatcher.error.message
                  : "Could not change who is watching"}
              </Text>
            ) : null}
          </TaskSection>

          <TaskSection
            icon={MessageSquare}
            title="Comments"
            count={comments.length}
            onLayout={(e) => revealComment({ section: e.nativeEvent.layout.y })}
            onBodyLayout={(e) => revealComment({ body: e.nativeEvent.layout.y })}
          >
            {comments.length === 0 ? (
              <Text variant="body" tone="muted">
                No comments yet. Write the first one in the box below.
              </Text>
            ) : (
              comments.map((comment) => (
                <View
                  key={comment.id}
                  onLayout={
                    comment.id === linkedCommentId
                      ? (e) =>
                          revealComment({
                            top: e.nativeEvent.layout.y,
                            height: e.nativeEvent.layout.height,
                          })
                      : undefined
                  }
                  style={{
                    gap: spacing.xs,
                    padding: spacing.md,
                    borderRadius: radius.md,
                    borderWidth: 2,
                    borderColor:
                      comment.id === linkedCommentId
                        ? theme.colors.primary
                        : theme.colors.secondary,
                    backgroundColor: theme.colors.secondary,
                  }}
                >
                  {/*
                    The author comes from the comment itself, not from a roster
                    lookup. The service already joins `profiles` and sends the
                    name and avatar, and a lookup fails outright for anybody who
                    has since left the team - which is exactly whose old comments
                    you are most likely to be reading.
                  */}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <Avatar name={commentAuthor(comment)} uri={comment.authorAvatarUrl} size="sm" />
                    <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                      {commentAuthor(comment)}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {relativeTime(comment.createdAt)}
                    </Text>
                    {/*
                      Author only, matching the RLS policy. Offered to nobody else
                      because a delete matching no row is a no-op, so the button
                      would appear to work and change nothing.
                    */}
                    {canDeleteTaskComment(comment, user?.id ?? null) ? (
                      <IconButton
                        icon={Trash2}
                        accessibilityLabel="Delete your comment"
                        tone="destructive"
                        surface={false}
                        size="sm"
                        onPress={() => confirmDeleteComment(comment)}
                      />
                    ) : null}
                  </View>
                  <Text variant="body">{comment.body}</Text>
                  {comment.mentions.length > 0 ? (
                    <Text variant="caption" tone="muted">
                      {`Notified ${comment.mentions.map((m) => memberLabel(byId.get(m))).join(", ")}`}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </TaskSection>
        </ScrollView>
      )}

      {matches.length > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          style={{
            maxHeight: 56,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingVertical: spacing.sm,
          }}
          contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg }}
        >
          {matches.map((member) => (
            <Pressable
              key={member.user_id}
              accessibilityRole="button"
              accessibilityLabel={`Mention ${memberLabel(member)}`}
              onPress={() => insert(member)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                paddingHorizontal: spacing.md,
                borderRadius: radius.pill,
                backgroundColor: theme.colors.accent,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <Avatar name={memberLabel(member)} size="sm" />
              <Text variant="caption" style={{ color: theme.colors.accentForeground }}>
                {memberLabel(member)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* Tinted bar, solid field: the one place to type has to stand out from the page. */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: spacing.sm,
          padding: spacing.lg,
          borderTopWidth: 1,
          borderTopColor: theme.colors.primary,
          backgroundColor: theme.colors.accent,
        }}
      >
        <TextInput
          ref={composer}
          value={draft}
          onChangeText={setDraft}
          onSelectionChange={onSelectionChange}
          onFocus={() => setComposing(true)}
          onBlur={() => setComposing(false)}
          multiline
          placeholder="Add a comment, @ to mention"
          placeholderTextColor={theme.colors.mutedForeground}
          accessibilityLabel="Comment"
          style={[
            typography.body,
            {
              flex: 1,
              borderWidth: 2,
              borderRadius: radius.md,
              borderColor: composing ? theme.colors.primary : theme.colors.mutedForeground,
              backgroundColor: theme.colors.card,
              color: theme.colors.foreground,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.sm,
              minHeight: HIT_TARGET,
              maxHeight: 120,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send comment"
          accessibilityState={{ disabled: !draft.trim() || post.isPending }}
          disabled={!draft.trim() || post.isPending}
          onPress={() => post.mutate()}
          style={({ pressed }) => ({
            width: HIT_TARGET,
            height: HIT_TARGET,
            borderRadius: radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.primary,
            opacity: !draft.trim() || post.isPending ? 0.45 : pressed ? 0.7 : 1,
          })}
        >
          <Icon icon={Send} size="md" tone="inverse" />
        </Pressable>
      </View>

      {post.error ? (
        <Text
          variant="caption"
          tone="destructive"
          style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}
        >
          {post.error instanceof Error ? post.error.message : "Could not post the comment"}
        </Text>
      ) : null}

      <TaskEditorSheet
        visible={editing}
        onClose={() => setEditing(false)}
        projectId={projectId ?? ""}
        task={task}
        onSave={(next) => void saveEdit(taskEditChanges(task, next))}
      />

      <TaskPhotoStatusSheet
        visible={statusPhotoId !== null}
        current={statusPhotoId ? taskPhotoStatus(photoState?.items, statusPhotoId) : "open"}
        onClose={() => setStatusPhotoId(null)}
        onChoose={(status) => {
          if (!task || !statusPhotoId) return;
          void setPhotoStatus({
            task,
            photoId: statusPhotoId,
            projectId: projectId ?? task.project_id,
            status,
          });
        }}
        onRemove={
          task && rights.canEdit && statusPhotoId
            ? () => void changePhotos(task, { remove: [statusPhotoId] })
            : undefined
        }
      />

      <ReportPhotoPickerSheet
        visible={pickingPhotos}
        projectId={projectId ?? task?.project_id}
        title="Photos for this task"
        exclude={photosOnTask}
        confirmLabel="Add to task"
        fresh
        onClose={() => setPickingPhotos(false)}
        onDone={(ids) => {
          setPickingPhotos(false);
          if (task) void changePhotos(task, { add: ids });
        }}
      />

      {/* The gallery's own viewer: zoom, annotate, caption, tags, tasks, comments. */}
      <PhotoViewer
        photos={photoState?.photos ?? []}
        urls={photoUrls}
        photoId={openPhotoId}
        onChangePhoto={setOpenPhotoId}
        onClose={() => setOpenPhotoId(null)}
        projectId={projectId ?? task?.project_id}
        fromTaskId={id}
      />
    </KeyboardAvoidingView>
  );
}

/**
 * One titled panel on this screen. The heading sits on its own darker strip so
 * photos, watchers and comments read as separate blocks, not one cream page.
 */
function TaskSection({
  icon,
  title,
  count,
  onLayout,
  onBodyLayout,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  onBodyLayout?: (event: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View onLayout={onLayout}>
      <Card padded={false} style={{ borderColor: theme.colors.input }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            backgroundColor: theme.colors.secondary,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.input,
          }}
        >
          <Icon icon={icon} size="sm" tone="primary" />
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            {title}
          </Text>
          {count > 0 ? (
            <Text variant="caption" tone="muted">
              {count}
            </Text>
          ) : null}
        </View>
        <View onLayout={onBodyLayout} style={{ padding: spacing.lg, gap: spacing.md }}>
          {children}
        </View>
      </Card>
    </View>
  );
}

const PHOTO_TILE = 148;

/**
 * One photo on the task. The picture opens it full screen; its status is a
 * separate button underneath, so looking at a photo never changes it.
 */
function TaskPhotoTile({
  photo,
  status,
  onOpen,
  onStatus,
}: {
  photo: TaskPhoto;
  /** Null for a marked-up copy, which has no status of its own. */
  status: TaskStatus | null;
  onOpen: () => void;
  onStatus: () => void;
}) {
  const theme = useTheme();
  const color =
    status === "done"
      ? theme.colors.success
      : status === "in_progress"
        ? theme.colors.primary
        : theme.colors.border;
  const tone = status === "done" ? "success" : status === "in_progress" ? "primary" : "muted";

  return (
    <View
      style={{
        width: PHOTO_TILE,
        borderWidth: 2,
        borderRadius: radius.md,
        borderColor: color,
        overflow: "hidden",
        backgroundColor: theme.colors.card,
      }}
    >
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={photo.caption ? `Open photo, ${photo.caption}` : "Open photo"}
        onPress={onOpen}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        <Image
          source={photo.url ? { uri: photo.url } : undefined}
          style={{ width: "100%", height: PHOTO_TILE, backgroundColor: theme.colors.muted }}
          contentFit="cover"
        />
      </Pressable>
      {status ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${TASK_PHOTO_STATUS_LABELS[status]}, tap to change`}
          onPress={onStatus}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: spacing.xs,
            minHeight: HIT_TARGET,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Icon icon={TASK_PHOTO_STATUS_ICONS[status]} size="sm" tone={tone} />
          <Text variant="caption" tone={tone}>
            {TASK_PHOTO_STATUS_LABELS[status]}
          </Text>
          <Icon icon={ChevronDown} size="xs" tone="muted" />
        </Pressable>
      ) : photo.markedUp ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: spacing.xs,
            minHeight: HIT_TARGET,
          }}
        >
          <Icon icon={PenLine} size="xs" tone="muted" />
          <Text variant="caption" tone="muted">
            Marked up
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** The whole task's status, as three buttons with the current one filled in. */
function TaskStatusPicker({
  status,
  blocked,
  disabled,
  onChoose,
}: {
  status: TaskStatus;
  /** Why this person cannot mark it done, or null when they can. */
  blocked: string | null;
  disabled: boolean;
  onChoose: (status: TaskStatus) => void;
}) {
  const theme = useTheme();
  const fill: Record<TaskStatus, string> = {
    open: theme.colors.secondary,
    in_progress: theme.colors.primary,
    done: theme.colors.success,
  };
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        {TASK_STATUSES.map((option) => {
          const selected = option === status;
          const refused = option === "done" && !selected && blocked !== null;
          const tone = selected && option !== "open" ? "inverse" : "default";
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityLabel={
                selected
                  ? `Task is ${TASK_STATUS_LABELS[option]}`
                  : `Mark task ${TASK_STATUS_LABELS[option]}`
              }
              accessibilityState={{ selected, disabled: disabled || refused }}
              disabled={disabled || refused || selected}
              onPress={() => onChoose(option)}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 64,
                alignItems: "center",
                justifyContent: "center",
                gap: spacing.xs,
                borderRadius: radius.md,
                borderWidth: 2,
                borderColor: selected
                  ? option === "open"
                    ? theme.colors.mutedForeground
                    : fill[option]
                  : theme.colors.input,
                backgroundColor: selected ? fill[option] : theme.colors.card,
                opacity: refused ? 0.45 : pressed ? 0.7 : 1,
              })}
            >
              <Icon icon={TASK_PHOTO_STATUS_ICONS[option]} size="md" tone={tone} />
              <Text variant="caption" tone={tone} numberOfLines={1}>
                {TASK_STATUS_LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {blocked && status !== "done" ? (
        <Text variant="caption" tone="muted">
          {blocked}
        </Text>
      ) : null}
    </View>
  );
}

/** Title, status, priority, due date and assignee: the task itself. */
function TaskSummary({ task }: { task: TaskRow }) {
  const status = normaliseStatus(task.status);
  const priority = (task.priority as TaskPriority) ?? "normal";
  const due = calendarDueLabel(task.due_date);
  const done = status === "done";

  return (
    <Card style={{ gap: spacing.sm }}>
      <Text variant="title">{task.title}</Text>

      {task.description ? (
        <Text variant="body" tone="muted">
          {task.description}
        </Text>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Badge label={TASK_STATUS_LABELS[status]} tone={STATUS_TONE[status]} variant="solid" />
        {priority === "high" || priority === "urgent" ? (
          <Badge label={TASK_PRIORITY_LABELS[priority]} tone="danger" variant="outline" />
        ) : (
          <Badge label={TASK_PRIORITY_LABELS[priority]} tone="neutral" />
        )}
        {due ? (
          <Badge
            label={due.overdue && !done ? `Overdue · ${due.label}` : due.label}
            tone={done ? "neutral" : due.overdue ? "danger" : "warning"}
            icon={Calendar}
          />
        ) : null}
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        {task.assignee_email ? (
          <>
            <Avatar name={task.assignee_email} size="sm" />
            <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {task.assignee_email}
            </Text>
          </>
        ) : (
          <>
            <Icon icon={User} size="sm" tone="muted" />
            <Text variant="caption" tone="muted">
              Not assigned
            </Text>
          </>
        )}
      </View>
    </Card>
  );
}

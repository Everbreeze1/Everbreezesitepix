import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { pickableAssignees, taskEditRights } from "@everlumen/shared/team-permissions";
import { listProjectPeople } from "@/api/task-comments";
import { memberLabel, type MentionMember } from "@/api/task-mentions";
import { TASK_PRIORITY_LABELS, type TaskPriority } from "@/api/task-status";
import { changedPhotoIds } from "@/api/task-photo-change";
import type { TaskDraft, TaskRow } from "@/api/tasks";
import { DueDateField } from "@/components/DueDateField";
import { ReportPhotoPickerSheet, useReportPhotos } from "@/components/ReportPhotoPickerSheet";
import { useTaskViewer } from "@/lib/use-access";
import { HIT_TARGET, radius, spacing, useTheme } from "@/theme";
import { Check, Flag, ImagePlus, UserX, X } from "@/ui/icons";
import {
  Avatar,
  Button,
  Chip,
  Field,
  Icon,
  ListGroup,
  PhotoThumb,
  RowDivider,
  Sheet,
  Text,
} from "@/ui";

/**
 * Create or edit a task.
 *
 * One component for both, because the fields are identical and a separate
 * "edit" sheet is how the two drift until creating a task offers a priority the
 * editor cannot change.
 *
 * Everything here is optional except the title. A task with only a title is a
 * useful task, and a form that refuses to save without an assignee and a date
 * is a form people work around by not using it.
 *
 * Team members are offered only themselves as the assignee: handing a task to
 * somebody else is for owners and managers (see `taskEditRights`).
 */

export type TaskEditorSheetProps = {
  visible: boolean;
  onClose: () => void;
  projectId: string;
  /** Absent when creating. */
  task?: TaskRow | null;
  /** The photo a new task is being raised from, which is on it already. */
  fromPhotoId?: string;
  /** `photoIds` are the project photos picked for a new task. */
  onSave: (draft: TaskDraft, photoIds: string[]) => void;
  saving?: boolean;
};

const PRIORITIES: TaskPriority[] = ["low", "normal", "high", "urgent"];

export function TaskEditorSheet({
  visible,
  onClose,
  projectId,
  task,
  fromPhotoId,
  onSave,
  saving = false,
}: TaskEditorSheetProps) {
  const theme = useTheme();
  const editing = Boolean(task);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [due, setDue] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<MentionMember | null>(null);
  const [touched, setTouched] = useState(false);
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const photosQuery = useReportPhotos(projectId, visible && photoIds.length > 0);
  const onTask = useMemo(
    () => new Set(fromPhotoId ? [fromPhotoId, ...photoIds] : photoIds),
    [fromPhotoId, photoIds],
  );

  const viewer = useTaskViewer(visible);
  const rights = taskEditRights(viewer, task ?? null);

  const membersQuery = useQuery({
    queryKey: ["project-people", projectId],
    queryFn: () => listProjectPeople(projectId),
    enabled: visible && Boolean(projectId),
    // Teammates change rarely and this only feeds a picker.
    staleTime: 10 * 60 * 1000,
  });

  /*
   * The task's current assignee is listed even when the team has not loaded or
   * no longer has them, so the list always shows who holds the task.
   */
  const people = useMemo(() => {
    const members = membersQuery.data ?? [];
    if (!task?.assignee_user_id) return members;
    if (members.some((member) => member.user_id === task.assignee_user_id)) return members;
    return [
      { user_id: task.assignee_user_id, email: task.assignee_email, full_name: null },
      ...members,
    ];
  }, [membersQuery.data, task]);

  const choices = pickableAssignees(
    people,
    (member) => member.user_id,
    rights,
    viewer,
    task?.assignee_user_id,
  );
  const canClear = !task?.assignee_user_id || rights.canGiveBack;

  /*
   * Reset when the sheet opens, not when it closes.
   *
   * Resetting on close means the fields visibly empty themselves during the
   * dismiss animation, which reads as the work being thrown away. Doing it on
   * open also guarantees an edit sheet shows the task as it is now rather than
   * as it was the last time this component was mounted.
   */
  useEffect(() => {
    if (!visible) return;
    setTitle(task?.title ?? "");
    setDescription(task?.description ?? "");
    setPriority(isPriority(task?.priority) ? task.priority : "normal");
    setDue(task?.due_date ?? null);
    setAssignee(
      task?.assignee_user_id
        ? {
            user_id: task.assignee_user_id,
            email: task.assignee_email,
            full_name: null,
          }
        : null,
    );
    setTouched(false);
    setPhotoIds([]);
    setPickingPhotos(false);
  }, [visible, task]);

  const trimmed = title.trim();
  const titleError = touched && !trimmed ? "A task needs a title." : undefined;

  function save() {
    setTouched(true);
    if (!trimmed) return;
    onSave(
      {
        title: trimmed,
        description: description.trim() || null,
        priority,
        due_date: due,
        assignee_user_id: assignee?.user_id ?? null,
        assignee_email: assignee?.email ?? null,
      },
      photoIds,
    );
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? "Edit task" : "New task"}
      subtitle={editing ? undefined : "Only the title is required."}
      footer={
        <>
          <Button
            label={editing ? "Save changes" : "Add task"}
            fullWidth
            loading={saving}
            onPress={save}
          />
          <Button label="Cancel" variant="ghost" fullWidth disabled={saving} onPress={onClose} />
        </>
      }
    >
      <Field
        label="Title"
        value={title}
        onChangeText={setTitle}
        placeholder="What needs doing?"
        error={titleError}
        autoCapitalize="sentences"
      />

      <Field
        label="Details"
        value={description}
        onChangeText={setDescription}
        placeholder="Optional. Where on site, what to bring."
        multiline
        rows={3}
      />

      {/* A task that exists has its photos on its own page, behind this sheet. */}
      {editing ? null : (
        <View style={{ gap: spacing.sm }}>
          <Text variant="caption" tone="muted">
            Photos
          </Text>
          {photoIds.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
              {photoIds.map((photoId, index) => (
                <Pressable
                  key={photoId}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${index + 1}`}
                  onPress={() => setPhotoIds((ids) => ids.filter((id) => id !== photoId))}
                  style={({ pressed }) => ({ width: 76, height: 76, opacity: pressed ? 0.6 : 1 })}
                >
                  <PhotoThumb
                    uri={photosQuery.data?.urls[photoId]}
                    width="100%"
                    height="100%"
                    rounded={radius.md}
                  />
                  <View
                    style={{
                      position: "absolute",
                      top: 4,
                      right: 4,
                      padding: 3,
                      borderRadius: radius.pill,
                      backgroundColor: theme.colors.card,
                    }}
                  >
                    <Icon icon={X} size="xs" />
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Button
            label={onTask.size > 0 ? "Add more photos" : "Add photos from this project"}
            icon={ImagePlus}
            variant="secondary"
            fullWidth
            onPress={() => setPickingPhotos(true)}
          />
          {fromPhotoId ? (
            <Text variant="caption" tone="muted">
              The photo you opened is already on this task.
            </Text>
          ) : null}
        </View>
      )}

      <View style={{ gap: spacing.sm }}>
        <Text variant="caption" tone="muted">
          Priority
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {PRIORITIES.map((option) => (
            <Chip
              key={option}
              label={TASK_PRIORITY_LABELS[option]}
              icon={option === "high" || option === "urgent" ? Flag : undefined}
              selected={priority === option}
              onPress={() => setPriority(option)}
            />
          ))}
        </View>
      </View>

      <DueDateField key={visible ? "open" : "closed"} value={due} onChange={setDue} />

      <View style={{ gap: spacing.sm }}>
        <Text variant="caption" tone="muted">
          Assigned to
        </Text>
        <ListGroup>
          {canClear ? (
            <AssigneeRow
              title="Nobody yet"
              selected={assignee === null}
              onPress={() => setAssignee(null)}
            />
          ) : null}
          {choices.map((member, index) => (
            <View key={member.user_id}>
              {canClear || index > 0 ? <RowDivider /> : null}
              <AssigneeRow
                title={memberLabel(member)}
                subtitle={member.email ?? undefined}
                avatarName={memberLabel(member)}
                selected={assignee?.user_id === member.user_id}
                onPress={() => setAssignee(member)}
              />
            </View>
          ))}
        </ListGroup>
        {!rights.canAssign && viewer.role !== undefined ? (
          <Text variant="caption" tone="muted">
            Only an owner or manager can assign a task to someone else.
          </Text>
        ) : null}
        {membersQuery.isLoading ? (
          <Text variant="caption" tone="muted">
            Loading teammates
          </Text>
        ) : membersQuery.isError ? (
          <Button
            label="Could not load your team. Try again"
            variant="ghost"
            onPress={() => void membersQuery.refetch()}
          />
        ) : null}
      </View>

      {/* Inside this sheet, so it opens on top of it with the fields kept. */}
      <ReportPhotoPickerSheet
        visible={visible && pickingPhotos}
        projectId={projectId}
        title="Photos for this task"
        exclude={onTask}
        confirmLabel="Add to task"
        fresh
        onClose={() => setPickingPhotos(false)}
        onDone={(ids) => {
          setPhotoIds((current) => changedPhotoIds(current, { add: ids }));
          setPickingPhotos(false);
        }}
      />
    </Sheet>
  );
}

/**
 * One person in the assignee list.
 *
 * Not a `ListRow` with a "Selected" chip: a chip is itself pressable, so it
 * took the taps meant for the row under it.
 */
function AssigneeRow({
  title,
  subtitle,
  avatarName,
  selected,
  onPress,
}: {
  title: string;
  subtitle?: string;
  /** Absent for "Nobody yet". */
  avatarName?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={[title, subtitle].filter(Boolean).join(". ")}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        minHeight: HIT_TARGET + spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        backgroundColor: selected
          ? theme.colors.accent
          : pressed
            ? theme.colors.secondary
            : "transparent",
      })}
    >
      {avatarName ? (
        <Avatar name={avatarName} />
      ) : (
        <View style={{ width: 36, alignItems: "center" }}>
          <Icon icon={UserX} size="md" tone="muted" />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon icon={Check} size="md" tone="primary" /> : null}
    </Pressable>
  );
}

function isPriority(value: unknown): value is TaskPriority {
  return typeof value === "string" && value in TASK_PRIORITY_LABELS;
}

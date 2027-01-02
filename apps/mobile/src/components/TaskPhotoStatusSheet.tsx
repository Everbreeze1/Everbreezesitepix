import { useQuery } from "@tanstack/react-query";
import { photoInProgressReady } from "@/api/task-photos";
import { TASK_PHOTO_STATUS_LABELS, TASK_STATUSES, type TaskStatus } from "@/api/task-status";
import { Circle, CircleCheck, CircleDashed, X } from "@/ui/icons";
import { ActionSheet, type LucideIcon } from "@/ui";

export const TASK_PHOTO_STATUS_ICONS: Record<TaskStatus, LucideIcon> = {
  open: Circle,
  in_progress: CircleDashed,
  done: CircleCheck,
};

/**
 * Where one photo stands on its task: to do, in progress or done.
 *
 * A choice rather than a tap that flips it, on the task screen and in the photo
 * viewer alike, so nothing is marked done by touching it.
 */
export function TaskPhotoStatusSheet({
  visible,
  current,
  onClose,
  onChoose,
  onRemove,
}: {
  visible: boolean;
  current: TaskStatus;
  onClose: () => void;
  onChoose: (status: TaskStatus) => void;
  /** Absent for somebody who may not change what the task covers. */
  onRemove?: () => void;
}) {
  // Left out, rather than offered and refused, until the database accepts it.
  const ready = useQuery({
    queryKey: ["photo-in-progress-ready"],
    queryFn: photoInProgressReady,
  });
  const choices = TASK_STATUSES.filter(
    (status) => status !== "in_progress" || ready.data !== false,
  );

  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title="This photo on the task"
      actions={[
        ...choices.map((status) => ({
          label: TASK_PHOTO_STATUS_LABELS[status],
          icon: TASK_PHOTO_STATUS_ICONS[status],
          disabled: status === current,
          onPress: () => onChoose(status),
        })),
        // No confirm: the photo stays in the project and can be added again.
        ...(onRemove
          ? [{ label: "Take off this task (stays in project)", icon: X, onPress: onRemove }]
          : []),
      ]}
    />
  );
}

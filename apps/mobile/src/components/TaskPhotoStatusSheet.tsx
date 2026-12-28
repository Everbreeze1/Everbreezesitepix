import { TASK_PHOTO_STATUS_LABELS, TASK_STATUSES, type TaskStatus } from "@/api/task-status";
import { Circle, CircleCheck, CircleDashed } from "@/ui/icons";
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
}: {
  visible: boolean;
  current: TaskStatus;
  onClose: () => void;
  onChoose: (status: TaskStatus) => void;
}) {
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title="This photo on the task"
      actions={TASK_STATUSES.map((status) => ({
        label: TASK_PHOTO_STATUS_LABELS[status],
        icon: TASK_PHOTO_STATUS_ICONS[status],
        disabled: status === current,
        onPress: () => onChoose(status),
      }))}
    />
  );
}

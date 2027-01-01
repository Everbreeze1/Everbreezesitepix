import { useCallback, useMemo, useState } from "react";
import { RefreshControl, Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { projectDisplayName } from "@everlumen/shared";
import { bucketOf, dueLabel, myTaskSections, type DashTask } from "@/api/dashboard-view";
import { listProjects } from "@/api/projects";
import {
  normaliseStatus,
  statusPatch,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from "@/api/task-status";
import type { TaskRow } from "@/api/tasks";
import { MenuButton } from "@/components/AppMenu";
import { QueueBanner } from "@/components/QueueBanner";
import { TASK_PHOTO_STATUS_ICONS } from "@/components/TaskPhotoStatusSheet";
import { useAuth } from "@/lib/auth";
import { MY_OPEN_TASKS } from "@/lib/my-tasks-key";
import { useTabBack } from "@/lib/navigation";
import { useMyOpenTasks, useRefreshMyTasksOnFocus } from "@/lib/use-my-tasks";
import { taskRowId, type TaskPatchPayload } from "@/offline/handlers";
import { enqueue } from "@/offline/outbox";
import { refreshQueue, requestSync } from "@/offline/sync";
import { spacing, useTheme } from "@/theme";
import { Clock, Flag, ListTodo } from "@/ui/icons";
import {
  ActionSheet,
  CardGrid,
  EmptyState,
  ErrorState,
  ItemCard,
  PageHeader,
  SkeletonList,
  StatusChip,
  Text,
  useCardPage,
} from "@/ui";

/**
 * The signed-in person's own tasks, across every job, overdue first.
 *
 * Only theirs, and only the open ones (Aj, 2027-01-01). Everybody's tasks on a
 * job, and the button that adds one, stay on that project's Tasks tab.
 */
export default function MyTasksScreen() {
  const theme = useTheme();
  const tabBack = useTabBack();
  const { inset } = useCardPage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [pulling, setPulling] = useState(false);
  const [choosing, setChoosing] = useState<DashTask | null>(null);

  const { data, isLoading, error, refetch } = useMyOpenTasks();
  useRefreshMyTasksOnFocus();

  // The list Home and Projects already loaded, for each job's name.
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: listProjects });
  const projectName = useMemo(
    () =>
      new Map(
        (projectsQuery.data ?? []).map((project) => [project.id, projectDisplayName(project)]),
      ),
    [projectsQuery.data],
  );

  const sections = useMemo(() => myTaskSections(data ?? []), [data]);
  const open = sections.reduce((sum, section) => sum + section.tasks.length, 0);
  const overdue = sections.find((section) => section.key === "overdue")?.tasks.length ?? 0;

  /**
   * Set where a task stands. Optimistic, then queued, as on the project's own
   * Tasks tab, whose saved list is kept in step.
   */
  const setStatus = useCallback(
    async (task: DashTask, status: TaskStatus) => {
      const patch = statusPatch(status);
      const mine = [MY_OPEN_TASKS, user?.id];
      const project = ["project-tasks", task.project_id];
      queryClient.setQueryData<DashTask[]>(mine, (rows) =>
        rows?.map((row) => (row.id === task.id ? { ...row, status } : row)),
      );
      queryClient.setQueryData<TaskRow[]>(project, (rows) =>
        rows?.map((row) => (row.id === task.id ? { ...row, ...patch } : row)),
      );

      const payload: TaskPatchPayload & { invalidate: unknown[][] } = {
        taskId: task.id,
        patch,
        // A refusal puts the real status back on both.
        invalidate: [mine, project],
      };
      await enqueue({
        id: taskRowId(task.id),
        kind: "task_patch",
        projectId: task.project_id,
        payload,
      });
      await refreshQueue();
      requestSync();
    },
    [queryClient, user?.id],
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PageHeader
        title="Tasks"
        subtitle={
          open === 0
            ? "Assigned to you"
            : `${open} assigned to you${overdue > 0 ? ` · ${overdue} overdue` : ""}`
        }
        menu={<MenuButton />}
        onBack={tabBack}
      />
      <QueueBanner />

      {isLoading ? (
        <SkeletonList rows={5} />
      ) : error && !data ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load your tasks"}
          onRetry={() => void refetch()}
        />
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: inset,
            paddingTop: spacing.lg,
            paddingBottom: spacing.xxl,
            gap: spacing.xl,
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
        >
          {sections.length === 0 ? (
            <EmptyState
              icon={ListTodo}
              title="No open tasks"
              body="When somebody assigns you a task on any job, it shows up here until it is done."
            />
          ) : (
            sections.map((section) => (
              <View key={section.key} style={{ gap: spacing.sm }}>
                <Text
                  variant="overline"
                  tone={section.key === "overdue" ? "destructive" : "muted"}
                  accessibilityRole="header"
                >
                  {`${section.title.toUpperCase()} (${section.tasks.length})`}
                </Text>
                <CardGrid>
                  {section.tasks.map((task) => (
                    <MyTaskCard
                      key={task.id}
                      task={task}
                      project={projectName.get(task.project_id) ?? null}
                      onStatus={() => setChoosing(task)}
                    />
                  ))}
                </CardGrid>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* A choice rather than a tap that advances it: Done takes the task off this page. */}
      <ActionSheet
        visible={choosing !== null}
        onClose={() => setChoosing(null)}
        title={choosing?.title}
        actions={
          choosing
            ? TASK_STATUSES.map((status) => ({
                label: TASK_STATUS_LABELS[status],
                icon: TASK_PHOTO_STATUS_ICONS[status],
                disabled: status === normaliseStatus(choosing.status),
                onPress: () => void setStatus(choosing, status),
              }))
            : []
        }
      />
    </View>
  );
}

function MyTaskCard({
  task,
  project,
  onStatus,
}: {
  task: DashTask;
  project: string | null;
  onStatus: () => void;
}) {
  const status = normaliseStatus(task.status);
  const urgent = task.priority === "high" || task.priority === "urgent";
  const due = dueLabel(task.due_date);
  const bucket = bucketOf(task);

  return (
    <ItemCard
      icon={ListTodo}
      title={task.title}
      meta={project}
      accessibilityLabel={[task.title, project, due].filter(Boolean).join(", ")}
      onPress={() =>
        router.push({
          pathname: "/task/[id]",
          params: { id: task.id, projectId: task.project_id },
        })
      }
      status={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Status ${TASK_STATUS_LABELS[status]}, tap to change`}
          onPress={onStatus}
          hitSlop={10}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <StatusChip
            label={TASK_STATUS_LABELS[status]}
            tone={status === "in_progress" ? "warning" : "neutral"}
          />
        </Pressable>
      }
    >
      {due || urgent ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {due ? (
            <StatusChip
              icon={Clock}
              label={due}
              tone={bucket === "overdue" ? "danger" : bucket === "today" ? "warning" : "neutral"}
            />
          ) : null}
          {urgent ? (
            <StatusChip
              icon={Flag}
              label={TASK_PRIORITY_LABELS[task.priority as TaskPriority]}
              tone="danger"
            />
          ) : null}
        </View>
      ) : null}
    </ItemCard>
  );
}

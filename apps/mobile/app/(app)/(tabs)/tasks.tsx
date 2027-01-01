import { useCallback, useMemo, useState } from "react";
import { RefreshControl, Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { personName, projectDisplayName, relativeTime } from "@everlumen/shared";
import { taskEditRights } from "@everlumen/shared/team-permissions";
import { TASK_HISTORY_LIMIT } from "@/api/dashboard";
import {
  bucketOf,
  dueLabel,
  finishedLabel,
  myTaskSections,
  placeTask,
  taskCounterpart,
  type DashTask,
  type TaskSide,
} from "@/api/dashboard-view";
import { listMentionable } from "@/api/photo-comments";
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
import { MY_OPEN_TASKS, personTasksKey } from "@/lib/my-tasks-key";
import { useTabBack } from "@/lib/navigation";
import { useTaskViewer } from "@/lib/use-access";
import { usePersonTasks, useRefreshMyTasksOnFocus } from "@/lib/use-my-tasks";
import { taskRowId, type TaskPatchPayload } from "@/offline/handlers";
import { enqueue } from "@/offline/outbox";
import { refreshQueue, requestSync } from "@/offline/sync";
import { spacing, useTheme } from "@/theme";
import { CircleCheck, Clock, Flag, ListTodo } from "@/ui/icons";
import {
  ActionSheet,
  CardGrid,
  ChipGroup,
  EmptyState,
  ErrorState,
  ItemCard,
  PageHeader,
  SkeletonList,
  StatusChip,
  Text,
  useCardPage,
} from "@/ui";

type Progress = "open" | "done";

/** What an empty list says, by whose tasks and whether they are finished. */
const EMPTY: Record<TaskSide, Record<Progress, { title: string; body: string }>> = {
  mine: {
    open: {
      title: "No open tasks",
      body: "When somebody assigns you a task on any job, it shows up here. Finished ones are under Completed.",
    },
    done: {
      title: "Nothing completed yet",
      body: "Tasks assigned to you move here once they are done.",
    },
  },
  given: {
    open: {
      title: "No open tasks",
      body: "Tasks you assign to other people, on any job, show up here until they are done.",
    },
    done: {
      title: "Nothing completed yet",
      body: "Tasks you assigned to other people move here once they are done.",
    },
  },
};

/**
 * The signed-in person's tasks across every job: the ones assigned to them and
 * the ones they assigned to others, each open or completed (Aj, 2027-01-01:
 * "there should be a history").
 *
 * Opens on their own open tasks, the list the number on the tab counts.
 * Everybody's tasks on a job, and the button that adds one, stay on that
 * project's Tasks tab.
 */
export default function MyTasksScreen() {
  const theme = useTheme();
  const tabBack = useTabBack();
  const { inset } = useCardPage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [pulling, setPulling] = useState(false);
  const [choosing, setChoosing] = useState<DashTask | null>(null);

  const [chosenSide, setSide] = useState<TaskSide>("mine");
  const [progress, setProgress] = useState<Progress>("open");

  const mineOpen = usePersonTasks("mine", false);
  const givenOpen = usePersonTasks("given", false);

  /*
   * Crew cannot assign tasks, so a list of ones they gave out would always be
   * empty. Offered to whoever can, and to anybody with some still out.
   */
  const canAssign = taskEditRights(useTaskViewer(), null).canAssign;
  const showSides = canAssign || (givenOpen.data?.length ?? 0) > 0;
  const side: TaskSide = showSides ? chosenSide : "mine";

  const history = usePersonTasks(side, true, progress === "done");
  const openQuery = side === "mine" ? mineOpen : givenOpen;
  const { data, isLoading, error, refetch } = progress === "done" ? history : openQuery;
  useRefreshMyTasksOnFocus();

  const peopleQuery = useQuery({
    queryKey: ["mentionable"],
    queryFn: listMentionable,
    staleTime: 5 * 60 * 1000,
  });
  const nameOf = (userId: string | null, email: string | null = null): string => {
    const person = peopleQuery.data?.find((row) => row.userId === userId);
    return personName(person?.fullName, person?.email ?? email, "a teammate");
  };
  const finisher = (task: DashTask): string | null => {
    if (!task.completed_by) return null;
    return task.completed_by === user?.id ? "you" : nameOf(task.completed_by);
  };
  const counterpart = (task: DashTask): string | null => {
    const other = taskCounterpart(task, side, user?.id);
    if (!other) return null;
    const name = nameOf(other.userId, other.email);
    return side === "given" ? `To ${name}` : `From ${name}`;
  };

  // The list Home and Projects already loaded, for each job's name.
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: listProjects });
  const projectName = useMemo(
    () =>
      new Map(
        (projectsQuery.data ?? []).map((project) => [project.id, projectDisplayName(project)]),
      ),
    [projectsQuery.data],
  );

  const sections = useMemo(() => myTaskSections(openQuery.data ?? []), [openQuery.data]);
  const openCount = (rows: DashTask[] | undefined) =>
    rows?.filter((task) => normaliseStatus(task.status) !== "done").length;
  const open = openCount(openQuery.data) ?? 0;
  const completed = progress === "done" ? (history.data ?? []) : [];
  const overdue = sections.find((section) => section.key === "overdue")?.tasks.length ?? 0;

  /**
   * Set where a task stands. Optimistic, then queued, as on the project's own
   * Tasks tab, whose saved list is kept in step.
   */
  const setStatus = useCallback(
    async (task: DashTask, status: TaskStatus) => {
      const patch = statusPatch(status);
      const lists = [MY_OPEN_TASKS, user?.id];
      const project = ["project-tasks", task.project_id];
      // Who finished it is the database's to record. This is what it will say.
      const moved = {
        ...task,
        ...patch,
        completed_by: status === "done" ? (user?.id ?? null) : null,
      };
      for (const done of [false, true]) {
        queryClient.setQueryData<DashTask[]>(personTasksKey(user?.id, side, done), (rows) =>
          rows ? placeTask(rows, moved, done === (status === "done")) : rows,
        );
      }
      queryClient.setQueryData<TaskRow[]>(project, (rows) =>
        rows?.map((row) => (row.id === task.id ? { ...row, ...patch } : row)),
      );

      const payload: TaskPatchPayload & { invalidate: unknown[][] } = {
        taskId: task.id,
        patch,
        // A refusal puts the real status back on all of them.
        invalidate: [lists, project],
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
    [queryClient, side, user?.id],
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PageHeader
        title="Tasks"
        subtitle={[
          `${open > 0 ? `${open} open, assigned` : "Assigned"} ${side === "mine" ? "to" : "by"} you`,
          overdue > 0 ? `${overdue} overdue` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        menu={<MenuButton />}
        onBack={tabBack}
      >
        <View style={{ gap: spacing.sm }}>
          {showSides ? (
            <ChipGroup<TaskSide>
              label="Whose tasks"
              value={side}
              onChange={setSide}
              options={[
                { id: "mine", label: "Assigned to me", count: openCount(mineOpen.data) },
                { id: "given", label: "Assigned by me", count: openCount(givenOpen.data) },
              ]}
            />
          ) : null}
          <ChipGroup<Progress>
            label="Open or completed"
            value={progress}
            onChange={setProgress}
            options={[
              { id: "open", label: "Open" },
              { id: "done", label: "Completed" },
            ]}
          />
        </View>
      </PageHeader>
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
          {(progress === "done" ? completed : sections).length === 0 ? (
            <EmptyState
              icon={progress === "done" ? CircleCheck : ListTodo}
              title={EMPTY[side][progress].title}
              body={EMPTY[side][progress].body}
            />
          ) : progress === "done" ? (
            <View style={{ gap: spacing.lg }}>
              <CardGrid>
                {completed.map((task) => (
                  <MyTaskCard
                    key={task.id}
                    task={task}
                    project={projectName.get(task.project_id) ?? null}
                    person={counterpart(task)}
                    finisher={finisher(task)}
                    onStatus={() => setChoosing(task)}
                  />
                ))}
              </CardGrid>
              {completed.length >= TASK_HISTORY_LIMIT ? (
                <Text variant="caption" tone="muted">
                  {`The latest ${TASK_HISTORY_LIMIT} are shown. Older ones are on each project's Tasks tab.`}
                </Text>
              ) : null}
            </View>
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
                      person={counterpart(task)}
                      onStatus={() => setChoosing(task)}
                    />
                  ))}
                </CardGrid>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* A choice rather than a tap that advances it: Done moves the task to Completed. */}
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
  person,
  finisher = null,
  onStatus,
}: {
  task: DashTask;
  project: string | null;
  /** "From Sam" or "To Sam". */
  person: string | null;
  /** Who marked it done: "you" or a name. */
  finisher?: string | null;
  onStatus: () => void;
}) {
  const status = normaliseStatus(task.status);
  const done = status === "done";
  // Once it is finished, when that was is the only date left that matters.
  const urgent = !done && (task.priority === "high" || task.priority === "urgent");
  const due = done ? null : dueLabel(task.due_date);
  const finished = done
    ? finishedLabel(task.completed_at ? relativeTime(task.completed_at) : null, finisher)
    : null;
  const bucket = bucketOf(task);

  return (
    <ItemCard
      icon={done ? CircleCheck : ListTodo}
      iconTone={done ? "success" : "primary"}
      title={task.title}
      titleDone={done}
      meta={[project, person].filter(Boolean).join(" · ")}
      accessibilityLabel={[task.title, project, person, due, finished].filter(Boolean).join(", ")}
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
            tone={done ? "success" : status === "in_progress" ? "warning" : "neutral"}
          />
        </Pressable>
      }
    >
      {due || urgent || finished ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {due ? (
            <StatusChip
              icon={Clock}
              label={due}
              tone={bucket === "overdue" ? "danger" : bucket === "today" ? "warning" : "neutral"}
            />
          ) : null}
          {finished ? <StatusChip icon={Clock} label={finished} /> : null}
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

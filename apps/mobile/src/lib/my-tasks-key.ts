/**
 * The saved list of the signed-in person's open tasks, across every job. Home,
 * the Tasks tab and the count on it all read this one list, so they agree.
 */
export const MY_OPEN_TASKS = "my-open-tasks";

/**
 * One list on the Tasks tab. All of them start with `MY_OPEN_TASKS` and the
 * person's id, so refreshing that refreshes every one.
 */
export function personTasksKey(
  userId: string | undefined,
  side: "mine" | "given",
  done: boolean,
): unknown[] {
  const base = [MY_OPEN_TASKS, userId];
  return side === "mine" && !done ? base : [...base, side, done ? "done" : "open"];
}

/**
 * Where the recorder leaves the person once a walkthrough is saved.
 *
 * Import-free so it can be tested. The recorder and the camera it may have been
 * opened from are both full-screen modals, and a page opened over a modal comes
 * up as one too, with the camera still running under it. So both are taken out
 * and the project's walkthroughs are what is left on top.
 */

type StackRoute = { name: string; key?: string; params?: unknown };

const LIST = "project/[id]/walkthroughs";
const FULL_SCREEN = new Set(["project/[id]/capture", "project/[id]/walkthrough-record"]);

export function routesAfterWalkthrough<R extends StackRoute>(
  routes: readonly R[],
  projectId: string,
): Array<R | StackRoute> {
  const open = routes.findIndex(
    (route) =>
      route.name === LIST && (route.params as { id?: string } | undefined)?.id === projectId,
  );
  // Recorded from the list: back to it, as it was.
  if (open !== -1) return routes.slice(0, open + 1);
  return [
    ...routes.filter((route) => !FULL_SCREEN.has(route.name)),
    { name: LIST, params: { id: projectId } },
  ];
}

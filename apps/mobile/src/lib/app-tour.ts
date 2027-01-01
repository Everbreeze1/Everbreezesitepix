/**
 * The first sign-in tour: what it says, and who sees it.
 *
 * Import-free so a test can read it. Five screens, each naming one place in the
 * app and what it is for, in the words the app itself uses on the button.
 *
 * Two versions. Whoever runs the account is told how to start a project and
 * invite the crew. Everybody else was invited, so their jobs are already there
 * and the useful question is where to find them. The crew version says nothing
 * about the plan or the owner (Jon: invited members must not see either).
 */

export type TourAudience = "lead" | "crew";

/** Which drawing goes with the words. `AppTour` turns it into a picture. */
export type TourScene = "welcome" | "projects" | "camera" | "walkthrough" | "tasks" | "menu";

export type TourStep = { scene: TourScene; title: string; body: string };

const CAMERA: TourStep = {
  scene: "camera",
  title: "Take photos from the job",
  body: "Open the project and tap Capture. Every photo saves to that job by itself, and you can mark it Before or After.",
};

const WALKTHROUGH: TourStep = {
  scene: "walkthrough",
  title: "Walk the job and talk",
  body: "Record a walkthrough from the project's Walkthroughs tab. Take photos as you go, and what you say becomes their captions.",
};

function welcome(firstName: string | null, body: string): TourStep {
  return {
    scene: "welcome",
    title: firstName ? `Welcome to Everlumen, ${firstName}` : "Welcome to Everlumen",
    body,
  };
}

export function tourSteps(audience: TourAudience, firstName: string | null): TourStep[] {
  if (audience === "lead") {
    return [
      welcome(
        firstName,
        "Every job's photos, notes and reports in one place. Here is a quick look.",
      ),
      {
        scene: "projects",
        title: "Start with a project",
        body: "Each job gets its own project. Tap New project on Home to add one, and find them all under Projects.",
      },
      CAMERA,
      WALKTHROUGH,
      {
        scene: "menu",
        title: "The rest is in the menu",
        body: "Tap the menu at the top right for your templates, and for Teams, where you invite your crew. The search beside it finds any project.",
      },
    ];
  }
  return [
    welcome(
      firstName,
      "This is where your team keeps every job's photos and notes. Here is a quick look.",
    ),
    {
      scene: "projects",
      title: "Find your job",
      body: "The jobs you can work on are under Projects. Tap one to open it.",
    },
    CAMERA,
    WALKTHROUGH,
    {
      scene: "tasks",
      title: "See what needs doing",
      body: "Tasks given to you, from every job, are under Tasks. Each project also has its own Tasks and Checklists tabs.",
    },
  ];
}

/** How long after signing up an account still counts as new. */
export const TOUR_NEW_ACCOUNT_DAYS = 30;

/** The mark left on the account, so a second phone does not repeat the tour. */
export const TOUR_SEEN_FIELD = "app_tour_seen_at";

/** The same mark on this phone, which holds when the account could not be reached. */
export function tourSeenKey(userId: string): string {
  return `everlumen:app-tour-seen:${userId}`;
}

/**
 * Whether the tour may open by itself for this account.
 *
 * New accounts only: somebody who has used the app for months does not need to
 * be shown where Projects is because an update arrived. They can still open it
 * from the Knowledge Base. A date that cannot be read is not a new account.
 */
export function isTourCandidate(
  user: { created_at?: string; user_metadata?: Record<string, unknown> },
  now: number,
): boolean {
  if (user.user_metadata?.[TOUR_SEEN_FIELD]) return false;
  const created = Date.parse(user.created_at ?? "");
  if (Number.isNaN(created)) return false;
  return now - created < TOUR_NEW_ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
}

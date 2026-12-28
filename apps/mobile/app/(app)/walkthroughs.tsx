import { router } from "expo-router";
import { JobPicker } from "@/components/JobPicker";

/**
 * Walkthroughs, job first. Nothing links here since Aj (2026-12-28) moved
 * walkthroughs to the project level; each job's own tab is the way in.
 *
 * A walkthrough belongs to a job, so this asks which one and opens that job's
 * own Walkthroughs page, where past recordings are listed and Record starts a
 * new one. It asks rather than assuming the nearest job, as the camera button
 * does: a walk recorded on the wrong job is minutes of video, not one photo.
 */
export default function WalkthroughsScreen() {
  return (
    <JobPicker
      title="Which job?"
      body="Pick a job to watch its walkthroughs or record a new one."
      pickHint="Opens this project's walkthroughs"
      emptyBody="Walkthroughs are saved to a project, so there needs to be one first. It takes a name and nothing else."
      onPick={(id) => router.push(`/project/${id}/walkthroughs`)}
      onNewProject={() => router.push("/project-new")}
    />
  );
}

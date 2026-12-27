import { router } from "expo-router";
import { JobPicker } from "@/components/JobPicker";

/**
 * Which job are these photos for?
 *
 * The camera button opens the viewfinder straight onto the job the phone is
 * standing at, or the one last worked on (`useQuickCapture`). This is where the
 * job name on the viewfinder leads to change it, and where the camera button
 * falls back to when there is no job it can assume (none yet, or no list
 * because the first load failed offline). The job someone is standing on is
 * the first row: nearest first when the phone has a fix, and by `updated_at`
 * (last worked on) when it does not.
 *
 * `router.replace` rather than `push` on the way out. This screen has done its
 * job by then, and leaving it on the stack means backing out of the camera
 * lands on the picker again instead of where the person started.
 */
export default function CaptureStartScreen() {
  return (
    <JobPicker
      title="Where do these go?"
      body="Pick the job you are on. Photos upload in the background, so this works with no signal."
      pickHint="Opens the camera for this project"
      emptyBody="Photos are filed against a project, so there needs to be one first. It takes a name and nothing else."
      onPick={(id) => router.replace(`/project/${id}/capture`)}
      onNewProject={() => router.replace("/project-new")}
    />
  );
}

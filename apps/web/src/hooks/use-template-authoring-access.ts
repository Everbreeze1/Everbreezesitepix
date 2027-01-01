import { iCan } from "@everlumen/shared/team-permissions";
import { useSubscription } from "@/hooks/use-subscription";
import { useTeamMembers } from "@/hooks/use-team-members";

/**
 * Reusable templates and project checklist/workflow structure are account-admin
 * tools. Pro and Team unlock them; Owner, Admin,
 * Manager and a custom position with the templates switch may author them.
 * Crew can still run records that an author has put on a project.
 */
export function useTemplateAuthoringAccess() {
  const { myTeam, isLoading: teamLoading } = useTeamMembers();
  const { isPro, loading: subscriptionLoading } = useSubscription();

  // Solo owners do not have a team_members row, so null means the account owner
  // here, matching the existing Templates hub behavior.
  const roleAllows = iCan(myTeam, "manage_templates");
  // Only the owner can read the plan, so for a manager the server says it.
  const isPaid = isPro || myTeam?.canEditTemplates === true;

  return {
    canAuthor: isPaid && roleAllows,
    isPaid,
    roleAllows,
    loading: teamLoading || subscriptionLoading,
  };
}

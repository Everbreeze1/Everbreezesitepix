import type { ReactNode } from "react";
import { Redirect } from "expo-router";
import { useWorkspaceAccess } from "@/lib/use-access";
import { ErrorState, SkeletonList } from "@/ui";

/**
 * The company's own settings, for the people who run the company.
 *
 * Account leaves these rows out for everybody else, and this is what a link or
 * an old alert meets when it points at one anyway. The server refuses the
 * writes as well; this only keeps a crew member from landing on a form they
 * cannot save.
 */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const { canRunCompany, isKnown, isLoading, refetch } = useWorkspaceAccess();
  if (isLoading) return <SkeletonList rows={6} />;
  // Not an answer either way, so neither the form nor a silent bounce.
  if (!isKnown) {
    return <ErrorState title="Could not check your access" onRetry={() => void refetch()} />;
  }
  if (!canRunCompany) return <Redirect href="/account" />;
  return <>{children}</>;
}

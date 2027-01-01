import { readSiteDays, type SiteDay } from "@everlumen/shared";
import { supabase } from "@/integrations/everlumen/client";

/**
 * The days a project has photos from, with how many were taken on each.
 *
 * Dates only, for every photo on the job. Hidden photos are left out, as Hide
 * promises for the timeline and calendar. They stay on the project's own grid,
 * badged, which is where somebody goes to unhide one.
 */
export function listProjectSiteDays(projectId: string): Promise<SiteDay[]> {
  return readSiteDays(async (from, to) => {
    const { data, error } = await supabase
      .from("photos")
      .select("taken_at, created_at")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .eq("hidden", false)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
    if (error) throw error;
    return data ?? [];
  });
}

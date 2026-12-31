import { z } from "zod";
import { can } from "@everlumen/shared/team-permissions";
import type { AuthedContext } from "../../lib/user-context";

export interface ReviewLink {
  id: string;
  platform: "google" | "nicejob" | "custom";
  url: string;
  label: string | null;
  position: number;
}

async function myMembership(ctx: AuthedContext): Promise<{ team_id: string; role: string } | null> {
  const { data } = await ctx.supabase
    .from("team_members" as any)
    .select("team_id, role")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return (data as any) ?? null;
}

export async function listReviewLinksService(ctx: AuthedContext): Promise<{ links: ReviewLink[] }> {
  const teamId = (await myMembership(ctx))?.team_id;
  if (!teamId) return { links: [] };
  const { data } = await (ctx.supabase as any)
    .from("team_review_links")
    .select("id, platform, url, label, position")
    .eq("team_id", teamId)
    .order("position", { ascending: true });
  return { links: (data as ReviewLink[]) ?? [] };
}

export const setReviewLinksInputSchema = z.object({
  links: z
    .array(
      z.object({
        platform: z.enum(["google", "nicejob", "custom"]),
        url: z.string().url().max(500),
        label: z.string().max(60).nullable().optional(),
      }),
    )
    .max(10),
});

export async function setReviewLinksService(
  ctx: AuthedContext,
  data: z.infer<typeof setReviewLinksInputSchema>,
): Promise<{ links: ReviewLink[] }> {
  const membership = await myMembership(ctx);
  if (!membership) throw Object.assign(new Error("No team"), { status: 400 });
  /*
   * RLS already refuses this write, but silently: the delete matches no rows,
   * the insert comes back empty, and the caller was told "Review links saved".
   */
  if (!can(membership.role, "manage_users")) {
    throw Object.assign(new Error("Only owners and admins can change review links."), {
      status: 403,
    });
  }
  const teamId = membership.team_id;

  const { error: deleteError } = await (ctx.supabase as any)
    .from("team_review_links")
    .delete()
    .eq("team_id", teamId);
  if (deleteError) throw new Error(deleteError.message);
  if (data.links.length === 0) return { links: [] };

  const rows = data.links.map((l, i) => ({
    team_id: teamId,
    platform: l.platform,
    url: l.url,
    label: l.label ?? null,
    position: i,
  }));
  const { data: inserted, error } = await (ctx.supabase as any)
    .from("team_review_links")
    .insert(rows)
    .select("id, platform, url, label, position");
  if (error) throw new Error(error.message);
  return { links: (inserted as ReviewLink[]) ?? [] };
}

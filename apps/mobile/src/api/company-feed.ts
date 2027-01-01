import { supabase } from "@/lib/supabase";

/**
 * The project row that holds the company's feed, made on the first ask.
 *
 * Null when there is no feed to post to: an outside collaborator, or a
 * database that has not had 20270102120000_company_feed.sql run yet.
 */
export async function getCompanyFeedId(): Promise<string | null> {
  // The generated types do not know the function yet.
  const { data, error } = await (supabase as any).rpc("company_feed_project");
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error(error.message);
  return typeof data === "string" ? data : null;
}

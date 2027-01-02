import { isMissingTable } from "../../lib/postgrest";
import { getSupabaseAdmin } from "../../lib/supabase";

export interface PageSigningState {
  status: "out" | "completed" | "declined";
  /** The role it waits on: "Customer". */
  waitingFor: string | null;
}

/**
 * Where each of these documents stands, for the list of them. The caller has
 * already been allowed to see the documents. A list without this is still a
 * list, so a failure leaves it out rather than taking the screen down.
 */
export async function signingByPage(pageIds: string[]): Promise<Map<string, PageSigningState>> {
  const found = new Map<string, PageSigningState>();
  const chunks: string[][] = [];
  for (let i = 0; i < pageIds.length; i += 100) chunks.push(pageIds.slice(i, i + 100));
  await Promise.all(
    chunks.map(async (ids) => {
      const { data, error } = await (getSupabaseAdmin() as any)
        .from("document_signings")
        .select("page_id, status, created_at, document_signers(role, status, position)")
        .in("page_id", ids)
        .order("created_at", { ascending: false });
      if (error && !isMissingTable(error)) console.warn("[signing] list failed", error.message);
      const seen = new Set<string>();
      for (const row of (data as any[]) ?? []) {
        // Newest first: only the latest request says anything about now.
        if (seen.has(row.page_id)) continue;
        seen.add(row.page_id);
        if (row.status === "cancelled") continue;
        const next = [...(row.document_signers ?? [])]
          .sort((a: any, b: any) => a.position - b.position)
          .find((s: any) => s.status !== "signed");
        found.set(row.page_id, {
          status: row.status,
          waitingFor: row.status === "out" ? (next?.role ?? null) : null,
        });
      }
    }),
  );
  return found;
}

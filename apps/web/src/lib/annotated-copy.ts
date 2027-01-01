import { supabase } from "@/integrations/everlumen/client";
import { isPendingMigrationError } from "@/lib/supabase-errors";

/**
 * Record which photo an annotated copy was drawn on, and whether it hides part
 * of it. The project's customer link leaves the original out when it does.
 *
 * Runs after the copy is saved and never throws: the copy is safe either way.
 * False means a covering copy could not be marked, so the original would still
 * be on the customer link and the person has to be told.
 */
export async function linkAnnotatedCopy(
  copyId: string,
  sourceId: string,
  covers: boolean,
): Promise<boolean> {
  const db = supabase as any;
  try {
    const { data: source, error: readError } = await db
      .from("photos")
      .select("annotated_from, covers_original")
      .eq("id", sourceId)
      .maybeSingle();
    if (readError) {
      if (isPendingMigrationError(readError)) {
        // Before 20270101180000 is applied: keep the link, without the mark.
        await db.from("photos").update({ annotated_from: sourceId }).eq("id", copyId);
      }
      return !covers;
    }
    if (!source) return !covers;
    // Drawing on a covered copy keeps what it covers.
    const covering = covers || !!source.covers_original;
    const { data: rows, error } = await db
      .from("photos")
      .update({ annotated_from: source.annotated_from ?? sourceId, covers_original: covering })
      .eq("id", copyId)
      .select("id");
    return !covering || (!error && !!rows?.length);
  } catch {
    return !covers;
  }
}

export const COPY_NOT_LINKED =
  "Saved, but the original may still show on the project's share link. Delete the original if customers shouldn't see it.";

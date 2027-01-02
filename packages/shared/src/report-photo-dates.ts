/**
 * "Show date and time on photos", a choice each report makes. Off to start.
 *
 * Kept as a hidden note in the report's summary, beside the one saying what
 * wrote the report (see template-filing.ts). It holds the time zone of whoever
 * turned it on: the PDF is drawn on a server in another zone, and would
 * otherwise print a morning photo as the afternoon.
 */
const NOTE = /\s*<!--\s*photo-dates:\s*([^>\s]*)\s*-->/gi;

/** The time zone to print photo times in, or null when they are not shown. */
export function photoDatesZone(summary: string | null | undefined): string | null {
  const found = new RegExp(NOTE.source, "i").exec(summary ?? "");
  return found ? found[1] || "UTC" : null;
}

/** The summary with the choice turned on or off. Everything else in it stays. */
export function withPhotoDates(summary: string | null | undefined, on: boolean): string | null {
  const rest = (summary ?? "").replace(NOTE, "").trim();
  if (!on) return rest || null;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return [rest, `<!-- photo-dates:${zone} -->`].filter(Boolean).join("\n\n");
}

/** "Dec 31, 2026, 9:52 AM", in the given zone or the reader's own. */
export function photoTakenLabel(iso: string | null | undefined, zone?: string): string | null {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const format = (timeZone?: string) =>
    at
      .toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone,
      })
      // Some engines put a narrow space before AM, which the PDF fonts lack.
      .replace(/\u202f/g, " ");
  try {
    return format(zone);
  } catch {
    return format("UTC");
  }
}

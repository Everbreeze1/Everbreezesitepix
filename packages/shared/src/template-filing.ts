/**
 * Which project tab a document made from a template files under.
 *
 * A template can say so itself (`body.filesUnder`, set by the chip in
 * Templates). Most never have been asked, and they all used to count as
 * reports, which is how invoices and timesheets ended up in the Reports tab.
 * So an unasked template is filed by its name, and the chip still overrules it.
 */
export type TemplateFiling = "report" | "invoice" | "document";

const PAPERWORK =
  /\b(timesheets?|change orders?|quot(?:e|es|ation|ations)|estimates?|proposals?|contracts?|agreements?|permits?|waivers?|receipts?|work orders?|authori[sz]ations?|letters?|forms?|claim log|sign-?offs?|scope|feature sheet|warrant(?:y|ies))\b/i;

export function templateFiling(name: string | null | undefined, chosen: unknown): TemplateFiling {
  if (chosen === "invoice" || chosen === "document" || chosen === "report") return chosen;
  const title = name ?? "";
  if (/\binvoices?\b/i.test(title)) return "invoice";
  if (/\breports?\b/i.test(title)) return "report";
  return PAPERWORK.test(title) ? "document" : "report";
}

/** How a report came to exist. What the chip on a report row says. */
export type ReportMaking = "job" | "photos" | "walkthrough" | "hand";

export const REPORT_MAKING_LABEL: Record<ReportMaking, string> = {
  job: "AI, whole job",
  photos: "AI, picked photos",
  walkthrough: "AI, walkthrough",
  hand: "Written by hand",
};

/** A built report carries `wid:<walkthrough id>` in its summary when a walkthrough wrote it. */
export function builtReportMaking(summary: string | null | undefined): ReportMaking {
  return /\bwid:[0-9a-f-]{8,}/i.test(summary ?? "") ? "walkthrough" : "hand";
}

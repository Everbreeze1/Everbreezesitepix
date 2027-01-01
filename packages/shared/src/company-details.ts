import { can } from "./team-permissions";

/**
 * Whose company details go on what a person makes.
 *
 * Name, logo, phone, address and the watermark switch are columns on each
 * person's own `profiles` row, and every report, share page and document is
 * branded from its author's row. That let anybody on a team put a different
 * company name or logo in front of a client, and left a crew member who never
 * filled the form in with no letterhead at all.
 *
 * So the owner's details are the company's (Aj, 2026-12-31: "make sure that
 * only people with privileges have control over this, like the owner"). An
 * owner or admin still brands from their own row, as they always have. Anyone
 * else on the team carries the owner's.
 */
export type CompanyDetails = {
  company: string | null;
  company_logo_url: string | null;
  company_phone: string | null;
  company_address: string | null;
  watermark_enabled: boolean | null;
};

/** The columns to select, as PostgREST wants them. */
export const COMPANY_DETAIL_COLUMNS =
  "company, company_logo_url, company_phone, company_address, watermark_enabled";

/** Owners and admins, and somebody with no team, who is the whole company. */
export function usesOwnCompanyDetails(role: string | null | undefined): boolean {
  return !role || can(role, "manage_users");
}

/** The five company fields of a profile row and nothing else on it. */
export function pickCompanyDetails(row: unknown): CompanyDetails | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Partial<CompanyDetails>;
  return {
    company: r.company ?? null,
    company_logo_url: r.company_logo_url ?? null,
    company_phone: r.company_phone ?? null,
    company_address: r.company_address ?? null,
    watermark_enabled: r.watermark_enabled ?? null,
  };
}

/**
 * A profile with its company fields replaced by the team owner's.
 *
 * All five or none, so a page never mixes one company's name with another's
 * phone number. An owner who has filled in neither a name nor a logo has no
 * letterhead to lend, and the profile is left as it was.
 */
export function withCompanyDetails<T>(profile: T, details: CompanyDetails | null | undefined): T {
  if (!profile || !details) return profile;
  if (!details.company?.trim() && !details.company_logo_url) return profile;
  return { ...profile, ...details };
}

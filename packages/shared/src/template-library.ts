import { titleWithinProject } from "./title-within-project";

/**
 * The document template library is two lists, and they never mix.
 *
 * Samples ship with Everlumen. Every company sees the same ones, nobody can
 * change them, and nothing a company does makes one disappear. Company
 * templates are everything the company wrote, changed or saved off a job.
 *
 * A company's version of a sample used to take the sample's place, so samples
 * vanished as people worked. Now it sits in the company's own group instead.
 */
export const COMPANY_TEMPLATES = "Company templates";
export const SAMPLES = "Samples";

/**
 * Names for a plain dropdown, which has no groups to tell the two lists apart.
 *
 * A company's version of a sample usually keeps the sample's name, so the
 * company's one says whose it is wherever both would read the same.
 */
export function distinctTemplateNames<T extends { name: string; isSample: boolean }>(
  rows: readonly T[],
): T[] {
  const key = (name: string) => name.trim().toLowerCase();
  const samples = new Set(rows.filter((r) => r.isSample).map((r) => key(r.name)));
  return rows.map((r) =>
    !r.isSample && samples.has(key(r.name)) ? { ...r, name: `${r.name} (company)` } : r,
  );
}

/**
 * The live company version of a sample, if there is one. Editing a sample opens
 * this rather than making another, so one sample never grows two versions.
 */
export function companyVersionOf<
  T extends { isSample: boolean; archived: boolean; copiedFrom: string | null | undefined },
>(sampleId: string, rows: readonly T[]): T | null {
  return rows.find((r) => !r.isSample && !r.archived && r.copiedFrom === sampleId) ?? null;
}

/**
 * What to offer as the name when a project document is saved as a template.
 *
 * Never the document's own title when it can be helped: that leads with the
 * job ("Fedex - 8251 Bruceville Rd - Site Report"), and a template is for
 * every job.
 */
export function suggestedTemplateName(args: {
  title: string;
  projectName?: string | null;
  sourceName?: string | null;
}): string {
  const source = args.sourceName?.trim();
  if (source) return source;
  return titleWithinProject(args.title, args.projectName);
}

/**
 * Whether using a project template also makes reports on the job.
 *
 * Off: the owner wants reports started from one place, New report in the job's
 * Reports tab. A blank report appearing with every new job read as a phantom.
 * Report sections already in a project template stay stored but are neither
 * listed nor applied, and the report templates they point at are untouched.
 */
export const PROJECT_TEMPLATES_ADD_REPORTS = false;

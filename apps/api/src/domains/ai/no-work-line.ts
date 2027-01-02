/**
 * "The notes on file do not describe the work performed."
 *
 * The drafting rules ask for that sentence when the material says nothing about
 * the visit. The model also wrote it above a full account of an inspection,
 * because nothing had been repaired, so a client read a report that denied its
 * own contents. The prompt says when not to use it; this makes sure.
 */
const NO_WORK_SENTENCE =
  /(^[ \t]*(?:[-*][ \t]+)?|[.!?][ \t]+)The (?:field |available )?notes(?: on file)? do not describe (?:the |any )?(?:specific )?work\b[^\n]*?(?<!\b(?:St|Rd|Ave|Dr|Blvd|Ln|Ct|Hwy|Mt|Mr|Mrs|Ms|No))\.(?=\s+[A-Z]|[ \t]*$)[ \t]*/gim;

/** Anything left to read once headings and empty bullets are set aside. */
function hasProse(markdown: string): boolean {
  return markdown.split("\n").some((line) => !/^\s*#/.test(line) && /[a-z0-9]/i.test(line));
}

/** Drops the sentence when the draft does describe the visit, and repeats of it when it does not. */
export function tidyNoWorkLine(markdown: string): string {
  const without = markdown
    .replace(NO_WORK_SENTENCE, (_, lead: string) => lead)
    .replace(/^[ \t]*[-*][ \t]*$\n?/gm, "");
  if (hasProse(without)) return without;
  let kept = false;
  return markdown
    .replace(NO_WORK_SENTENCE, (sentence, lead: string) => {
      if (kept) return lead;
      kept = true;
      return sentence;
    })
    .replace(/^[ \t]*[-*][ \t]*$\n?/gm, "");
}

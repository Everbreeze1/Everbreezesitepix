import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The mobile client must SEND the fields the services actually require.
 *
 * `tests/mobile-rpc-shapes.test.ts` guards the other direction - that the phone
 * reads the field names a service returns. This one guards the request, and it
 * exists because the unguarded direction failed in production:
 *
 *   createPhotoShare   `allowDownload: z.boolean()` is required, with no
 *                      default and no `.optional()`. The phone sent only
 *                      `photoId` and `expiresInHours`, the registry runs
 *                      `.parse()` before the service, and so EVERY photo Share
 *                      tap on the phone was rejected before any code ran.
 *
 * Nothing caught it. The op name was real, both fields sent were real, every
 * table and column existed, and TypeScript was satisfied because the client
 * declares its own request types and they typecheck against themselves. It is
 * the same failure shape as the API-host outage: correct-looking code that only
 * fails against the live server.
 *
 * So this reads BOTH sides - the zod schema for what is required, the mobile
 * source for what is sent - and compares them. Neither side is a copy of the
 * contract; they are the contract.
 */

const ROOT = process.cwd();

/**
 * Source with comments removed.
 *
 * Necessary here, not cosmetic: a comma inside a comment sitting between two
 * object properties splits the property list in the wrong place, and the
 * parser below then reads the first word of the prose as a field name. That
 * produced a false positive on `createPhotoComment` the first time this ran.
 *
 * The lookbehind is required by `tests/invariants.test.ts`: an unguarded `/*`
 * opens a comment at any slash-star, including the one inside `accept="image/*"`,
 * and then swallows everything to the next star-slash.
 */
const stripComments = (src: string) =>
  src.replace(/(?<![\w"'])\/\*[\s\S]*?\*\//g, "").replace(/(?<!:)\/\/.*$/gm, "");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".expo") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/** The `{...}` literal starting at or after `from`, brace-balanced. */
function balanced(src: string, from: number): string | null {
  const start = src.indexOf("{", from);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

/** Split an object literal into its top-level entries, ignoring nested commas. */
function topEntries(literal: string): string[] {
  const inner = literal.slice(1, -1);
  const out: string[] = [];
  let depth = 0;
  let buf = "";
  for (const ch of inner) {
    if (ch === "(" || ch === "{" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "}" || ch === "]") depth -= 1;
    if (ch === "," && depth === 0) {
      out.push(buf);
      buf = "";
    } else buf += ch;
  }
  out.push(buf);
  return out.map((e) => e.trim()).filter(Boolean);
}

/** The keys a `z.object({...})` literal demands, ignoring the optional ones. */
function requiredOf(literal: string): string[] {
  const required: string[] = [];
  for (const entry of topEntries(literal)) {
    const key = /^([A-Za-z_]\w*)\s*:/.exec(entry);
    if (!key) continue;
    const value = entry.slice(key[0].length);
    // A field with a default or marked optional does not have to be sent.
    if (/\.optional\(\)|\.default\(|\.nullish\(\)/.test(value)) continue;
    required.push(key[1]);
  }
  return required;
}

/** Every `*InputSchema` and the top-level keys it demands. */
function namedSchemas(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const file of walk(join(ROOT, "apps/api/src"))) {
    const src = stripComments(readFileSync(file, "utf8"));
    const re = /export const (\w*InputSchema)\s*=\s*z\.object\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const literal = balanced(src, m.index + m[0].length - 1);
      if (literal) map.set(m[1], requiredOf(literal));
    }
  }
  return map;
}

/**
 * Every registered op and the fields it requires.
 *
 * Two wirings, because the registry uses both and reading only the first left a
 * quarter of the surface unguarded. Most ops name a `*InputSchema` and parse
 * it; forty-six declare `z.object({...})` INLINE in the registry, and those
 * include several the phone calls - `setProjectAssignees`, `inviteMember`,
 * `updateMemberRole`, `chatWithAssistant`.
 *
 * The first version of this test saw none of them. That was noticed by hand
 * while building the assistant screen, not by the test reporting its own blind
 * spot, which is the argument for the coverage assertions below.
 */
function opRequirements(): Map<string, string[]> {
  const schemas = namedSchemas();
  const src = stripComments(
    readFileSync(join(ROOT, "apps/api/src/domains/rpc/registry.ts"), "utf8"),
  );
  const map = new Map<string, string[]>();

  const named = /^ {2}(\w+):\s*(?:authed|pub\w*)\(\s*\n?\s*\(d\)\s*=>\s*(\w+InputSchema)\.parse/gm;
  let m: RegExpExecArray | null;
  while ((m = named.exec(src)) !== null) map.set(m[1], schemas.get(m[2]) ?? []);

  // Inline: take each op's own block and read the first `z.object(` inside it.
  const entry = /^ {2}(\w+):\s*(?:authed|pub\w*)\(/gm;
  while ((m = entry.exec(src)) !== null) {
    const op = m[1];
    if (map.has(op)) continue;
    const rest = src.slice(m.index + m[0].length);
    const next = /^ {2}\w+:\s*(?:authed|pub\w*)\(/m.exec(rest);
    const block = rest.slice(0, next ? next.index : 2000);
    // Prettier splits `z.object(` across lines when the call is long enough,
    // so the search has to tolerate both formattings.
    const at = block.search(/z\s*\.?\s*\n?\s*\.?object\(/);
    if (at === -1) continue;
    const literal = balanced(block, at);
    if (literal) map.set(op, requiredOf(literal));
  }

  return map;
}

type Site = { op: string; sent: Set<string>; file: string };

/** Every `rpc("op", { ... })` in the mobile app whose payload is a literal. */
function callSites(): { sites: Site[]; skipped: number } {
  const sites: Site[] = [];
  let skipped = 0;
  for (const file of walk(join(ROOT, "apps/mobile"))) {
    const src = stripComments(readFileSync(file, "utf8"));
    /*
     * The type argument is `[^()]*`, not `[^>]*` and not a lazy `[\s\S]*?`.
     *
     * `<[^>]*>` cannot see a NESTED generic: in
     * `rpc<Partial<ApplyResult>>("applyProjectBlueprint", ...)` it stops at the
     * first `>` and never reaches the paren. Eleven ops were invisible that
     * way - `applyProjectBlueprint`, `chatWithAssistant`,
     * `listProjectDocumentTree`, `listTaskCollaboration` among them - and they
     * were not counted as skipped either, so the guard reported full health
     * while quietly reading less than it looked like it was.
     *
     * A lazy `[\s\S]*?` fixes the nesting and introduces a worse fault: it
     * happily spans the gap between one `rpc` and a LATER call's paren,
     * swallowing whole call sites. It found fewer than the original.
     *
     * Forbidding parens inside the type argument settles both. A generic never
     * contains one, and a call boundary always does, so the match cannot cross
     * from one call into the next. 78 sites against the original's 67, with
     * none of the original's lost.
     */
    // `(supabase as any).rpc(...)` calls a Postgres function, not an API op.
    const re = /(?<!supabase(?: as any\))?\s*\.\s*)\brpc\s*(?:<[^()]*>)?\s*\(\s*"(\w+)"\s*,/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const literal = balanced(src, m.index + m[0].length - 1);
      if (!literal) {
        skipped += 1;
        continue;
      }
      const entries = topEntries(literal);
      // A spread hides its keys from a static read. Counted, not guessed at.
      if (entries.some((e) => e.startsWith("..."))) {
        skipped += 1;
        continue;
      }
      const sent = new Set<string>();
      for (const entry of entries) {
        const key = /^([A-Za-z_]\w*)/.exec(entry);
        if (key) sent.add(key[1]);
      }
      sites.push({ op: m[1], sent, file: relative(ROOT, file).replace(/\\/g, "/") });
    }
  }
  return { sites, skipped };
}

describe("every mobile request carries the fields its schema requires", () => {
  const required = opRequirements();
  const { sites, skipped } = callSites();

  it("read enough of both sides to be meaningful", () => {
    /*
     * The vacuity guard. Every assertion below is "no offenders found", which
     * is exactly what a parser that silently matched nothing would also report.
     *
     * The op floor is deliberately close to the real total (178 at the time of
     * writing). It was 100 while a quarter of the registry went unread, and a
     * loose floor is precisely what let that pass unnoticed: the test was
     * green, the number was "over 100", and forty-six ops were invisible.
     */
    expect(required.size).toBeGreaterThan(170);
    /*
     * 65 checked and 13 skipped at the time of writing, from 78 matched.
     *
     * Set close to the real number on purpose: a loose floor is what let a
     * broken type-argument pattern hide eleven call sites while this same
     * assertion stayed green. The floor is on what is CHECKED, not on what is
     * matched, so a change that pushed everything through a spread would trip
     * it rather than passing on a healthy-looking match count.
     */
    expect(sites.length).toBeGreaterThan(60);
  });

  it("sends every required field", () => {
    const offenders: string[] = [];
    for (const site of sites) {
      const fields = required.get(site.op);
      if (!fields?.length) continue;
      const missing = fields.filter((f) => !site.sent.has(f));
      if (missing.length) {
        offenders.push(`${site.op} omits ${missing.join(", ")} (${site.file})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("calls ops that are actually registered", () => {
    // Cheap, and the same class of bug one step earlier: an op name that does
    // not resolve is a 404 the client reports as "Request failed".
    const known = new Set(required.keys());
    const registry = stripComments(
      readFileSync(join(ROOT, "apps/api/src/domains/rpc/registry.ts"), "utf8"),
    );
    const unknown = sites
      .map((s) => s.op)
      .filter((op) => !known.has(op) && !registry.includes(`  ${op}:`));
    expect(Array.from(new Set(unknown))).toEqual([]);
  });

  it("names what it could not check, so the gap is visible", () => {
    /*
     * Payloads built from a variable or carrying a spread cannot be read
     * statically. That is a real limit rather than a pass, and it is asserted
     * so a refactor that pushed every call through a helper would show up here
     * as coverage collapsing rather than as a green run.
     */
    expect(skipped).toBeLessThan(sites.length);
  });
});

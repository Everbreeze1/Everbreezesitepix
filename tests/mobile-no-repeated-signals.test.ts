import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * A row says a thing once.
 *
 * Not a style rule. Every one of these was a real screen saying the same fact
 * two or three times a few points apart, and the cost is not only clutter: a
 * screen reader reads every copy. The portfolio card announced "1 photo, Crewe
 * England, live. Live."
 *
 * Where a signal IS deliberately doubled, it stays. `ListRow`'s unread state
 * draws a dot AND tints the row, and its own comment argues the case: a dot is
 * easy to miss on a list held at arm's length in daylight, and a tint alone
 * disappears for anyone who cannot separate it from the card behind it. That
 * pair is a decision. Three copies of a number was not.
 */

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("the home notifications bell", () => {
  const home = () => read("apps/mobile/app/(app)/(tabs)/index.tsx");

  it("states the count once, in the label", () => {
    /*
     * It used to carry "9 unread" in the subtitle, a "9" count badge, and the
     * unread dot. The badge was the third copy of a number the subtitle
     * already gave in words. The redesign moved notifications from a row to a
     * bell in the header; the count now lives only in its spoken label.
     */
    const s = home().replace(/\s+/g, " ");
    expect(s).toContain(
      'unread === 0 ? "Notifications, nothing unread" : `Notifications, ${unread} unread`',
    );
    expect(s).not.toContain("<CountBadge count={unread}");
  });

  it("keeps a visible dot when something is unread", () => {
    // The label is for a screen reader; somebody looking needs the dot.
    expect(home()).toContain("{unread > 0 ? (");
  });
});

describe("the write-up actions", () => {
  const screen = () => read("apps/mobile/app/(app)/summary/[summaryId].tsx");

  it("gives every action an icon", () => {
    /*
     * "Rename" was the only one of four without one, which made it read as the
     * odd item in the stack rather than as a peer.
     */
    const s = screen().replace(/\s+/g, " ");
    for (const label of ["Rename", "Edit the write-up", "Delete write-up"]) {
      const at = s.indexOf(`label="${label}"`);
      expect(at, `${label} is no longer on this screen`).toBeGreaterThan(-1);
      /*
       * Bounded by this Button's own closing tag, not by a character count.
       * A fixed window reached into the NEXT button and found ITS icon, so
       * deleting the Rename icon still passed - which is the exact regression
       * this test exists for.
       */
      const end = s.indexOf("/>", at);
      expect(end, `${label} has no closing tag`).toBeGreaterThan(at);
      expect(s.slice(at, end), label).toContain("icon={");
    }
  });

  it("uses the app's one rename icon rather than a third", () => {
    /*
     * `PenLine` is what Rename already uses on a document folder and on a
     * snippet. Introducing a different glyph here would have made three icons
     * for one verb.
     */
    const s = screen().replace(/\s+/g, " ");
    expect(s).toContain('label="Rename" icon={PenLine}');

    for (const [file, needle] of [
      // A folder's Rename now sits in its kebab sheet, so it is an object prop.
      ["apps/mobile/app/(app)/project/[id]/documents.tsx", "icon: PenLine"],
      ["apps/mobile/src/ui/SnippetSheet.tsx", "icon={PenLine}"],
    ] as const) {
      expect(read(file), file).toContain(needle);
    }
  });

  it("does not use one glyph for two different verbs on one screen", () => {
    /*
     * The reason the body editor moved to `NotebookPen`: renaming and rewriting
     * are different actions and were drawing the same pen. `NotebookPen`
     * already means "something written up" in `DailyLogCard`, so it is the
     * closer fit for the body anyway.
     */
    const s = screen().replace(/\s+/g, " ");
    expect(s).toContain('label="Edit the write-up" icon={NotebookPen}');
    expect(read("apps/mobile/src/ui/DailyLogCard.tsx")).toContain("icon={NotebookPen}");
  });
});

describe("the portfolio card", () => {
  it("leaves the published state to the badge", () => {
    // Guarded here as well as in mobile-portfolio.test.ts, because the two
    // halves live in different files and drifting apart loses the state.
    const view = read("apps/mobile/src/api/portfolio-view.ts");
    expect(view).not.toContain('parts.push(isPublished(project) ? "live" : "draft")');
    expect(read("apps/mobile/app/(app)/portfolio.tsx")).toContain(
      'label={isPublished(project) ? "Live" : "Draft"}',
    );
  });
});

describe("the pipeline stage list", () => {
  it("does not repeat the selected chip as a section header", () => {
    /*
     * "Lead/Quoted 0" sat directly under "LEAD/QUOTED (0)". The chip row is the
     * section header on that screen.
     */
    const s = read("apps/mobile/app/(app)/pipelines.tsx").replace(/\s+/g, " ");
    expect(s).not.toContain('title={stage ? `${stage.name} (${inStage.length})` : "Stages"}');
    /*
     * The chip row and its list became the web's board: a stage is now a
     * column, and its header is the one place the stage's name and count
     * appear. No section header above the columns says either again.
     */
    expect(s).not.toContain("<SectionHeader");
    const column = read("apps/mobile/src/components/PipelineBoard.tsx").replace(/\s+/g, " ");
    expect(column).toContain("accessibilityLabel={stageCountLabel(title, count)}");
    expect(column).not.toContain("{title} ({count})");
  });
});

/*
 * Nobody is named by a raw address.
 *
 * The team roster showed the workspace owner as "marklagura223@gmail" above
 * ".com" - broken across its own domain, which reads as a rendering fault
 * rather than as a person. The same fallback was written out six separate
 * times, so the same bug existed in six places and had been fixed in none.
 *
 * `personName` is now the single answer. This suite exists because the fix is
 * the kind that gets undone by somebody writing a seventh one.
 */
describe("every display name goes through one helper", () => {
  const SITES = [
    "apps/mobile/src/api/team-roster.ts",
    "apps/mobile/src/api/subcontractor-view.ts",
    "apps/mobile/src/api/photo-comments-view.ts",
    "apps/mobile/src/api/member-projects-view.ts",
    "apps/mobile/src/api/project-assignees-view.ts",
    "apps/mobile/src/api/task-mentions.ts",
  ];

  for (const file of SITES) {
    it(`${file.split("/").pop()} uses personName`, () => {
      expect(read(file)).toContain("personName(");
    });
  }

  it("and nobody has written a seventh copy of the fallback", () => {
    /*
     * The shape being banned: `x.fullName || x.email` straight into a title.
     * Matched with whitespace normalised, because prettier reflows it and a
     * multi-line regex would quietly stop matching.
     */
    const dir = "apps/mobile/src/api";
    const offenders: string[] = [];
    for (const name of readdirSync(join(ROOT, dir))) {
      if (!name.endsWith(".ts")) continue;
      const file = `${dir}/${name}`;
      // The watcher list is the documented exception, below.
      if (name === "task-watchers-view.ts") continue;
      const s = read(file).replace(/\s+/g, " ");
      if (/(?:full_?[Nn]ame)\??\.?(?:trim\(\))?\s*\|\|\s*\w+\.?\w*\.?email/.test(s)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("except the watcher list, which keeps the whole address on purpose", () => {
    /*
     * Not an oversight, and the one place "making it consistent" would be
     * wrong: the watcher list answers "who is getting mailed about this", and
     * the domain is how you tell a colleague from a subcontractor you are about
     * to copy in.
     */
    const s = read("apps/mobile/src/api/task-watchers-view.ts");
    expect(s).toContain('watcher.email?.trim() || "Teammate"');
    expect(s).toContain('Do not "make this consistent"');
  });
});

/*
 * One action, offered once.
 *
 * Two blue buttons doing the same thing, touching each other at the bottom of
 * the screen, is not "discoverable" - it is a screen that looks unfinished, and
 * it makes the reader stop to work out whether the two differ.
 */
describe("a screen offers each action once", () => {
  it("the walkthroughs FAB hides while the empty state offers the same thing", () => {
    /*
     * With nothing recorded, `ListEmptyComponent` draws "Record walkthrough"
     * (it said "Record one" before the tab was reworked around the video and
     * its AI Summary) and the FAB drew the same action directly beside it.
     * Same destination, same colour, abutting. The project photo grid already
     * hid its FAB on this condition; this screen had not followed it.
     */
    const s = read("apps/mobile/app/(app)/project/[id]/walkthroughs.tsx").replace(/\s+/g, " ");
    expect(s).toContain("{isLoading || walkthroughs.length === 0 ? null : (");
    expect(s).toContain('label: "Record walkthrough"');
    // The empty page carries the one button while the rail is away.
    expect(s).toContain("<WalkthroughsEmpty");
    expect(read("apps/mobile/src/components/walkthrough/WalkthroughsEmpty.tsx")).toContain(
      'label="Record walkthrough"',
    );
  });

  it("and the project photo FAB is the only capture control, even on an empty job", () => {
    /*
     * Jon (2026-09-27) wants the first photo of a new job taken from the same
     * right-hand spot as every other, so the rail stays up on an empty grid
     * and the "No photos yet" empty state no longer carries its own button.
     */
    const s = read("apps/mobile/app/(app)/project/[id]/index.tsx").replace(/\s+/g, " ");
    expect(s).toContain(") : selecting ? null : ( <ActionRail");
    expect(s).not.toContain('label: "Take photos"');
  });

  it("no other screen floats an unguarded action", () => {
    /*
     * Every floating action is now the shared `ActionRail`, which keeps them
     * all in the lower right where a right-handed thumb rests. Any screen that
     * floats one has to answer the same question the first two did: is the
     * empty state already offering this? So each file drawing a rail must
     * guard it on an empty list, or be listed here with its reason.
     *
     * Home is exempt: its rail is tablet-only and replaces the New project
     * button in the hero row, which is not drawn there, so nothing on the
     * screen offers the action twice.
     */
    const EXEMPT = new Set([
      join(ROOT, "apps/mobile/app/(app)/(tabs)/index.tsx"),
      // Its empty state has no capture button; see the test above.
      join(ROOT, "apps/mobile/app/(app)/project/[id]/index.tsx"),
    ]);
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, out);
        else if (name.endsWith(".tsx")) out.push(full);
      }
      return out;
    };
    const floating = walk(join(ROOT, "apps/mobile/app")).filter((f) => {
      const s = readFileSync(f, "utf8");
      return s.includes("styles.fab") || s.includes("<ActionRail");
    });
    // The two that set the rule are still among them.
    expect(floating.some((f) => f.endsWith("walkthroughs.tsx"))).toBe(true);
    expect(floating.some((f) => f.endsWith(join("[id]", "index.tsx")))).toBe(true);
    for (const f of floating) {
      if (EXEMPT.has(f)) continue;
      expect(readFileSync(f, "utf8").replace(/\s+/g, " "), f).toMatch(/length === 0 \? null : \(/);
    }
  });
});

describe("two rows in one list do not share a glyph", () => {
  it("Documents and Site logs are told apart", () => {
    /*
     * Both drew `FileText`, four rows apart in the same card, which is the same
     * as neither having an icon. Site logs is "the day's photos, written up",
     * which is what `NotebookPen` already means on the Daily Log card - so the
     * two places a site log appears now look like each other too.
     */
    /*
     * The list they shared was the Details tab, which is gone (Jon,
     * 2026-09-28). The same two now sit side by side in the tab row.
     */
    const s = read("apps/mobile/app/(app)/project/[id]/index.tsx").replace(/\s+/g, " ");
    expect(s).toContain('label: "Documents", icon: FileText');
    expect(s).toContain('label: "Site logs", icon: NotebookPen');
    expect(read("apps/mobile/src/ui/DailyLogCard.tsx")).toContain("icon={NotebookPen}");
  });
});

/*
 * A row's title gets the width it needs.
 *
 * `ListRow` draws a trailing chevron whenever it is tappable, which is right
 * for a navigation row and wrong for one that already carries its own
 * controls. Three screens had three icon buttons AND the chevron competing
 * with the title for one line, and the title lost: checklist items read
 * "Overall structural c...", which is no way to tell one check from another.
 *
 * A chevron beside three buttons is the least informative of the four - the
 * buttons say what they do, the chevron only says "this row does something".
 */
describe("rows with their own controls drop the chevron", () => {
  const OVERLOADED = [
    "apps/mobile/app/(app)/template/[id].tsx",
    "apps/mobile/app/(app)/workflow-template/[templateId].tsx",
  ];

  for (const file of OVERLOADED) {
    it(`${file.split("/").pop()} suppresses it`, () => {
      expect(read(file)).toContain("chevron={false}");
    });
  }

  it("documents.tsx went further: one kebab per card instead of three buttons", () => {
    /*
     * Move, copy and delete moved into each document card's kebab sheet, so
     * the title has the whole line and there is no chevron to suppress.
     */
    const s = read("apps/mobile/app/(app)/project/[id]/documents.tsx");
    expect(s).not.toContain("<ListRow");
    expect(s).toContain('onMenu={() => setMenu({ kind: "page", page })}');
  });

  it("the opt-out exists and defaults to showing it", () => {
    /*
     * Default on, so an ordinary navigation row still looks tappable. Only a
     * row that has earned the exception takes it.
     */
    const row = read("apps/mobile/src/ui/ListRow.tsx");
    expect(row).toContain("chevron = true,");
    expect(row).toContain("{onPress && chevron ?");
  });

  it("finds every row that needs it, measured across the whole element", () => {
    /*
     * Spanning to the NEXT `<ListRow`, not a fixed character window. These
     * elements run to eight thousand characters, so a window sized by guess
     * reported the fix as missing on rows that already had it - a sweep that
     * cries wolf gets ignored, which is worse than no sweep.
     */
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, out);
        else if (name.endsWith(".tsx")) out.push(full);
      }
      return out;
    };

    const offenders: string[] = [];
    for (const file of walk(join(ROOT, "apps/mobile/app"))) {
      const s = readFileSync(file, "utf8");
      const parts = s.split("<ListRow");
      for (let i = 1; i < parts.length; i++) {
        const body = parts[i];
        const buttons = (body.match(/<IconButton/g) ?? []).length;
        if (buttons >= 2 && body.includes("onPress=") && !body.includes("chevron={false}")) {
          offenders.push(file);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/*
 * A full-screen scrim says what tapping it does.
 *
 * Both lightboxes close on a tap anywhere, which is the right gesture and needs
 * no visible button. But the project one carried `accessibilityRole="button"`
 * with no label, and it has the photograph's caption inside it - so a screen
 * reader took the caption as the button's name and announced the picture's
 * description as if it were the action.
 *
 * This slipped past an earlier sweep of mine that accepted a role OR a label.
 * A role without a name is not accessible; it is a button called nothing.
 */
describe("the photo viewer names its close control", () => {
  /*
   * The two hand-rolled lightboxes this used to check are gone; both screens
   * open the shared viewer now. A tap on the photo there hides the chrome (web's
   * full-screen), so closing is an explicit, labelled button rather than a scrim.
   */
  const SCREENS = [
    "apps/mobile/app/(app)/(tabs)/gallery.tsx",
    "apps/mobile/app/(app)/project/[id]/index.tsx",
  ];

  for (const file of SCREENS) {
    it(`${file.split("/").pop()} opens the shared viewer and can close it`, () => {
      const s = read(file).replace(/\s+/g, " ");
      expect(s).toContain("<PhotoViewer");
      expect(s).toMatch(/onClose=\{\(\) => \{? ?setLightboxId\(null\)/);
    });
  }

  it("labels the close button for what it does", () => {
    const s = read("apps/mobile/src/components/photo-viewer/PhotoViewer.tsx");
    expect(s).toContain('label="Close photo"');
  });
});

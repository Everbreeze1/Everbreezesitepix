import { describe, expect, it } from "vitest";
import { CARET_LINE, REVEAL_MARGIN, revealShift } from "../apps/mobile/src/lib/doc-reveal";

/* The page above the keyboard runs from 100 to 400. */
const view = { viewTop: 100, viewHeight: 300 };

describe("keeping the typed line in view", () => {
  it("leaves the page alone when the line can be seen", () => {
    expect(revealShift({ ...view, fieldTop: 200, fieldHeight: CARET_LINE, fraction: 1 })).toBe(0);
  });

  it("scrolls up a new line that is under the keyboard", () => {
    expect(revealShift({ ...view, fieldTop: 390, fieldHeight: CARET_LINE, fraction: 0 })).toBe(
      390 + CARET_LINE + REVEAL_MARGIN - 400,
    );
  });

  it("follows the caret, not the whole of a long paragraph", () => {
    const tall = { ...view, fieldTop: 150, fieldHeight: 600 };
    expect(revealShift({ ...tall, fraction: 0.2 })).toBe(0);
    expect(revealShift({ ...tall, fraction: 1 })).toBe(150 + 600 + REVEAL_MARGIN - 400);
  });

  it("scrolls back to a line above the top", () => {
    expect(
      revealShift({ ...view, fieldTop: 40, fieldHeight: CARET_LINE, fraction: 0 }),
    ).toBeLessThan(0);
  });

  it("does nothing before anything has been measured", () => {
    expect(revealShift({ ...view, fieldTop: 0, fieldHeight: 0, fraction: 1 })).toBe(0);
    expect(
      revealShift({ viewTop: 0, viewHeight: 0, fieldTop: 9, fieldHeight: 9, fraction: 1 }),
    ).toBe(0);
  });
});

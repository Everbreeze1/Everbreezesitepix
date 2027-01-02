import { describe, expect, it } from "vitest";
import { placeNewSection } from "../packages/shared/src/report-section-order";

const row = (id: string, position: number, title: string | null) => ({ id, position, title });

describe("placeNewSection", () => {
  it("goes at the end, past the highest position rather than the count", () => {
    expect(placeNewSection([])).toEqual({ position: 0, moveDown: null });
    expect(placeNewSection([row("a", 0, "Intro"), row("b", 4, "Roof")])).toEqual({
      position: 5,
      moveDown: null,
    });
  });

  it("goes above a closing conclusion, which moves down one", () => {
    const rows = [row("a", 0, "Intro"), row("b", 1, "Roof"), row("c", 3, "<p>Conclusion</p>")];
    expect(placeNewSection(rows)).toEqual({ position: 2, moveDown: { id: "c", position: 3 } });
  });

  it("leaves a conclusion alone when it is not last", () => {
    const rows = [row("a", 0, "Conclusion"), row("b", 1, "Roof")];
    expect(placeNewSection(rows)).toEqual({ position: 2, moveDown: null });
  });
});

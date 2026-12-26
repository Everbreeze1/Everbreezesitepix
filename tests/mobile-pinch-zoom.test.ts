import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pinchSpread, zoomForPinch } from "../apps/mobile/src/lib/pinch-zoom";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("pinch to zoom", () => {
  it("needs two fingers", () => {
    expect(pinchSpread([])).toBeNull();
    expect(pinchSpread([{ pageX: 1, pageY: 1 }])).toBeNull();
    expect(
      pinchSpread([
        { pageX: 0, pageY: 0 },
        { pageX: 30, pageY: 40 },
      ]),
    ).toBe(50);
  });

  it("zooms in as fingers spread and back out as they close", () => {
    expect(zoomForPinch(0, 100, 200)).toBeCloseTo(0.25);
    expect(zoomForPinch(0.25, 200, 100)).toBeCloseTo(0);
  });

  it("stays inside the camera's 0 to 1 range", () => {
    expect(zoomForPinch(0.9, 10, 1000)).toBe(1);
    expect(zoomForPinch(0.1, 1000, 10)).toBe(0);
    expect(zoomForPinch(0.4, 0, 100)).toBe(0.4);
  });

  it("is on both the photo camera and the walkthrough recorder", () => {
    for (const file of ["capture", "walkthrough-record"]) {
      const source = read(`apps/mobile/app/(app)/project/[id]/${file}.tsx`);
      expect(source).toContain("zoom={zoom}");
      expect(source).toContain("<PinchZoomLayer zoom={zoom} onZoom={setZoom} />");
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  decodeMillimetres,
  depthAt,
  inchesBetween,
  measuredShapes,
  remeasure,
  type PhotoDepth,
} from "../apps/mobile/src/components/annotator/depth";
import {
  mapPixel,
  rotateShapesCW,
  toPhotoAfterCrop,
  toPhotoAfterRotate,
  translateShape,
  type Shape,
} from "../apps/mobile/src/components/annotator/model";

/** An upright photo with a simple lens, of whatever `mm` says is there. */
function photo(mm: (col: number, row: number) => number): PhotoDepth {
  const cols = 144;
  const rows = 192;
  const grid = new Uint16Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) grid[r * cols + c] = mm(c, r);
  return {
    width: 1440,
    height: 1920,
    cols,
    rows,
    mm: grid,
    fx: 1000,
    fy: 1000,
    cx: 720,
    cy: 960,
  };
}

const ruler = (from: { x: number; y: number }, to: { x: number; y: number }): Shape => ({
  id: "m",
  kind: "measure",
  color: "#ef4444",
  width: 8,
  from,
  to,
});

describe("measuring on a photo with depth", () => {
  it("gives the same wall the right length from any distance", () => {
    // 508 mm (20 inches) covers 508 px at 1 m and half that at 2 m.
    const near = photo(() => 1000);
    const far = photo(() => 2000);
    expect(inchesBetween(near, { x: 400, y: 900 }, { x: 908, y: 900 })).toBeCloseTo(20, 5);
    expect(inchesBetween(far, { x: 400, y: 900 }, { x: 654, y: 900 })).toBeCloseTo(20, 5);
  });

  it("measures depth as well as width", () => {
    const step = photo((c) => (c < 72 ? 1000 : 1300));
    const a = { x: 700, y: 960 };
    const b = { x: 760, y: 960 };
    expect(inchesBetween(step, a, b)).toBeCloseTo(Math.hypot(0.04 * 1300 + 20, 300) / 25.4, 5);
  });

  it("takes the nearer surface at an edge", () => {
    const edge = photo((c) => (c < 72 ? 1000 : 3000));
    expect(depthAt(edge, { x: 725, y: 960 })).toBe(1000);
  });

  it("gives nothing where the sensor was unsure, too far, or off the photo", () => {
    expect(
      depthAt(
        photo(() => 0),
        { x: 700, y: 900 },
      ),
    ).toBeNull();
    expect(
      depthAt(
        photo(() => 6000),
        { x: 700, y: 900 },
      ),
    ).toBeNull();
    expect(
      depthAt(
        photo(() => 1000),
        { x: 1440, y: 900 },
      ),
    ).toBeNull();
  });

  it("drops a length that no longer applies when an end moves without depth", () => {
    const image = { uri: "x", w: 1440, h: 1920 };
    const line = { ...ruler({ x: 1, y: 1 }, { x: 9, y: 1 }), inches: 12 } as Shape;
    expect(remeasure(line, image, null)).toMatchObject({ inches: undefined });
  });

  it("still measures after the photo is rotated and then cropped", () => {
    // Slanted both ways, so reading the wrong spot gives a different answer.
    const slant = photo((c, r) => 1000 + c * 3 + r * 2);
    const start = { uri: "x", w: 1440, h: 1920 };
    const line = ruler({ x: 405, y: 605 }, { x: 905, y: 1205 });
    const before = remeasure(line, start, slant) as { inches?: number };

    const turned = { uri: "y", w: 1920, h: 1440, toPhoto: toPhotoAfterRotate(start) };
    const [turnedLine] = rotateShapesCW([line], start);
    const crop = { x: 100, y: 50, w: 1500, h: 1200 };
    const cropped = { uri: "z", w: 1500, h: 1200, toPhoto: toPhotoAfterCrop(turned, crop) };
    const croppedLine = translateShape(turnedLine, -crop.x, -crop.y);

    expect(
      mapPixel(cropped.toPhoto, (croppedLine as { from: { x: number; y: number } }).from),
    ).toEqual({ x: 405, y: 605 });
    const after = remeasure(croppedLine, cropped, slant) as { inches?: number };
    expect(after.inches).toBeCloseTo(before.inches!, 6);
  });

  it("reads the native module's bytes", () => {
    const bytes = Buffer.from(new Uint8Array([0xe8, 0x03, 0x00, 0x00, 0x88, 0x13]));
    expect([...decodeMillimetres(bytes.toString("base64"))]).toEqual([1000, 0, 5000]);
  });
});

describe("the live ruler's lines on the saved photo", () => {
  it("draws every line with the length the sensor gave it", () => {
    const lines = [
      { from: { x: 10, y: 10 }, to: { x: 200, y: 10 }, inches: 37 },
      { from: { x: 10, y: 50 }, to: { x: 90, y: 50 }, inches: 12.5 },
    ];
    const shapes = measuredShapes({ lines, depth: null });
    expect(shapes).toMatchObject(lines.map((line) => ({ kind: "measure", ...line })));
    expect(new Set(shapes.map((s) => s.id)).size).toBe(2);
  });
});

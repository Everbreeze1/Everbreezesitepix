/**
 * Real lengths on a photo taken in the live Measure camera.
 *
 * The phone's depth sensor says how far away each part of the picture was, and
 * the lens numbers say which direction each pixel looks in. Together they place
 * both ends of a line in the room, so its length is measured rather than
 * guessed, at any distance and any angle. Import-free apart from the model, so
 * the tests can check the arithmetic.
 */
import {
  DEFAULT_COLOR,
  DEFAULT_WIDTH,
  mapPixel,
  measureWidth,
  nextId,
  type Point,
  type Shape,
  type WorkingImage,
} from "./model";

/** The depth of one photo, upright, as the native module hands it over. */
export type PhotoDepth = {
  /** The photo's own size, which `fx`..`cy` and every point are in. */
  width: number;
  height: number;
  cols: number;
  rows: number;
  /** Millimetres, row by row. 0 where the sensor was not sure. */
  mm: Uint16Array;
  /** The lens: focal lengths and centre, in photo pixels. */
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  /** Worked out from the camera (Android) rather than read by a sensor. */
  estimate?: boolean;
};

export type MeasuredLine = { from: Point; to: Point; inches: number };
export type MeasuredPhoto = {
  lines: MeasuredLine[];
  depth: PhotoDepth | null;
  /** The lines' lengths are Android's estimates. */
  estimate?: boolean;
};

/** The live ruler's lines as markup, drawn as the Measure tool draws its own. */
export function measuredShapes(measured: MeasuredPhoto): Shape[] {
  return measured.lines.map((line) => ({
    ...line,
    id: nextId(),
    kind: "measure",
    estimate: measured.estimate,
    color: DEFAULT_COLOR,
    width: measureWidth(DEFAULT_WIDTH),
  }));
}

/** The sensor is rated to about five metres. */
const MAX_MM = 5000;

/**
 * How far away a point on the photo was, in millimetres, or null.
 *
 * The same rule as `DepthGrid.distance` in the native module: the middle of
 * the cells around the point, or the nearer surface when they straddle an edge.
 */
export function depthAt(depth: PhotoDepth, p: Point): number | null {
  if (p.x < 0 || p.y < 0 || p.x >= depth.width || p.y >= depth.height) return null;
  const col = Math.floor((p.x / depth.width) * depth.cols);
  const row = Math.floor((p.y / depth.height) * depth.rows);
  const near: number[] = [];
  for (let r = Math.max(0, row - 1); r <= Math.min(depth.rows - 1, row + 1); r++) {
    for (let c = Math.max(0, col - 1); c <= Math.min(depth.cols - 1, col + 1); c++) {
      const value = depth.mm[r * depth.cols + c];
      if (value > 0) near.push(value);
    }
  }
  if (near.length < 3) return null;
  near.sort((a, b) => a - b);
  const middle = near[Math.floor(near.length / 2)];
  const flat = near[near.length - 1] - near[0] <= middle * 0.05;
  const mm = flat ? middle : near[Math.floor(near.length / 4)];
  return mm <= MAX_MM ? mm : null;
}

/** The real distance between two points on the photo, or null when either cannot be read. */
export function inchesBetween(depth: PhotoDepth, a: Point, b: Point): number | null {
  const place = (p: Point) => {
    const z = depthAt(depth, p);
    if (z === null) return null;
    return [((p.x - depth.cx) / depth.fx) * z, ((p.y - depth.cy) / depth.fy) * z, z];
  };
  const from = place(a);
  const to = place(b);
  if (!from || !to) return null;
  return Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / 25.4;
}

/**
 * A measurement with its length read again, for when an end has moved. Without
 * depth, or where it cannot be read, the old length no longer applies and is
 * dropped. Any other shape comes back untouched.
 */
export function remeasure(s: Shape, image: WorkingImage, depth: PhotoDepth | null): Shape {
  if (s.kind !== "measure") return s;
  const inches = depth
    ? inchesBetween(depth, mapPixel(image.toPhoto, s.from), mapPixel(image.toPhoto, s.to))
    : null;
  return { ...s, inches: inches ?? undefined, estimate: depth?.estimate };
}

/** The native module's little-endian 16-bit numbers. */
export function decodeMillimetres(base64: string): Uint16Array {
  const text = atob(base64);
  const out = new Uint16Array(text.length >> 1);
  for (let i = 0; i < out.length; i++) {
    out[i] = text.charCodeAt(i * 2) | (text.charCodeAt(i * 2 + 1) << 8);
  }
  return out;
}

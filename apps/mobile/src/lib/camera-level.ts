/**
 * The arithmetic behind the camera's level, kept apart from the view so it can
 * be tested without a phone.
 */

/** Within this many degrees of level the bar turns green, as on web. */
const LEVEL_TOLERANCE = 2;

/** Closer to lying flat than this, gravity says nothing useful about roll. */
const FLAT_WITHIN = 10;

export type LevelReading = {
  /** Degrees to turn the bar so it stays parallel to the real horizon. */
  angle: number;
  level: boolean;
  /** Pointed almost straight down or up, where there is no horizon to match. */
  flat: boolean;
};

/**
 * Reads the level from a gravity vector in screen axes (x right, y up, z out).
 *
 * iPhone and Android can report gravity with opposite signs, which moves the
 * raw angle by 180 degrees, and turning the phone sideways moves it by 90. A
 * level bar means the same thing in all of those, so the angle is measured to
 * the nearest quarter turn. Clamping the raw angle instead leaves an upright
 * phone that reads near 180 pinned at one end, flipping between the two.
 */
export function readLevel(x: number, y: number, z: number): LevelReading {
  "worklet";
  const inPlane = Math.sqrt(x * x + y * y);
  // No reading yet: straight, but not claimed as level.
  if (!inPlane && !z) return { angle: 0, level: false, flat: false };

  const fromFlat = (Math.atan2(inPlane, Math.abs(z)) * 180) / Math.PI;
  if (fromFlat < FLAT_WITHIN) {
    return { angle: 0, level: fromFlat < LEVEL_TOLERANCE, flat: true };
  }

  const raw = (Math.atan2(x, y) * 180) / Math.PI;
  const angle = raw - Math.round(raw / 90) * 90;
  return { angle, level: Math.abs(angle) < LEVEL_TOLERANCE, flat: false };
}

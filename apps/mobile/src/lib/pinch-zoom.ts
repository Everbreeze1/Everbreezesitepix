/**
 * The arithmetic behind pinch to zoom, kept apart from the view so it can be
 * tested without a phone.
 *
 * expo-camera's `zoom` runs from 0 (no zoom) to 1 (the most the device can
 * do), not in "2x" style factors, so a pinch moves along that range.
 */

/** How much of the range one doubling of the finger spread covers. */
const ZOOM_PER_DOUBLING = 0.25;

type Touch = { pageX: number; pageY: number };

export function pinchSpread(touches: readonly Touch[]): number | null {
  const [a, b] = touches;
  if (!a || !b) return null;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

/** The zoom for a pinch that began at `startSpread` with `startZoom` set. */
export function zoomForPinch(startZoom: number, startSpread: number, spread: number): number {
  if (startSpread <= 0 || spread <= 0) return startZoom;
  const next = startZoom + Math.log2(spread / startSpread) * ZOOM_PER_DOUBLING;
  return Math.min(1, Math.max(0, next));
}

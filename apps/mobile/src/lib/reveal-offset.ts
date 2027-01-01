/**
 * How far to scroll so one item is on screen, moving as little as possible.
 *
 * Opening a comment from a notification should show the comment and as much of
 * the task above it (its photos, its title) as fits, so the item is brought to
 * the bottom of the view rather than the top. One taller than the view starts
 * at its first line instead.
 */
export function revealOffset(opts: {
  /** The item's top edge inside the scrolled content. */
  top: number;
  height: number;
  /** The visible height of the scroll view. */
  viewport: number;
  margin: number;
}): number {
  const toBottom = opts.top + opts.height + opts.margin - opts.viewport;
  const toTop = opts.top - opts.margin;
  return Math.max(0, Math.min(toBottom, toTop));
}

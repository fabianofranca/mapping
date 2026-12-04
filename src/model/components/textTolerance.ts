/**
 * The tolerance of an excess that comes from text (stage #3248, decision 13): the same text measured by another
 * measurer (CI's Chromium against the server's HarfBuzz) differs by a fraction of its width, so the excess tolerates a
 * share of the extent it is compared with, and never less than 1 px. Pure, with no browser or Node API.
 */

/** The share of the extent compared that a text excess (and a `hug` size that follows text) may differ by. */
export const TEXT_SIZE_SHARE = 0.05;

/** The least a text excess tolerates (px): the DOM and the canvas differ by fractions of a pixel. */
export const TEXT_MIN_TOLERANCE = 1;

/** The tolerance (px) of a text excess compared with `extent` px: `max(1, TEXT_SIZE_SHARE × extent)`. */
export function textTolerance(extent: number): number {
  return Math.max(
    TEXT_MIN_TOLERANCE,
    TEXT_SIZE_SHARE * (Number.isFinite(extent) ? extent : 0),
  );
}

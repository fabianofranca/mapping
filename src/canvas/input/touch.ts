// Finger constants and pure helpers of the touch input (decision 10 of #4733).
// The mouse and the pen keep their own values (`DRAG_THRESHOLD`, the default hit radii).
import type { Point } from '../viewport';

/** Distance (screen px) a finger moves before a press becomes a drag (the mouse's is 6). */
export const TOUCH_DRAG_THRESHOLD = 10;
/** How long (ms) a still finger stays down before it counts as a long press. */
export const LONG_PRESS_MS = 500;
/** Longest gap (ms) between the two taps of a double tap. */
export const DOUBLE_TAP_MS = 300;
/** Distance (screen px) within which a new tap counts as "at the same point". */
export const TOUCH_TAP_REPEAT_DISTANCE = 24;

/** Smallest radius (screen px) of a marking handle's touch area. */
export const TOUCH_HANDLE_MIN_RADIUS = 16;
/** Radius (screen px) of the image corners, the arrow handles and the link handle. */
export const TOUCH_HANDLE_RADIUS = 22;
/** Distance (screen px) from the stroke at which a finger still catches an arrow. */
export const TOUCH_ARROW_TOLERANCE = 16;

/** The tap at `point`/`at` is the second of a double tap that started at `last`/`lastAt`. */
export function isDoubleTap(
  last: Point | null,
  lastAt: number,
  point: Point,
  at: number,
): boolean {
  return (
    last !== null &&
    at - lastAt <= DOUBLE_TAP_MS &&
    Math.hypot(point.x - last.x, point.y - last.y) <= TOUCH_TAP_REPEAT_DISTANCE
  );
}

import { projectIndex, refPreviewProject, type Project, type Rect } from '../../model';
import type { PreviewOutline } from '../../canvas/PreviewController';
import { previewFrameRect, previewItemRect } from '../../canvas/previewFrame';

// What the Before/After preview of a marking shows (decision 10 of stage #3206, RV6). Pure: the
// component only draws the plan.

/** One thumbnail: the project cut to the item's group and the rectangle outlined in it. */
export interface PreviewSide {
  readonly project: Project;
  readonly outlines: readonly PreviewOutline[];
}

/**
 * One side at a time (D6): the project as it is on each side, cut to the item's group, and one
 * `frame` that holds the item's rectangle on both sides, so switching sides keeps the scale. A side
 * the item does not have (Before of a created marking, After of a removed one) is `null`.
 */
export type MarkingPreviewPlan =
  | {
      readonly kind: 'sides';
      readonly frame: Rect;
      readonly before: PreviewSide | null;
      readonly after: PreviewSide | null;
    }
  | { readonly kind: 'none' };

const NONE: MarkingPreviewPlan = { kind: 'none' };

/** Whether the item is an arrow in either project (an arrow has no preview). */
function isArrow(current: Project, preview: Project | null, id: string): boolean {
  return (
    projectIndex(current).arrows.has(id) ||
    (preview !== null && projectIndex(preview).arrows.has(id))
  );
}

/** The side: the item's group, cut, with the rectangle outlined unless `kind` is `null`. */
function side(
  project: Project | null,
  id: string,
  rect: Rect | null,
  kind: PreviewOutline['kind'] | null,
): PreviewSide | null {
  const cut = project && rect ? refPreviewProject(project, id) : null;
  if (!cut || !rect) return null;
  return { project: cut, outlines: kind ? [{ rect, kind }] : [] };
}

/** The plan for the marking `id`: `current` is the committed project, `preview` the proposal's as it would be. */
export function markingPreviewPlan(
  current: Project,
  preview: Project | null,
  id: string,
): MarkingPreviewPlan {
  if (isArrow(current, preview, id)) return NONE;
  const oldRect = previewItemRect(current, id);
  const newRect = preview ? previewItemRect(preview, id) : null;
  const frame = previewFrameRect([oldRect, newRect].filter((r): r is Rect => r !== null));
  if (!frame) return NONE;
  const before = side(current, id, oldRect, null);
  const after = side(preview, id, newRect, null);
  return before || after ? { kind: 'sides', frame, before, after } : NONE;
}

/** What the Replacement card shows: Before (the removed marking) and After (the created one), one shared frame. */
export interface PairPreviewPlan {
  readonly frame: Rect;
  readonly before: PreviewSide | null;
  readonly after: PreviewSide | null;
  /** The side's marking id, for the thumbnail's `itemId`. */
  readonly removed: string;
  readonly created: string;
}

/**
 * The plan of a replacement pair (decision 12 of stage #3206, RV7): the removed marking in the
 * committed project outlined `out`, the created one in "how it would look" outlined `in`, both
 * thumbnails at the scale of one `frame` that holds the two rectangles.
 */
export function pairPreviewPlan(
  current: Project,
  preview: Project | null,
  removed: string,
  created: string,
): PairPreviewPlan | null {
  const oldRect = previewItemRect(current, removed);
  const newRect = preview ? previewItemRect(preview, created) : null;
  const frame = previewFrameRect([oldRect, newRect].filter((r): r is Rect => r !== null));
  if (!frame) return null;
  const before = side(current, removed, oldRect, 'out');
  const after = side(preview, created, newRect, 'in');
  return before || after ? { frame, before, after, removed, created } : null;
}

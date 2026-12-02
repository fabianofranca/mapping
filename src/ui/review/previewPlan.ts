import {
  materializedIds,
  projectIndex,
  refPreviewProject,
  type Project,
  type Rect,
} from '../../model';
import type { PreviewOutline } from '../../canvas/PreviewController';
import { previewFrameRect, previewItemRect } from '../../canvas/previewFrame';

// What the Before/After preview of a marking shows (decision 10 of stage #3206, RV6). Pure: the
// component only draws the plan.

/** One thumbnail: the project cut to the item's group and the rectangle outlined in it. */
export interface PreviewSide {
  readonly project: Project;
  readonly outlines: readonly PreviewOutline[];
}

export type MarkingPreviewPlan =
  /** A marking with a component drawing on either side: Before and After, one shared frame. */
  | {
      readonly kind: 'thumbs';
      readonly frame: Rect;
      readonly before: PreviewSide | null;
      readonly after: PreviewSide | null;
    }
  /** A marking with no drawing: one crop of its container with both rectangles. */
  | {
      readonly kind: 'crop';
      readonly frame: Rect;
      readonly project: Project;
      readonly outlines: readonly PreviewOutline[];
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

/** The side of a thumbnail: the item's group, cut, with the rectangle outlined. */
function side(
  project: Project | null,
  id: string,
  rect: Rect | null,
  kind: PreviewOutline['kind'],
): PreviewSide | null {
  const cut = project && rect ? refPreviewProject(project, id) : null;
  return cut && rect ? { project: cut, outlines: [{ rect, kind }] } : null;
}

/** Whether the marking is drawn as a component in either project. */
function hasComponentDrawing(
  current: Project,
  preview: Project | null,
  id: string,
): boolean {
  return (
    materializedIds(current).has(id) ||
    (preview !== null && materializedIds(preview).has(id))
  );
}

/**
 * Whether both rectangles live in one root group (one container, or the canvas): only then one
 * crop can show both. A marking that changes group needs a thumbnail per side.
 */
function sameGroup(current: Project, preview: Project | null, id: string): boolean {
  if (!preview) return true;
  const was = projectIndex(current).rootOf.get(id);
  const is = projectIndex(preview).rootOf.get(id);
  return was === undefined || is === undefined || was === is;
}

/** One crop of the container, from the project that still has the marking, with both rectangles. */
function cropPlan(
  current: Project,
  preview: Project | null,
  id: string,
  rects: { readonly old: Rect | null; readonly new: Rect | null; readonly frame: Rect },
): MarkingPreviewPlan {
  const project =
    (preview && rects.new ? refPreviewProject(preview, id) : null) ??
    (rects.old ? refPreviewProject(current, id) : null);
  if (!project) return NONE;
  const outlines: PreviewOutline[] = [];
  if (rects.old) outlines.push({ rect: rects.old, kind: 'out' });
  if (rects.new) outlines.push({ rect: rects.new, kind: 'in' });
  return { kind: 'crop', frame: rects.frame, project, outlines };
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
  if (!hasComponentDrawing(current, preview, id) && sameGroup(current, preview, id)) {
    return cropPlan(current, preview, id, { old: oldRect, new: newRect, frame });
  }
  const before = side(current, id, oldRect, 'out');
  const after = side(preview, id, newRect, 'in');
  return before || after ? { kind: 'thumbs', frame, before, after } : NONE;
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

import { t } from '../../i18n';
import {
  isRecord,
  projectIndex,
  type Change,
  type JsonValue,
  type Rect,
} from '../../model';
import { previewFrameRect } from '../../canvas/previewFrame';
import type { ReviewNames } from './changeText';

// The position sketch (decision 10 of stage #3206, RV6): a small inline SVG of the container's box
// at the sketch width, the old rectangle dashed and the new one solid. A marking on the canvas has
// no box: the sketch frames the union of both rectangles. The strokes come from CSS classes with
// tokens (`.rect-sketch-*` in `review.css`), never from an attribute.

export interface RectSketchProps {
  /** The container's size in its own pixels; `null` for a canvas marking. */
  readonly box: { readonly width: number; readonly height: number } | null;
  /** The old rectangle; `null` on a creation. */
  readonly before: Rect | null;
  /** The new rectangle; `null` on a removal. */
  readonly after: Rect | null;
}

export function RectSketch({ box, before, after }: RectSketchProps) {
  const frame = box
    ? { x: 0, y: 0, width: box.width, height: box.height }
    : previewFrameRect([before, after].filter((r): r is Rect => r !== null));
  if (!frame) return null;
  return (
    <svg
      class="rect-sketch"
      viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
      role="img"
      aria-label={t('review.sketch.label')}
    >
      {box && <rect class="rect-sketch-box" {...frame} />}
      {before && <rect class="rect-sketch-old" {...before} />}
      {after && <rect class="rect-sketch-new" {...after} />}
    </svg>
  );
}

function asRect(value: JsonValue | undefined): Rect | null {
  if (!isRecord(value)) return null;
  const { x, y, width, height } = value;
  return typeof x === 'number' &&
    typeof y === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number'
    ? { x, y, width, height }
    : null;
}

/** The container id of a `space` value (`null` for the canvas), `undefined` if it is not one. */
function spaceContainer(value: JsonValue | undefined): string | null | undefined {
  if (!isRecord(value)) return undefined;
  return typeof value.containerId === 'string' ? value.containerId : null;
}

interface Located {
  readonly containerId: string | null | undefined;
  readonly before: Rect | null;
  readonly after: Rect | null;
}

/** The space of a `rect` change: the marking's container, or `null` when it changes container. */
function rectSpace(names: ReviewNames, c: Change): Located | null {
  const was = projectIndex(names.current).markings.get(c.entityId);
  const is = names.preview
    ? projectIndex(names.preview).markings.get(c.entityId)
    : undefined;
  // A rectangle in two containers cannot share one box.
  if (was && is && was.containerId !== is.containerId) return null;
  const marking = was ?? is;
  return {
    containerId: marking ? marking.containerId : undefined,
    before: asRect(c.from),
    after: asRect(c.to),
  };
}

/** The space of a `space` change, when both sides are in the same one. */
function spaceSpace(c: Change): Located | null {
  const containerId = spaceContainer(c.from);
  if (containerId === undefined || containerId !== spaceContainer(c.to)) return null;
  return {
    containerId,
    before: asRect(isRecord(c.from) ? c.from.rect : undefined),
    after: asRect(isRecord(c.to) ? c.to.rect : undefined),
  };
}

/** Where a position or size change happens: its space and the two rectangles. */
function locate(names: ReviewNames, c: Change): Located | null {
  if (c.field === 'rect') return rectSpace(names, c);
  return c.field === 'space' ? spaceSpace(c) : null;
}

/** The size of a container in either project, or `undefined`. */
function containerBox(
  names: ReviewNames,
  id: string,
): RectSketchProps['box'] | undefined {
  const container =
    projectIndex(names.current).containers.get(id) ??
    (names.preview ? projectIndex(names.preview).containers.get(id) : undefined);
  return container && { width: container.width, height: container.height };
}

/** The sketch of a position or size change, or `null` when the change is not one (or has no rectangle). */
export function changeSketch(names: ReviewNames, c: Change): RectSketchProps | null {
  if (c.entity !== 'marking' || c.kind !== 'update') return null;
  const at = locate(names, c);
  if (!at || at.containerId === undefined || (!at.before && !at.after)) return null;
  const { before, after } = at;
  if (at.containerId === null) return { box: null, before, after };
  const box = containerBox(names, at.containerId);
  return box ? { box, before, after } : null;
}

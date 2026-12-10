import type { ComponentCatalog } from './componentCatalog';
import { clamp } from './geometry';
import type { PeopleLookup } from './mentions';
import { sizeFieldsOf } from './sizeFields';
import type { Project, Rect } from './types';

// `rect` of a materialized marking in the MCP batch gives only the position (stage #3136, decision 23): its size is
// always the one its materialization gives, and resizing is editing the field the axis reads. These are the
// notes (`ignored-argument`) that say so, and the rectangle that keeps the position and takes the size from the
// marking. The model's operations do not lay out; the batch does, right after the operation.

const sizeText = (r: { width: number; height: number }): string =>
  `${r.width}×${r.height}`;

/**
 * The same position as `rect`, with the size of `size`: what a materialized marking keeps of a `rect`. With the
 * `image` it lives in, the box starts inside it and takes at most the room from there to the far edge (the layout
 * then gives the final size: a `fill` or `hug` axis is limited by the same room, decisions 13 and 14 of #3136).
 */
export function positionOnly(
  rect: Rect,
  size: { readonly width: number; readonly height: number },
  image?: { readonly width: number; readonly height: number },
  floor?: { readonly width: number; readonly height: number } | null,
): Rect {
  if (image === undefined) {
    return { x: rect.x, y: rect.y, width: size.width, height: size.height };
  }
  // The room never takes the box below the component's minimum (that would be `rect-too-small`): the box then
  // slides back to stay inside the image.
  const minWidth = Math.min(Math.max(1, floor?.width ?? 1), image.width);
  const minHeight = Math.min(Math.max(1, floor?.height ?? 1), image.height);
  const x0 = clamp(rect.x, 0, Math.max(0, image.width - 1));
  const y0 = clamp(rect.y, 0, Math.max(0, image.height - 1));
  const width = Math.max(minWidth, Math.min(size.width, image.width - x0));
  const height = Math.max(minHeight, Math.min(size.height, image.height - y0));
  return {
    x: clamp(x0, 0, Math.max(0, image.width - width)),
    y: clamp(y0, 0, Math.max(0, image.height - height)),
    width,
    height,
  };
}

/** Which resizable axes (their `$field` keys) a note can name, as "edit `w` (width) and `h` (height) …". */
function resizeHint(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  people?: PeopleLookup,
): string {
  const fields = sizeFieldsOf(p, catalog, markingId, people);
  const parts = [
    ...(fields.width === undefined ? [] : [`\`${fields.width}\` (width)`]),
    ...(fields.height === undefined ? [] : [`\`${fields.height}\` (height)`]),
  ];
  return parts.length === 0
    ? '; none of its axes is resizable'
    : `; to resize it, edit the field ${parts.join(' and ')} with \`update_annotation\``;
}

/**
 * The note for a `rect` whose width and height a materialized marking ignored: nothing (`null`) when the size asked
 * is the size it has, so a move that keeps the size stays quiet. `p` holds the marking, with its values.
 */
export function ignoredSizeNote(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  asked: Rect,
  kept: { readonly width: number; readonly height: number },
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): string | null {
  if (asked.width === kept.width && asked.height === kept.height) return null;
  return (
    `the \`rect\` gave only the position: its width and height (${sizeText(asked)}) were ignored, ` +
    `the size of a materialized marking is its materialization's (${sizeText(kept)})` +
    resizeHint(p, catalog, markingId, people)
  );
}

/**
 * The note for a `rect` a child of a slot ignored whole: the slot decides its position and its size (the layout of a
 * `row`, `column`, `grid` or aligned `none` slot; a plain `none` slot places a new child by its free room).
 */
export function ignoredSlotRectNote(asked: Rect): string {
  return `the \`rect\` (${sizeText(asked)} at (${asked.x}, ${asked.y})) was ignored: a child in a slot takes its position and its size from the slot's layout (the marking is born at its materialized size)`;
}

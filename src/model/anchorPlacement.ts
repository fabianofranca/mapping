import { bottom, clamp, right } from './geometry';
import type { AnchorDefaultsUnits, ResolvedMarkingAnchor } from './components/anchor';
import { modelMessage, type ModelMessage } from './modelMessage';
import type {
  AnchorAlign,
  AnchorSide,
  MarkingAnchor,
  ReadingDirection,
  Rect,
} from './types';

// The two anchor types live in `components/anchor.ts` (so the viewer's declarations do not reach
// the spec schema through this file); they are re-exported here, where they were.
export type { AnchorDefaultsUnits, ResolvedMarkingAnchor } from './components/anchor';

// Geometry of the anchor snap (R3, decision 12). Pure: it receives the rectangles and returns the
// rectangle; whoever writes (`snapToAnchor`, the instance creation) lives in the other modules.

/** The component defaults of a marking: an object or a function from whoever can read them. */
export type AnchorDefaultsSource<M> =
  AnchorDefaultsUnits | ((marking: M) => AnchorDefaultsUnits | undefined);

/** What the anchor does not state comes from the defaults (offset in units × `density`), then from `top`/`center`/0. */
export function resolveMarkingAnchor(
  anchor: Pick<MarkingAnchor, 'side' | 'align' | 'offset'>,
  defaults: AnchorDefaultsUnits | undefined,
  density: number,
): ResolvedMarkingAnchor {
  return {
    side: anchor.side ?? defaults?.side ?? 'top',
    align: anchor.align ?? defaults?.align ?? 'center',
    offset: anchor.offset ?? defaultOffset(defaults, density),
    ...(defaults?.flip === true ? { flip: true } : {}),
  };
}

/** The component's default offset in pixels (units × `density`), or 0 on both axes. */
function defaultOffset(
  defaults: AnchorDefaultsUnits | undefined,
  density: number,
): ResolvedMarkingAnchor['offset'] {
  const fallback = defaults?.offset;
  return fallback === undefined
    ? { main: 0, cross: 0 }
    : { main: fallback.main * density, cross: fallback.cross * density };
}

/** The two corner alignments (the marking's center sits on the anchor's corner). */
type CornerAlign = Extract<AnchorAlign, 'corner-start' | 'corner-end'>;

function isCorner(align: AnchorAlign): align is CornerAlign {
  return align === 'corner-start' || align === 'corner-end';
}

/** The position along the side (the anchor's `start`/`center`/`end`) with the marking of `size` on that axis. */
function along(
  align: Exclude<AnchorAlign, CornerAlign>,
  from: number,
  extent: number,
  size: number,
  reversed: boolean,
): number {
  const logical = reversed
    ? { start: 'end', center: 'center', end: 'start' }[align]
    : align;
  if (logical === 'start') return from;
  return logical === 'center' ? from + (extent - size) / 2 : from + extent - size;
}

/**
 * The corner of `target` that a `corner-*` alignment names, as the marking's CENTER, with the offset
 * applied (decision 12 of #2093). On `top`/`bottom`, `corner-start`/`corner-end` is the reading start
 * or end edge (the right one is the start in `rtl`) at the top (or bottom) edge; on `start`/`end` the
 * x is that side's edge and `corner-start`/`corner-end` is the top/bottom edge. `offset.main` moves
 * outward and `offset.cross` along the side, as in the other alignments.
 */
function cornerCenter(
  target: Rect,
  side: AnchorSide,
  align: CornerAlign,
  offset: ResolvedMarkingAnchor['offset'],
  rtl: boolean,
): { readonly x: number; readonly y: number } {
  if (side === 'top' || side === 'bottom') {
    const atStart = (align === 'corner-start') !== rtl;
    return {
      x: (atStart ? target.x : right(target)) + (rtl ? -offset.cross : offset.cross),
      y: side === 'top' ? target.y - offset.main : bottom(target) + offset.main,
    };
  }
  const left = (side === 'start') !== rtl;
  return {
    x: left ? target.x - offset.main : right(target) + offset.main,
    y: (align === 'corner-start' ? target.y : bottom(target)) + offset.cross,
  };
}

/**
 * The rectangle of the marking of size `width`×`height` snapped to `target` (same space), with no
 * bounds. The marking sits OUTSIDE the anchor, on side `side` (`start`/`end` follow `direction`: in
 * `rtl`, `start` is the right side); `align` positions along that side (on `top`/`bottom` the
 * `start` is the reading one; on the sides, `start` is the top); `offset.main` is the distance from
 * the edge (negative overlaps) and `offset.cross` moves along the side: in the reading direction on
 * `top`/`bottom` and downward on the sides. With `corner-start`/`corner-end` the marking's CENTER sits
 * on the anchor's corner (`cornerCenter`) and `offset.main` moves it outward from there. Integer (rounded).
 */
export function anchoredRect(
  target: Rect,
  size: { readonly width: number; readonly height: number },
  anchor: ResolvedMarkingAnchor,
  direction: ReadingDirection,
  bounds?: Rect,
): Rect {
  const side = usedAnchorSide(target, size, anchor, direction, bounds);
  return placedRect(target, size, { ...anchor, side }, direction);
}

const OPPOSITE: Readonly<Record<AnchorSide, AnchorSide>> = {
  top: 'bottom',
  bottom: 'top',
  start: 'end',
  end: 'start',
};

/** Whether `rect`, placed on `side`, passes the container's edge that side pushes toward (top, bottom, or the physical left/right). */
function passesEdge(
  rect: Rect,
  side: AnchorSide,
  bounds: Rect,
  direction: ReadingDirection,
): boolean {
  if (side === 'top') return rect.y < bounds.y;
  if (side === 'bottom') return bottom(rect) > bottom(bounds);
  return (side === 'start') !== (direction === 'rtl')
    ? rect.x < bounds.x
    : right(rect) > right(bounds);
}

/**
 * The side the snap uses (`anchor.flip`, A3 of #5493): the declared one, unless the component flips, the
 * rectangle on the declared side passes the `bounds` edge (the container's image) that side pushes toward and the
 * opposite side does not pass its own. Without `flip` or `bounds` (a canvas marking) it is the declared side. The stored
 * `anchor.side` is never changed; `$anchor.side` reads this one.
 */
export function usedAnchorSide(
  target: Rect,
  size: { readonly width: number; readonly height: number },
  anchor: ResolvedMarkingAnchor,
  direction: ReadingDirection,
  bounds?: Rect,
): AnchorSide {
  if (anchor.flip !== true || bounds === undefined) return anchor.side;
  const declared = placedRect(target, size, anchor, direction);
  if (!passesEdge(declared, anchor.side, bounds, direction)) return anchor.side;
  const opposite = OPPOSITE[anchor.side];
  const flipped = placedRect(target, size, { ...anchor, side: opposite }, direction);
  return passesEdge(flipped, opposite, bounds, direction) ? anchor.side : opposite;
}

/**
 * The side of the anchor a marking sits on, read from its rectangle: the declared side, or its opposite
 * when the marking's center lies past the anchor's center on the other side (what `usedAnchorSide` chose when the
 * snap placed it). A tie, an anchor without `flip` or a rectangle the clamp pushed over its anchor keeps the declared side. It is what `$anchor.side` reads.
 */
export function placedAnchorSide(
  rect: Rect,
  anchorRect: Rect,
  anchor: Pick<ResolvedMarkingAnchor, 'side' | 'flip'>,
  direction: ReadingDirection = 'ltr',
): AnchorSide {
  const declared = anchor.side;
  if (anchor.flip !== true) return declared;
  const vertical = declared === 'top' || declared === 'bottom';
  const delta = vertical
    ? rect.y + rect.height / 2 - (anchorRect.y + anchorRect.height / 2)
    : rect.x + rect.width / 2 - (anchorRect.x + anchorRect.width / 2);
  // Positive delta: below (vertical) or to the right (horizontal).
  const towardsEnd = vertical
    ? declared === 'bottom'
    : (declared === 'start') === (direction === 'rtl');
  const onDeclared = towardsEnd ? delta >= 0 : delta <= 0;
  if (onDeclared || covers(rect, anchorRect, vertical)) return declared;
  return OPPOSITE[declared];
}

/**
 * Whether `rect` reaches past both edges of the anchor on the side's axis: a flip never does that, so the clamp
 * pushed it over the anchor, on the declared side (neither side had room).
 */
function covers(rect: Rect, anchorRect: Rect, vertical: boolean): boolean {
  return vertical
    ? rect.y < anchorRect.y && bottom(rect) >= bottom(anchorRect)
    : rect.x < anchorRect.x && right(rect) >= right(anchorRect);
}

function placedRect(
  target: Rect,
  size: { readonly width: number; readonly height: number },
  anchor: ResolvedMarkingAnchor,
  direction: ReadingDirection,
): Rect {
  const { side, align, offset } = anchor;
  const rtl = direction === 'rtl';
  const { width, height } = size;
  if (isCorner(align)) {
    const center = cornerCenter(target, side, align, offset, rtl);
    return {
      x: Math.round(center.x - width / 2),
      y: Math.round(center.y - height / 2),
      width,
      height,
    };
  }
  let x: number;
  let y: number;
  if (side === 'top' || side === 'bottom') {
    y = side === 'top' ? target.y - height - offset.main : bottom(target) + offset.main;
    x =
      along(align, target.x, target.width, width, rtl) +
      (rtl ? -offset.cross : offset.cross);
  } else {
    const left = (side === 'start') !== rtl;
    x = left ? target.x - width - offset.main : right(target) + offset.main;
    y = along(align, target.y, target.height, height, false) + offset.cross;
  }
  return { x: Math.round(x), y: Math.round(y), width, height };
}

/** The rectangle clamped inside `bounds` (the size does not change); `clamped` says whether it was needed. */

export function clampedInto(rect: Rect, bounds: Rect): { rect: Rect; clamped: boolean } {
  const x = clamp(rect.x, bounds.x, Math.max(bounds.x, right(bounds) - rect.width));
  const y = clamp(rect.y, bounds.y, Math.max(bounds.y, bottom(bounds) - rect.height));
  return { rect: { ...rect, x, y }, clamped: x !== rect.x || y !== rect.y };
}

/**
 * The `arrange.outside` warning: `label` does not fit in `where` (the container or parent that
 * clamped it). The one place that builds it; the code, the params and the text are fixed.
 */
export function outsideWarning(label: string, where: string): ModelMessage {
  return modelMessage(
    'arrange.outside',
    { label, where },
    `${label}: does not fit in ${where}`,
  );
}

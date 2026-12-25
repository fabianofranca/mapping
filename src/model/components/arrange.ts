/**
 * Component engine (Library stage): arrangement of the children of a component with a slot. A component
 * with a slot is an instance whose component has a `slot` node; the child instances (`parentId`) stay in the order
 * they appear in `screen.instances`. When the slot declares `layout` `row`/`column`, the
 * editor computes the children's rectangles and **writes** them (the file only stores absolute
 * rectangles; the layout is an editing tool). A slot without layout (or `none`) leaves the children
 * where they are. Pure functions, no DOM.
 */
import type {
  ComponentFile,
  Direction,
  Expr,
  FieldValues,
  LayoutAlign,
  LayoutJustify,
  LayoutSpec,
  LayoutWrap,
  SlotTemplate,
} from './componentFormat';
import { COMPONENT_FORMAT_VERSION_FIDELITY } from './componentFormat';
import { mirrorX } from './direction';
import { evaluate, evaluateBoolean } from './expressions';
import {
  LAYOUT_ALIGNS,
  LAYOUT_JUSTIFIES,
  LAYOUT_TYPES,
  LAYOUT_WRAPS,
  NONE_ALIGNS,
  NONE_JUSTIFIES,
  allowedValue,
  isIntrinsicSize,
  justifySpacing,
  mirrorMain,
} from './layoutValues';
import {
  type Box,
  type Padding,
  type TextMeasurer,
  instantiate,
  normalizePadding,
} from './instantiate';
import type { Library, TypeDef } from './library';
import { type Instance, type Screen, childrenOf, renderOrder, updateBox } from './screen';
import {
  type CornerRadius,
  type FrameNode,
  type SceneNode,
  type UnknownNode,
  absoluteBoxes,
  hasChildren,
  walk,
} from './scene';
import { componentSlots, slotHugAxes } from './slots';
import { resolveSizing } from './sizingResolve';
import { applyTokens, resolveTokens } from './tokens';
import {
  alignInCell,
  placeCells,
  trackCount,
  parseTrackList,
  type Track,
} from './gridLayout';
import {
  TRACK_KEYS,
  isTrackAbsent,
  lineExtents,
  slotTrackGeometry,
  validTrack,
} from './gridPlan';
import {
  breakLines,
  stackLines,
  stackLinesAligned,
  type StackedLines,
} from './wrapLines';
import { fillContent, flowExtent, shareByWeight } from './flexShare';

/**
 * The tracks of the grid (`layout.type: "grid"`): `count` (`columns`/`rows`) or `min`
 * (`minColumnWidth`/`minRowHeight`); `vertical` fills rows (the tracks are columns),
 * `horizontal` fills columns (the tracks are rows).
 */
export interface ResolvedGrid {
  readonly count?: number | undefined;
  /** The track list of `columns`/`rows` (v4); `count` is its length. */
  readonly tracks?: readonly Track[] | undefined;
  readonly min?: number | undefined;
  /** `columnWidth`/`rowHeight` (v5): tracks of exactly this size, as many as fit. */
  readonly fixed?: number | undefined;
  /** `justifyTracks` (v5): the leftover of the tracks' axis between and around the tracks. */
  readonly justifyTracks?: LayoutJustify | undefined;
  /** `reverseLines` (v5): the flow lines in the opposite order. */
  readonly reverseLines?: boolean | undefined;
  readonly orientation: 'vertical' | 'horizontal';
}

export interface ResolvedSlotLayout {
  readonly type: 'none' | 'row' | 'column' | 'grid';
  /** `grid` only: the tracks. */
  readonly grid?: ResolvedGrid | undefined;
  readonly gap: number;
  readonly padding: Padding;
  readonly align: LayoutAlign;
  readonly justify: LayoutJustify;
  /** Children in reverse order and `start` at the end (`layout.reverse`). */
  readonly reverse: boolean;
  /** Row wrap (`layout.wrap`): the lines, the space between them and the limits (v4). */
  readonly wrap: LayoutWrap;
  readonly lineGap: number;
  readonly maxPerLine?: number | undefined;
  readonly maxLines?: number | undefined;
  /** `layout.alignLines` (v5; only with `wrap`): the cross leftover between and around the lines. */
  readonly alignLines?: LayoutJustify | undefined;
  /**
   * `layout.itemSize` (`row`/`column`, without `wrap`; decision 26 of #5128): the size each child gets on the main axis,
   * a number of px or `"fill"` (the slot's content extent); absent when the key is absent or invalid.
   */
  readonly itemSize?: 'fill' | number | undefined;
  /** `layout.scroll` (decision 21 of #5441): the slot scrolls along its main axis (`row`, `column`, `grid`). */
  readonly scroll?: boolean | undefined;
  /**
   * The step the placed boxes are rounded to, in the slot's units (default 1). A marking drawn at a density above 1
   * works in component units: a layout that rounds to whole units would be off by up to `density` pixels, so the
   * caller asks for `1 / density`, a whole image pixel (stage #3350).
   */
  readonly grain?: number | undefined;
}

/**
 * `scroll: true` when the slot's `layout.scroll`, read with the instance's values, is true (absent otherwise, so a
 * layout without the key resolves as before).
 */
const scrollOf = (layout: LayoutSpec, values: FieldValues): { scroll?: true } =>
  layout.scroll !== undefined && evaluateBoolean(layout.scroll, values, false)
    ? { scroll: true }
    : {};

/**
 * The axis a scrolling slot scrolls along (decision 21 of #5441; `x` of a `row`, `y` of a `column` and of a vertical
 * grid, `x` of a horizontal one); `undefined` without `scroll` or in a `none` layout.
 */
export function slotScrollAxis(layout: ResolvedSlotLayout): 'x' | 'y' | undefined {
  if (layout.scroll !== true) return undefined;
  if (layout.type === 'grid')
    return layout.grid?.orientation === 'horizontal' ? 'x' : 'y';
  if (layout.type === 'row') return 'x';
  return layout.type === 'column' ? 'y' : undefined;
}

const NO_LAYOUT: ResolvedSlotLayout = {
  type: 'none',
  gap: 0,
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  align: 'start',
  justify: 'start',
  reverse: false,
  wrap: 'none',
  lineGap: 0,
};

/** First `slot` node of the template (`componentSlots`: depth-first through the frames' `children`), or none. */
export function findSlot(component: ComponentFile): SlotTemplate | undefined {
  return componentSlots(component)[0];
}

/**
 * The component with the `$token`s replaced by its drawing's table (`resolvedTokens`, or only the
 * embedded ones), as `instantiate` does: the slot's `gap` and `padding` only apply after that.
 */
export function tokenizedComponent(component: ComponentFile): ComponentFile {
  return applyTokens(component, component.resolvedTokens ?? resolveTokens(undefined, {}));
}

/** A type is a component with a slot when its component has a slot. */
export function hasSlot(type: TypeDef | undefined): boolean {
  return type?.component !== undefined && findSlot(type.component) !== undefined;
}

function toNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : fallback;
}

/** Evaluates a closed-set expression (without a warning: falls back to the default if something outside comes in). */
function choice<T extends string>(
  expr: Expr<T> | undefined,
  allowed: readonly T[],
  fallback: T,
  values: FieldValues,
): T {
  if (expr === undefined) return fallback;
  return (
    allowedValue(evaluate<unknown>(expr as Expr<unknown>, values, fallback), allowed) ??
    fallback
  );
}

/** `maxPerLine`/`maxLines`: integer ≥ 1, or no limit. */
function limitCount(
  expr: Expr<number> | undefined,
  values: FieldValues,
): number | undefined {
  if (expr === undefined) return undefined;
  const n = toNumber(evaluate<unknown>(expr as Expr<unknown>, values, undefined), NaN);
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

/** The row wrap of the slot's layout (without `wrap`, or `none`, the other three keys do not apply). */
function resolveWrap(
  layout: LayoutSpec,
  values: FieldValues,
): Pick<
  ResolvedSlotLayout,
  'wrap' | 'lineGap' | 'maxPerLine' | 'maxLines' | 'alignLines'
> {
  const wrap = choice(layout.wrap, LAYOUT_WRAPS, 'none', values);
  if (wrap === 'none') return { wrap, lineGap: 0 };
  return {
    wrap,
    lineGap: Math.max(
      0,
      toNumber(evaluate<unknown>(layout.lineGap as Expr<unknown>, values, 0), 0),
    ),
    maxPerLine: limitCount(layout.maxPerLine, values),
    maxLines: limitCount(layout.maxLines, values),
    ...alignLinesOf(layout, values),
  };
}

/** `alignLines`: one of the six `justify` values (`start` is the same as no key). */
function alignLinesOf(
  layout: LayoutSpec,
  values: FieldValues,
): { alignLines?: LayoutJustify } {
  if (layout.alignLines === undefined) return {};
  const align = choice(layout.alignLines, LAYOUT_JUSTIFIES, 'start', values);
  return align === 'start' ? {} : { alignLines: align };
}

/** The slot's `itemSize`: `"fill"` or a number of px ≥ 0; anything else (no key, a wrong value) is no `itemSize`. */
function resolveItemSize(
  layout: LayoutSpec,
  values: FieldValues,
): 'fill' | number | undefined {
  if (layout.itemSize === undefined) return undefined;
  const value = evaluate<unknown>(layout.itemSize as Expr<unknown>, values, undefined);
  if (value === 'fill') return value;
  const n = toNumber(value, NaN);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** The tracks of the grid; an invalid key (or none) falls into one track of its orientation. */
function resolveGrid(layout: LayoutSpec, values: FieldValues): ResolvedGrid {
  // The first key that has a value decides (`columns` and `minColumnWidth` by expression choose
  // `Fixed` or `Adaptive` by a field); with no value in any, the first one present applies.
  const present = TRACK_KEYS.filter((entry) => layout[entry.key] !== undefined).map(
    (entry) => ({
      entry,
      value: evaluate<unknown>(layout[entry.key] as Expr<unknown>, values, undefined),
    }),
  );
  const chosen = present.find((p) => !isTrackAbsent(p.value)) ?? present[0];
  const orientation = chosen?.entry.vertical === false ? 'horizontal' : 'vertical';
  const extras = gridExtras(layout, values);
  if (chosen === undefined) return { count: 1, orientation, ...extras };
  const tracks =
    chosen.entry.field === 'count' ? parseTrackList(chosen.value) : undefined;
  if (tracks !== undefined)
    return { count: tracks.length, tracks, orientation, ...extras };
  const value = validTrack(chosen.entry.field, chosen.value);
  if (value === undefined) return { count: 1, orientation, ...extras };
  if (chosen.entry.field === 'min') return { min: value, orientation, ...extras };
  if (chosen.entry.field === 'fixed') return { fixed: value, orientation, ...extras };
  return { count: value, orientation, ...extras };
}

/** `justifyTracks` and `reverseLines` of a grid (v5). */
function gridExtras(
  layout: LayoutSpec,
  values: FieldValues,
): Pick<ResolvedGrid, 'justifyTracks' | 'reverseLines'> {
  const justify =
    layout.justifyTracks === undefined
      ? 'start'
      : choice(layout.justifyTracks, LAYOUT_JUSTIFIES, 'start', values);
  const reverse =
    layout.reverseLines !== undefined &&
    evaluateBoolean(layout.reverseLines, values, false);
  return {
    ...(justify === 'start' ? {} : { justifyTracks: justify }),
    ...(reverse ? { reverseLines: true } : {}),
  };
}

/**
 * The `none` slot with `align` (vertical) and `justify` (horizontal): `start` (default), `center`, `end`
 * and `stretch`, Compose's `Box(contentAlignment)`. Without them it is the usual `none` (each child
 * stays in its own rectangle).
 */
function resolveNoneLayout(layout: LayoutSpec, values: FieldValues): ResolvedSlotLayout {
  const align = choice(layout.align, NONE_ALIGNS, 'start', values);
  const justify = choice(layout.justify, NONE_JUSTIFIES, 'start', values);
  return align === 'start' && justify === 'start'
    ? NO_LAYOUT
    : { ...NO_LAYOUT, align, justify };
}

/** The `none` slot without alignment: Arrange leaves the children where they are. */
export function isPlainNone(layout: ResolvedSlotLayout): boolean {
  return layout.type === 'none' && layout.align === 'start' && layout.justify === 'start';
}

/** One item of a `padding` list: a number or (v4) an expression; numeric text becomes a number, anything else 0, floor at 0. */
function paddingItem(item: unknown, values: FieldValues): number {
  const value =
    typeof item === 'object' && item !== null
      ? evaluate<unknown>(item as Expr<unknown>, values, 0)
      : item;
  return Math.max(0, toNumber(value, 0));
}

/** The slot's `gap`: it keeps its sign when `signed` (a negative one overlaps the children); otherwise it counts as 0 at the least. */
function flowGap(layout: LayoutSpec, values: FieldValues, signed: boolean): number {
  const gap = toNumber(evaluate<unknown>(layout.gap as Expr<unknown>, values, 0), 0);
  return signed ? gap : Math.max(0, gap);
}

/**
 * Evaluates the slot's layout with the instance's values (`gap`/`padding` can be expressions). Without a layout →
 * type 'none'. A `row`/`column` `gap` keeps its sign (a negative one overlaps the children) from formatVersion 4;
 * before it, and in a grid, it counts as 0.
 */
export function resolveSlotLayout(
  slot: SlotTemplate,
  values: FieldValues,
  formatVersion: number = COMPONENT_FORMAT_VERSION_FIDELITY,
): ResolvedSlotLayout {
  const layout = slot.layout;
  if (!layout) return NO_LAYOUT;
  const type = choice(layout.type, LAYOUT_TYPES, 'none', values);
  if (type === 'none') return resolveNoneLayout(layout, values);
  const gap = flowGap(layout, values, type !== 'grid' && formatVersion >= 4);
  const rawPadding = layout.padding
    ? evaluate<unknown>(layout.padding as Expr<unknown>, values, 0)
    : 0;
  const padding = Array.isArray(rawPadding)
    ? normalizePadding(rawPadding.map((item) => paddingItem(item, values)))
    : normalizePadding(toNumber(rawPadding, 0));
  const reverse =
    layout.reverse !== undefined && evaluateBoolean(layout.reverse, values, false);
  if (type === 'grid') {
    return {
      type,
      grid: resolveGrid(layout, values),
      gap,
      padding,
      align: choice(layout.align, NONE_ALIGNS, 'start', values),
      justify: choice(layout.justify, NONE_JUSTIFIES, 'start', values),
      reverse,
      wrap: 'none',
      lineGap: Math.max(
        0,
        toNumber(evaluate<unknown>(layout.lineGap as Expr<unknown>, values, 0), 0),
      ),
      ...scrollOf(layout, values),
    };
  }
  // `baseline` only applies in a `row`: in a `column` it falls back to `start`, as in the engine.
  const aligns =
    type === 'row' ? LAYOUT_ALIGNS : LAYOUT_ALIGNS.filter((a) => a !== 'baseline');
  return {
    type,
    gap,
    padding,
    align: choice(layout.align, aligns, 'start', values),
    justify: choice(layout.justify, LAYOUT_JUSTIFIES, 'start', values),
    reverse,
    ...resolveWrapAndItemSize(layout, values),
  };
}

/** The `wrap` fields of a `row`/`column`, plus its `itemSize` and `scroll` (a wrapped line has no page size and no scroll axis). */
function resolveWrapAndItemSize(
  layout: NonNullable<SlotTemplate['layout']>,
  values: FieldValues,
) {
  const wrapped = resolveWrap(layout, values);
  return wrapped.wrap === 'none'
    ? {
        ...wrapped,
        itemSize: resolveItemSize(layout, values),
        ...scrollOf(layout, values),
      }
    : wrapped;
}

/** Absolute box (on screen) of an instance's slot, instantiating the component in the instance's box (in the screen's `direction`, `ltr` by default); none if the slot is invisible. */
export function slotBox(
  component: ComponentFile,
  instance: Instance,
  measure: TextMeasurer,
  direction: Direction = 'ltr',
): Box | undefined {
  const { root } = instantiate(component, instance.values, instance.box, {
    measure,
    idPrefix: instance.id,
    ...(direction === 'rtl' ? { direction } : {}),
  });
  for (const node of walk(root)) {
    if (node.type !== 'unknown' || node.sourceType !== 'slot') continue;
    // The root has `translate(box.x, box.y)`: the absolute boxes are already in screen space.
    return absoluteBoxes(root).get(node.id);
  }
  return undefined;
}

/** Is it the scene node of the slot `id` (`slotKey`; `undefined` = any slot)? */
function isSlotNode(node: SceneNode, id: string | undefined): node is UnknownNode {
  return (
    node.type === 'unknown' &&
    node.sourceType === 'slot' &&
    (id === undefined || (node.slotId ?? '') === id)
  );
}

/**
 * Absolute box of the slot in an already instantiated scene (the root carries the box's `translate`);
 * `id` is the slot's key (`slotKey`; the first slot when absent); none if the slot is invisible.
 */
export function slotBoxOfScene(root: FrameNode, id?: string): Box | undefined {
  for (const node of walk(root)) {
    if (!isSlotNode(node, id)) continue;
    return absoluteBoxes(root).get(node.id);
  }
  return undefined;
}

/** A slot of an instantiated scene: its absolute box, the name (its label) and whether it has `clip`. */
export interface SceneSlot {
  readonly box: Box;
  readonly name: string;
  readonly clip: boolean;
}

/** The slots of a scene, by `slotKey`, in template order; an invisible slot is not in the scene, so not here. */
export function slotsOfScene(root: FrameNode): ReadonlyMap<string, SceneSlot> {
  const out = new Map<string, SceneSlot>();
  const boxes = absoluteBoxes(root);
  for (const node of walk(root)) {
    if (!isSlotNode(node, undefined)) continue;
    const box = boxes.get(node.id);
    if (box === undefined) continue;
    const key = node.slotId ?? '';
    // Slots without an id share the empty key: the first one wins, like `componentSlots` before formatVersion 4.
    if (out.has(key)) continue;
    out.set(key, {
      box,
      name: node.name,
      clip: node.clipChildren === true,
    });
  }
  return out;
}

/** The boxes of all the slots of a scene, by `slotKey`. */
export function slotBoxesOfScene(root: FrameNode): ReadonlyMap<string, Box> {
  return new Map([...slotsOfScene(root)].map(([key, slot]) => [key, slot.box]));
}

/** The slot's box (the first one, or the one with that key) when it has `clip`; otherwise none. */
export function clippedSlotBox(root: FrameNode, id?: string): Box | undefined {
  for (const node of walk(root)) {
    if (!isSlotNode(node, id)) continue;
    return node.clipChildren === true ? slotBoxOfScene(root, id) : undefined;
  }
  return undefined;
}

/** A frame above a slot that cuts its child (`slotClipShapes`), in the scene's units. */
export interface SlotClipShape {
  readonly box: Box;
  readonly radius: CornerRadius;
}

const hasRadius = (radius: CornerRadius): boolean =>
  typeof radius === 'number' ? radius > 0 : radius.some((r) => r > 0);

const holds = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

function clipShapeOf(
  node: SceneNode,
  boxes: ReadonlyMap<string, Box>,
  slot: Box | undefined,
): SlotClipShape | undefined {
  if (node.type !== 'frame' || !node.clip) return undefined;
  const box = boxes.get(node.id);
  if (box === undefined) return undefined;
  const cuts = slot !== undefined && !holds(box, slot);
  return hasRadius(node.cornerRadius) || cuts
    ? { box, radius: node.cornerRadius }
    : undefined;
}

/** The ancestors of the node `target` (from the root), or `undefined` when it is not in the tree. */
function ancestorsOf(root: SceneNode, target: SceneNode): SceneNode[] | undefined {
  if (root === target) return [];
  if (!hasChildren(root)) return undefined;
  for (const child of root.children) {
    const below = ancestorsOf(child, target);
    if (below !== undefined) return [root, ...below];
  }
  return undefined;
}

/**
 * The shapes that also cut the child of the slot `id` (decision 23): the frames above the slot node with
 * `clip` true that are rounded (`cornerRadius` greater than 0) or do not hold the whole slot box (a
 * collapsed sheet), outermost first, with their absolute box and radius in the scene's units. Only when
 * the slot itself has `clip` (a slot with `clip` false shows its child whole, inside such a frame or
 * not); empty when no frame cuts it.
 */
export function slotClipShapes(root: FrameNode, id?: string): readonly SlotClipShape[] {
  const slot = [...walk(root)].find((node) => isSlotNode(node, id));
  if (slot === undefined || slot.type !== 'unknown' || slot.clipChildren !== true)
    return [];
  const above = ancestorsOf(root, slot) ?? [];
  const boxes = absoluteBoxes(root);
  const own = boxes.get(slot.id);
  const shapes: SlotClipShape[] = [];
  for (const node of above) {
    const shape = clipShapeOf(node, boxes, own);
    if (shape !== undefined) shapes.push(shape);
  }
  return shapes;
}

/** Position and size on the cross axis. */
function crossAxis(
  align: LayoutAlign,
  start: number,
  content: number,
  size: number,
): { pos: number; size: number } {
  switch (align) {
    case 'center':
      return { pos: start + (content - size) / 2, size };
    case 'end':
      return { pos: start + content - size, size };
    case 'stretch':
      return { pos: start, size: Math.max(0, content) };
    default:
      return { pos: start, size };
  }
}

/** The slot's axes: where the content area starts and how large it is, on the main and cross axes. */
interface SlotGeometry {
  readonly row: boolean;
  readonly mainStart: number;
  readonly mainContent: number;
  readonly crossStart: number;
  readonly crossContent: number;
}

function slotGeometry(slot: Box, layout: ResolvedSlotLayout): SlotGeometry {
  const row = layout.type === 'row';
  const { padding } = layout;
  const contentW = slot.width - padding.left - padding.right;
  const contentH = slot.height - padding.top - padding.bottom;
  return {
    row,
    mainStart: row ? slot.x + padding.left : slot.y + padding.top,
    mainContent: row ? contentW : contentH,
    crossStart: row ? slot.y + padding.top : slot.x + padding.left,
    crossContent: row ? contentH : contentW,
  };
}

/** The values of a marking's own `align` and `justify` (decision 18 of #5491). */
type OwnAlign = 'start' | 'center' | 'end' | 'stretch';

export interface LayoutChild {
  readonly box: Box;
  readonly baseline?: number | undefined;
  /**
   * The marking's own `align` and `justify` (decision 18 of #5491): each overrides the slot's for this child, on that
   * axis only (`align` is the cross axis of a `row`/`column`, the height of a `none` and the lines' axis of a `grid`
   * cell; `justify` is the width of a `none` and the tracks' axis of a `grid` cell).
   */
  readonly align?: OwnAlign | undefined;
  readonly justify?: OwnAlign | undefined;
  /** The marking's own `span` in a `grid` slot: the tracks the cell covers (default 1). */
  readonly span?: number | undefined;
  /**
   * The root `weight` of the child's component (Arrange, `row`/`column` only): it shares the line's free
   * main-axis space with the other weighted children, in proportion to the weights, from a base of 0.
   * `grid` and `none` ignore it.
   */
  readonly weight?: number | undefined;
  /**
   * The weight's `weightFill: false` (stage #5622, decision 7): the weighted child takes only what it needs within its
   * share, `min(ownMain, share)`; what it leaves of the share stays in the slot (its `justify` places it) and goes to
   * no sibling. Absent (the default `true`) the child takes its whole share.
   */
  readonly weightFill?: false | undefined;
  /** A `weightFill: false` child's own size on the main axis (what it needs, within its floor and its ceiling). */
  readonly ownMain?: number | undefined;
  /**
   * The space the slot passes the child on its main axis when the caller fixed it (a `hug` slot's `weightFill: false`
   * child, decision 8): its share of the space the slot was passed, which the child's own measure is bounded by.
   */
  readonly spaceMain?: number | undefined;
  /** The weighted child's floor on the main axis (default 0); the layout and what the slot asks count it. */
  readonly minMain?: number | undefined;
  /** The weighted child's ceiling on the main axis (default none). */
  readonly maxMain?: number | undefined;
  /**
   * Only on a child that counts as a weight of 1 because its main axis is `fill` (no root `weight`): its own
   * content measure on the main axis. What the slot asks counts it instead of the floor (decision 12 of #5511),
   * never below the floor; the layout and the slot's floor leave it alone.
   */
  readonly contentMain?: number | undefined;
  /**
   * The child's main axis is `fill-max` and it has no `weight` (decision 28 of #5491): in `row`/`column` order it is
   * passed the whole space left, takes it and leaves nothing for the next one. `box` carries its content measure on the
   * main axis (what a `hug` slot counts), never the share.
   */
  readonly fillMax?: true | undefined;
  /**
   * The axes the slot sizes because the child's `sizing` is `fill` there (stage #3350, decisions 4 to 6): the
   * slot's content (the cross axis of a `row`/`column`, or the line's extent with `wrap`), the cell and the line of
   * a `grid`, the slot box of an aligned `none`. The axis has the floor and the cap of the child's component
   * (decision 7); `box` carries the child's own content measure on it (what a `hug` slot asks), never the share.
   */
  readonly fill?:
    { readonly width?: FillLimits; readonly height?: FillLimits } | undefined;
}

/** The floor and the cap of a `fill` axis, in the slot's units (the cap is `Infinity` without a root `max`). */
export interface FillLimits {
  readonly min: number;
  readonly max: number;
}

/** The share between the floor and the cap (a floor above the cap wins); the capped axis stays at the start. */
export function boundedShare(share: number, limits: FillLimits): number {
  return Math.min(Math.max(share, limits.min), Math.max(limits.max, limits.min));
}

/** A `fill` axis of the child takes `share` (kept inside its limits), at the start; otherwise the axis is `aligned`. */
function sharedAxis(
  limits: FillLimits | undefined,
  share: number,
  aligned: () => { pos: number; size: number },
): { pos: number; size: number } {
  return limits === undefined
    ? aligned()
    : { pos: 0, size: boundedShare(Math.max(0, share), limits) };
}

/** The child's main size as the layout measures it: a weighted child counts at its floor. */
function mainOf(child: LayoutChild, row: boolean): number {
  if (child.weight !== undefined) return child.minMain ?? 0;
  return row ? child.box.width : child.box.height;
}

/**
 * What a slot asks for the child on its main axis: a `fill` child with no root `weight` counts by its content measure,
 * between its floor and its ceiling (the floor wins over a lower ceiling, as `boundedShare`).
 */
function askedMain(child: LayoutChild, row: boolean): number {
  const floor = mainOf(child, row);
  if (child.weight === undefined || child.contentMain === undefined) return floor;
  return Math.max(floor, Math.min(child.contentMain, child.maxMain ?? Infinity));
}

/**
 * What the `fill` children of a hugging `row` ask, as a frame's do (`fillContent`): each one its share of the smallest
 * size that gives all of them their content, so equal weights make `n` times the largest.
 */
function fillTracks(
  children: readonly LayoutChild[],
  asked: readonly number[],
): readonly number[] {
  const fills = children.flatMap((c, i) => (c.contentMain === undefined ? [] : [i]));
  const limits = fills.map((i) => ({
    min: children[i]?.minMain ?? 0,
    max: children[i]?.maxMain ?? Infinity,
  }));
  const weights = fills.map((i) => children[i]?.weight ?? 1);
  const asks = fills.map((i) => asked[i] ?? 0);
  const shares = shareByWeight(limits, fillContent(limits, weights, asks), weights);
  return asked.map((size, i) => shares[fills.indexOf(i)] ?? size);
}

/**
 * The children with the main size of the slot's `itemSize` (`"fill"` is the content extent `fill`; with none, or with
 * a `"fill"` and no extent, they come back as they are); the weight and its floor and ceiling no longer apply.
 * A main axis that hugs its children has no extent to give: pass `fill` null there.
 */
function imposedMain(
  layout: ResolvedSlotLayout,
  row: boolean,
  children: readonly LayoutChild[],
  fill: number | null,
): readonly LayoutChild[] {
  const { itemSize } = layout;
  const size = itemSize === 'fill' ? fill : itemSize;
  if (size === undefined || size === null) return children;
  return children.map((c) => {
    const rest: LayoutChild = {
      ...c,
      weight: undefined,
      weightFill: undefined,
      ownMain: undefined,
      spaceMain: undefined,
      minMain: undefined,
      maxMain: undefined,
    };
    return withMain(rest, row, Math.max(0, size));
  });
}

function withMain(child: LayoutChild, row: boolean, size: number): LayoutChild {
  return {
    ...child,
    box: row ? { ...child.box, width: size } : { ...child.box, height: size },
  };
}

/**
 * The shares of the weighted children of a line (`undefined` for the others): the free main-axis space (`content` minus
 * the main sizes of the unweighted ones minus the `gap`s) shared by weight, each between its floor and its ceiling.
 */
function weightedShares(
  layout: ResolvedSlotLayout,
  row: boolean,
  content: number,
  line: readonly LayoutChild[],
): (number | undefined)[] {
  const weighted = line.flatMap((c, i) => (c.weight === undefined ? [] : [i]));
  if (weighted.length === 0) return line.map(() => undefined);
  const taken = line.reduce(
    (sum, c) => sum + (c.weight === undefined ? mainOf(c, row) : 0),
    0,
  );
  const free = content - taken - layout.gap * Math.max(0, line.length - 1);
  const shares = shareByWeight(
    weighted.map((i) => ({
      min: line[i]?.minMain ?? 0,
      max: line[i]?.maxMain ?? Infinity,
    })),
    free,
    weighted.map((i) => line[i]?.weight ?? 1),
  );
  return line.map((_, i) => {
    const at = weighted.indexOf(i);
    return at < 0 ? undefined : (shares[at] ?? 0);
  });
}

/**
 * What a weighted child takes of its `share`: the whole share, or, with `weightFill: false` (decision 7 of #5622), its
 * own size within it. The leftover is never given to a sibling.
 */
function takenOf(child: LayoutChild, share: number, row: boolean): number {
  if (child.weightFill !== false) return share;
  const own = child.ownMain ?? (row ? child.box.width : child.box.height);
  return Math.min(own, share);
}

/**
 * The line's children with each weighted child at the size its share gives: the free main-axis space
 * (the content minus the main sizes of the others minus the `gap`s) shared by weight, each child
 * between its floor and its ceiling. A line without a weighted child comes back as it is.
 */
function growWeighted(
  layout: ResolvedSlotLayout,
  row: boolean,
  content: number,
  line: readonly LayoutChild[],
): LayoutChild[] {
  const shares = weightedShares(layout, row, content, line);
  return line.map((c, i) => {
    const share = shares[i];
    return share === undefined ? c : withMain(c, row, takenOf(c, share, row));
  });
}

/** The extent of a line on the cross axis: the largest (or, with `baseline`, from the highest top to the lowest bottom). */
function lineExtent(
  layout: ResolvedSlotLayout,
  row: boolean,
  line: readonly LayoutChild[],
): number {
  const crosses = line.map((c) => (row ? c.box.height : c.box.width));
  if (layout.align !== 'baseline') return Math.max(0, ...crosses);
  // A child with an `align` of its own leaves the baseline alignment: it only counts by its size.
  const aligned = line
    .map((c, i) => (c.align === undefined ? i : -1))
    .filter((i) => i >= 0);
  const lines = aligned.map((i) => line[i]?.baseline ?? crosses[i] ?? 0);
  const above = Math.max(0, ...lines);
  const below = aligned.map((i, k) => (crosses[i] ?? 0) - (lines[k] ?? 0));
  const own = line.flatMap((c, i) => (c.align === undefined ? [] : [crosses[i] ?? 0]));
  return Math.max(above + Math.max(0, ...below), ...own);
}

/** Position and size on the cross axis of a child of a line of extent `extent` that starts at `start`. */
function crossInLine(
  layout: ResolvedSlotLayout,
  start: number,
  extent: number,
  size: number,
  baseline: { above: number; own: number } | undefined,
  own?: OwnAlign,
): { pos: number; size: number } {
  if (baseline) return { pos: start + baseline.above - baseline.own, size };
  return crossAxis(own ?? layout.align, start, extent, size);
}

/**
 * New (rounded) rectangles of the children, in the order of `children`. With `align: "baseline"` each
 * child brings its `baseline` (the first baseline, from the top of the box; without it the
 * bottom of the box applies) and the row aligns by the lowest one. With `wrap`, the children are split into
 * lines (what does not fit in what remains of the main axis goes to the next one, `maxPerLine` and
 * `maxLines` apply) and `justify`, `reverse`, `align` and `baseline` apply in each line; the lines
 * stack at the start of the cross axis, separated by `lineGap` (`wrap-reverse`: the reverse order).
 * Children beyond `maxLines` lines do not move (the arrangement returns the box they already had).
 */
export function layoutChildren(
  slot: Box,
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  direction: Direction = 'ltr',
  mainHug = false,
  inOrder: LimitedAxes | false = false,
): Box[] {
  const boxes = layoutPhysical(slot, layout, children, mainHug, inOrder);
  return direction === 'rtl'
    ? mirrorInContent(slot, layout.padding, boxes, layout.grain)
    : boxes;
}

/**
 * In `rtl`, the already arranged boxes (as in `ltr`) mirrored inside the slot's content area
 * (`mirrorX`): it applies at once to `row`, `column`,
 * `none`, grid and `wrap`, and `reverse` composes. The `padding` stays physical (the area is the same).
 */
function mirrorInContent(
  slot: Box,
  padding: ResolvedSlotLayout['padding'],
  boxes: readonly Box[],
  grain = 1,
): Box[] {
  const left = slot.x + padding.left;
  const content = slot.width - padding.left - padding.right;
  return boxes.map((b) => ({
    ...b,
    x: Math.round(mirrorX(b.x, b.width, left, content) / grain) * grain,
  }));
}

function layoutPhysical(
  slot: Box,
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  mainHug: boolean,
  inOrder: LimitedAxes | false,
): Box[] {
  if (layout.type === 'grid') return layoutGrid(slot, layout, children);
  if (layout.type === 'none') return layoutOverlaid(slot, layout, children);
  const geometry = slotGeometry(slot, layout);
  const { row } = geometry;
  const wrapped = layout.wrap !== 'none';
  // An `itemSize` slot imposes the main size on each child (a pager): nothing is left to share by `weight`. A
  // `"fill"` on a main axis that hugs the children has no extent to give: each child keeps its own size.
  children = imposedMain(layout, row, children, mainHug ? null : geometry.mainContent);
  if (inOrder && layout.itemSize === undefined)
    children = cutInOrder(layout, geometry, children, inOrder);
  const mains = children.map((c) => mainOf(c, row));
  const broken = wrapped
    ? breakLines(mains, geometry.mainContent, {
        gap: layout.gap,
        maxPerLine: layout.maxPerLine,
        maxLines: layout.maxLines,
      })
    : { lines: [children.map((_, i) => i)], dropped: 0 };
  const sized = withGrownLines(layout, geometry, children, broken.lines);
  const members = broken.lines.map((line) => line.map((i) => sized[i] as LayoutChild));
  // Without `wrap` there is a single line, with the extent of the whole content (`center` and `end` apply to it).
  const extents = wrapped
    ? members.map((line) => lineExtent(layout, row, line))
    : [geometry.crossContent];
  const stacked = stackLinesAligned(
    extents,
    layout.lineGap,
    layout.wrap === 'wrap-reverse',
    { align: wrapped ? layout.alignLines : undefined, content: geometry.crossContent },
  );
  const out: Box[] = children.map((c) => c.box);
  broken.lines.forEach((line, k) => {
    const place = placeLine(layout, geometry, line, sized, {
      extent: extents[k] ?? 0,
      top: geometry.crossStart + (stacked.tops[k] ?? 0),
    });
    line.forEach((index, i) => (out[index] = place[i] as Box));
  });
  return out;
}

/** The smallest a laid-out child can get: one image pixel (`grain`), never 0. */
const leastOf = (layout: ResolvedSlotLayout): number => layout.grain ?? 1;

/**
 * The axes of the slot's box that are a limit (the marking was sized without the children, `px`, `fill`, or by its own
 * parent). A `hug` axis is the children's own result, never their limit: that room comes from the marking's own space.
 */
export interface LimitedAxes {
  readonly width: boolean;
  readonly height: boolean;
}

/** What a `row`/`column` slot passes each child on its two axes (`undefined`: the layout gives that axis its own size). */
export interface PassedSpace {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

/**
 * The space each child of a `row`/`column` slot is passed (the rule, item 1 of #5491): the children are measured in
 * array order, each unweighted one gets what is left of the content after the earlier unweighted ones and the `gap`s up
 * to it (weighted children are set aside and share the rest), and the cross axis is the content. With `wrap` a child
 * gets the whole line. A scrolling axis passes no limit.
 */
function spacesOf(
  layout: ResolvedSlotLayout,
  geometry: SlotGeometry,
  children: readonly LayoutChild[],
  limited: LimitedAxes,
): PassedSpace[] {
  const { row } = geometry;
  const scrolled = slotScrollAxis(layout);
  const mainScrolls = scrolled === (row ? 'x' : 'y');
  const wrapped = layout.wrap !== 'none';
  const least = leastOf(layout);
  const mainOpen = mainScrolls || !(row ? limited.width : limited.height);
  const crossOpen =
    wrapped ||
    (scrolled !== undefined && !mainScrolls) ||
    !(row ? limited.height : limited.width);
  let left = geometry.mainContent;
  // A `weightFill: false` child is passed its share (decision 7 of #5622); the shares come from what the unweighted
  // children leave, so they are known after the walk over them.
  const shares = ownShares(layout, geometry, children, wrapped);
  return children.map((c, i) => {
    const room = wrapped
      ? geometry.mainContent
      : c.weight === undefined
        ? left
        : shares[i];
    const main = mainSpaceOf(c, room, mainOpen, least);
    if (c.weight === undefined) left -= takenBy(c, row, left);
    left -= layout.gap;
    const cross =
      crossOpen || fillsCross(c, row)
        ? undefined
        : Math.max(least, geometry.crossContent);
    return row ? { width: main, height: cross } : { width: cross, height: main };
  });
}

/** The main space a child is passed: the one its caller fixed, else `room` (none where the main axis is open). */
function mainSpaceOf(
  c: LayoutChild,
  room: number | undefined,
  mainOpen: boolean,
  least: number,
): number | undefined {
  if (c.spaceMain !== undefined) return Math.max(least, c.spaceMain);
  return mainOpen || room === undefined ? undefined : Math.max(least, room);
}

/**
 * The share of each `weightFill: false` child (`undefined` for the rest, and everywhere with `wrap`: each line has its
 * whole width): the space the unweighted children leave, in children order, shared by weight.
 */
function ownShares(
  layout: ResolvedSlotLayout,
  geometry: SlotGeometry,
  children: readonly LayoutChild[],
  wrapped: boolean,
): (number | undefined)[] {
  const none = children.map(() => undefined);
  if (wrapped || !children.some((c) => c.weightFill === false)) return none;
  const { row } = geometry;
  let left = geometry.mainContent;
  for (const c of children) {
    if (c.weight === undefined) left -= takenBy(c, row, left);
    left -= layout.gap;
  }
  const free = left + layout.gap;
  const weighted = children.flatMap((c, i) => (c.weight === undefined ? [] : [i]));
  const sizes = shareByWeight(
    weighted.map((i) => ({
      min: children[i]?.minMain ?? 0,
      max: children[i]?.maxMain ?? Infinity,
    })),
    free,
    weighted.map((i) => children[i]?.weight ?? 1),
  );
  const position = new Map(weighted.map((i, k) => [i, k] as const));
  return children.map((c, i) =>
    c.weightFill === false ? (sizes[position.get(i) ?? -1] ?? 0) : undefined,
  );
}

/**
 * A `hug` slot's `weightFill: false` children (decision 8 of #5622): each takes its own size within its share of the
 * `space` the slot was passed on the main axis (`Infinity`: unbounded, where it takes its own size), after the unweighted
 * children and the `gap`s, shared over all the weighted ones. The child then counts as an unweighted one of that size,
 * and its own measure is bounded by the share (`spaceMain`).
 */
export function settleOwnChildren(
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  space: number,
): LayoutChild[] {
  if (layout.type !== 'row' && layout.type !== 'column') return [...children];
  if (layout.wrap !== 'none' || !children.some((c) => c.weightFill === false))
    return [...children];
  const row = layout.type === 'row';
  const shares = Number.isFinite(space)
    ? weightedShares(layout, row, space, children)
    : children.map((c) => (c.weightFill === false ? Infinity : undefined));
  return children.map((c, i) => {
    const share = shares[i];
    if (c.weightFill !== false || share === undefined) return c;
    const settled: LayoutChild = {
      ...c,
      weight: undefined,
      weightFill: undefined,
      ownMain: undefined,
      minMain: undefined,
      maxMain: undefined,
      spaceMain: Number.isFinite(share) ? share : undefined,
    };
    return withMain(settled, row, takenOf(c, share, row));
  });
}

/** What an unweighted child takes of the `left` main space: a `fill-max` one all of it (up to its cap). */
const takenBy = (c: LayoutChild, row: boolean, left: number): number =>
  Math.min(
    c.fillMax === true ? (c.maxMain ?? Infinity) : mainOf(c, row),
    Math.max(0, left),
  );

/** The slot sizes the child's cross axis (`fill`), so it is no limit to it. */
const fillsCross = (c: LayoutChild, row: boolean): boolean =>
  c.fill?.[row ? 'height' : 'width'] !== undefined;

/** `size` cut to `space` (no cut without one). */
const cutTo = (size: number, space: number | undefined): number =>
  space === undefined ? size : Math.min(size, space);

/** The children with each one's main and cross size cut to the space it was passed (px and `hug` alike, floors yield). */
function cutInOrder(
  layout: ResolvedSlotLayout,
  geometry: SlotGeometry,
  children: readonly LayoutChild[],
  limited: LimitedAxes,
): readonly LayoutChild[] {
  const { row } = geometry;
  return spacesOf(layout, geometry, children, limited).map((space, i) => {
    const c = children[i] as LayoutChild;
    // A `fill-max` child takes the whole space it is passed on its main axis (no space passed: its content measure).
    const along = (axis: 'width' | 'height', spaceOnAxis: number | undefined): number =>
      c.fillMax === true && (axis === 'width') === row && spaceOnAxis !== undefined
        ? Math.min(spaceOnAxis, c.maxMain ?? Infinity)
        : cutTo(c.box[axis], spaceOnAxis);
    const box = {
      ...c.box,
      width: along('width', space.width),
      height: along('height', space.height),
    };
    return { ...c, box };
  });
}

/** The space each child gets, for the caller to bound the child's own measure (`hug`) in the next pass. */
export function passedSpaces(
  slot: Box,
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  limited: LimitedAxes,
): readonly PassedSpace[] {
  if (layout.type === 'none') return children.map(() => ({}));
  if (layout.type === 'grid') return children.map(() => ({}));
  const geometry = slotGeometry(slot, layout);
  const imposed = layout.itemSize === undefined;
  return imposed
    ? spacesOf(layout, geometry, children, limited)
    : children.map(() => ({}));
}

/** The children with the weighted ones of each line grown by their share (the others untouched). */
function withGrownLines(
  layout: ResolvedSlotLayout,
  geometry: SlotGeometry,
  children: readonly LayoutChild[],
  lines: readonly (readonly number[])[],
): LayoutChild[] {
  const out = [...children];
  for (const line of lines) {
    const grown = growWeighted(
      layout,
      geometry.row,
      geometry.mainContent,
      line.map((i) => children[i] as LayoutChild),
    );
    line.forEach((index, k) => (out[index] = grown[k] as LayoutChild));
  }
  return out;
}

/** The children of the aligned `none` slot: each one, alone, in the slot's box (`justify` on the width, `align` on the height). */
function layoutOverlaid(
  slot: Box,
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
): Box[] {
  return children.map((child) => {
    const x = sharedAxis(child.fill?.width, slot.width, () =>
      alignInCell(child.justify ?? layout.justify, slot.width, child.box.width),
    );
    const y = sharedAxis(child.fill?.height, slot.height, () =>
      alignInCell(child.align ?? layout.align, slot.height, child.box.height),
    );
    return roundedBox(
      {
        x: slot.x + x.pos,
        y: slot.y + y.pos,
        width: x.size,
        height: y.size,
      },
      layout.grain,
    );
  });
}

/**
 * The extent the children occupy in the slot, without the padding (what the `hug` of the component with a slot
 * measures): the sum with the `gap`s on the main axis and the largest extent on the cross axis (with `baseline`, from the
 * highest top to the lowest bottom). With `wrap`, the lines are split as in `layoutChildren`
 * (`available`: the main-axis space; null = only `maxPerLine` breaks): the main axis
 * measures the fullest line and the cross axis adds up the lines with the `lineGap`s.
 */
export function contentExtent(
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  available: number | null,
): { width: number; height: number } {
  if (layout.type === 'grid') return gridExtent(layout, children, available);
  if (layout.type === 'none')
    return {
      width: Math.max(0, ...children.map((c) => c.box.width)),
      height: Math.max(0, ...children.map((c) => c.box.height)),
    };
  const row = layout.type === 'row';
  // `"fill"` has no extent to give here: the children ask for their own size.
  children = imposedMain(layout, row, children, null);
  const asked = children.map((c) => askedMain(c, row));
  // The lines break by the floors, as `layoutPhysical` breaks them: what a child asks does not move its line.
  const floors = children.map((c) => mainOf(c, row));
  const lines =
    layout.wrap === 'none'
      ? [children.map((_, i) => i)]
      : breakLines(floors, available, {
          gap: layout.gap,
          maxPerLine: layout.maxPerLine,
          maxLines: layout.maxLines,
        }).lines;
  // The `fill` tracks are shared within each line, as the layout shares the space.
  const used = lines.map((line) => {
    const wanted = line.map((i) => asked[i] ?? 0);
    const members = line.map((i) => children[i] as LayoutChild);
    return flowExtent(row ? fillTracks(members, wanted) : wanted, layout.gap);
  });
  const crosses = lines.map((line) =>
    lineExtent(
      layout,
      row,
      line.map((i) => children[i] as LayoutChild),
    ),
  );
  const main = Math.max(0, ...used);
  const cross = stackLines(crosses, layout.lineGap, false).total;
  return row ? { width: main, height: cross } : { width: cross, height: main };
}

// ---------------------------------------------------------------------------------------
// Grid (`layout.type: "grid"`): each child occupies a cell
// ---------------------------------------------------------------------------------------

/** The placement of the children in the cells: the order (`reverse` inverts) and the extent of each flow line. */
interface GridPlan {
  readonly vertical: boolean;
  readonly count: number;
  /** Indices of the children in placement order. */
  readonly order: readonly number[];
  readonly cells: ReturnType<typeof placeCells>['cells'];
  /** Extent of each flow line (its largest child), on the line axis. */
  readonly extents: readonly number[];
}

const gridVertical = (layout: ResolvedSlotLayout) =>
  layout.grid?.orientation !== 'horizontal';

/** The extent of the child on the track axis (`t`) or on the flow-line axis. */
function gridSize(child: LayoutChild, vertical: boolean, onTracks: boolean): number {
  return vertical === onTracks ? child.box.width : child.box.height;
}

function planGrid(
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  trackContent: number | null,
): GridPlan {
  const vertical = gridVertical(layout);
  const indices = children.map((_, i) => i);
  const order = layout.reverse ? indices.reverse() : indices;
  const count = trackCount(layout.grid ?? {}, trackContent, layout.gap);
  // The marking's own `span` (decision 20 of #5491); `placeCells` clamps it to the tracks.
  const { cells, lines } = placeCells(
    order.map((i) => children[i]?.span ?? 1),
    count,
  );
  const sizes = order.map((i) => gridSize(children[i] as LayoutChild, vertical, false));
  return { vertical, count, order, cells, extents: lineExtents(cells, lines, sizes) };
}

function roundedBox(raw: Box, grain = 1): Box {
  const snap = (value: number): number => Math.round(value / grain) * grain;
  return {
    x: snap(raw.x),
    y: snap(raw.y),
    width: Math.max(grain, snap(raw.width)),
    height: Math.max(grain, snap(raw.height)),
  };
}

/** A child in its cell on both axes: the cell's share on an axis the slot sizes (`fill`), else `justify`/`align`. */
function cellAxes(
  layout: ResolvedSlotLayout,
  child: LayoutChild,
  vertical: boolean,
  trackExtent: number,
  lineExtent: number,
): { t: { pos: number; size: number }; f: { pos: number; size: number } } {
  const onTracks = vertical ? child.fill?.width : child.fill?.height;
  const onLines = vertical ? child.fill?.height : child.fill?.width;
  return {
    t: sharedAxis(onTracks, trackExtent, () =>
      alignInCell(
        child.justify ?? layout.justify,
        trackExtent,
        gridSize(child, vertical, true),
      ),
    ),
    f: sharedAxis(onLines, lineExtent, () =>
      alignInCell(
        child.align ?? layout.align,
        lineExtent,
        gridSize(child, vertical, false),
      ),
    ),
  };
}

/** The tracks' geometry of a planned grid: sizes, offsets and the `justifyTracks` spread. */
function gridTrackGeometry(
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  plan: GridPlan,
  content: number | null,
): ReturnType<typeof slotTrackGeometry> {
  return slotTrackGeometry(
    layout.grid?.tracks,
    plan.cells,
    plan.order.map((i) => gridSize(children[i] as LayoutChild, plan.vertical, true)),
    content,
    {
      count: plan.count,
      gap: layout.gap,
      fixed: layout.grid?.fixed,
      justify: layout.grid?.justifyTracks,
    },
  );
}

/** Where each flow line starts on the line axis (`reverseLines` flips their order). */
function gridLineTops(layout: ResolvedSlotLayout, plan: GridPlan): StackedLines {
  return stackLines(plan.extents, layout.lineGap, layout.grid?.reverseLines === true);
}

/** The (rounded) rectangles of the children in the grid cells: `justify` on the tracks, `align` on the lines. */
function layoutGrid(
  slot: Box,
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
): Box[] {
  const vertical = gridVertical(layout);
  const { padding } = layout;
  const tStart = vertical ? slot.x + padding.left : slot.y + padding.top;
  const tContent = vertical
    ? slot.width - padding.left - padding.right
    : slot.height - padding.top - padding.bottom;
  const fStart = vertical ? slot.y + padding.top : slot.x + padding.left;
  const plan = planGrid(layout, children, tContent);
  const tracks = gridTrackGeometry(layout, children, plan, tContent);
  const stacked = gridLineTops(layout, plan);
  const out: Box[] = children.map((c) => c.box);
  for (const cell of plan.cells) {
    const index = plan.order[cell.index] as number;
    const child = children[index] as LayoutChild;
    const { t, f } = cellAxes(
      layout,
      child,
      vertical,
      tracks.spanOf(cell.track, cell.span),
      plan.extents[cell.line] ?? 0,
    );
    const tPos = tStart + tracks.offsetOf(cell.track) + t.pos;
    const fPos = fStart + (stacked.tops[cell.line] ?? 0) + f.pos;
    out[index] = roundedBox(
      vertical
        ? { x: tPos, y: fPos, width: t.size, height: f.size }
        : { x: fPos, y: tPos, width: f.size, height: t.size },
      layout.grain,
    );
  }
  return out;
}

/**
 * What the children ask of the grid slot (without the padding): on the track axis, `n` times the largest
 * child plus the `gap`s; on the line axis, the sum of the extents of the lines with the `lineGap`s.
 * `available`: the track-axis space (null = one track, with `minColumnWidth`).
 */
function gridExtent(
  layout: ResolvedSlotLayout,
  children: readonly LayoutChild[],
  available: number | null,
): { width: number; height: number } {
  const plan = planGrid(layout, children, available);
  const { used: tracks } = slotTrackGeometry(
    layout.grid?.tracks,
    plan.cells,
    plan.order.map((i) => gridSize(children[i] as LayoutChild, plan.vertical, true)),
    null,
    { count: plan.count, gap: layout.gap, fixed: layout.grid?.fixed },
  );
  const flow = stackLines(plan.extents, layout.lineGap, false).total;
  return plan.vertical
    ? { width: tracks, height: flow }
    : { width: flow, height: tracks };
}

/** Positions on a line's main axis: `justify` over the line's slack and `reverse` mirroring it. */
function lineMainPositions(
  layout: ResolvedSlotLayout,
  geometry: SlotGeometry,
  mains: readonly number[],
): number[] {
  const total = mains.reduce((sum, s) => sum + s, 0) + layout.gap * (mains.length - 1);
  const free = Math.max(0, geometry.mainContent - total);
  const { offset, extra } = justifySpacing(layout.justify, free, mains.length);
  let cursor = geometry.mainStart + offset;
  return mains.map((main) => {
    const forward = cursor;
    cursor += main + layout.gap + extra;
    return layout.reverse
      ? mirrorMain(forward, main, geometry.mainStart, geometry.mainContent)
      : forward;
  });
}

/** A child on its line's cross axis: the line's share when the slot sizes the axis (`limits`), else `align`. */
function crossPlaced(
  layout: ResolvedSlotLayout,
  cross: { extent: number; top: number },
  size: number,
  limits: FillLimits | undefined,
  baseline: { above: number; own: number } | undefined,
  own: OwnAlign | undefined,
): { pos: number; size: number } {
  if (limits === undefined)
    return crossInLine(layout, cross.top, cross.extent, size, baseline, own);
  return { pos: cross.top, size: boundedShare(Math.max(0, cross.extent), limits) };
}

/** The baseline a child aligns by: the slot's `align: "baseline"`, unless the child has an `align` of its own. */
function baselineOf(
  layout: ResolvedSlotLayout,
  child: LayoutChild,
  above: number,
  own: number,
): { above: number; own: number } | undefined {
  return layout.align === 'baseline' && child.align === undefined
    ? { above, own }
    : undefined;
}

/** The (rounded) rectangles of a line of children, given its start and extent on the cross axis. */
function placeLine(
  layout: ResolvedSlotLayout,
  geometry: SlotGeometry,
  indices: readonly number[],
  children: readonly LayoutChild[],
  cross: { extent: number; top: number },
): Box[] {
  const { row } = geometry;
  const line = indices.map((i) => children[i] as LayoutChild);
  const mains = line.map((c) => (row ? c.box.width : c.box.height));
  const positions = lineMainPositions(layout, geometry, mains);
  const lines = line.map((c) => c.baseline ?? (row ? c.box.height : c.box.width));
  const above = Math.max(
    0,
    ...line.map((c, i) => (c.align === undefined ? (lines[i] ?? 0) : 0)),
  );
  return line.map((child, i) => {
    const main = mains[i] ?? 0;
    const size = row ? child.box.height : child.box.width;
    const baseline = baselineOf(layout, child, above, lines[i] ?? size);
    const placed = crossPlaced(
      layout,
      cross,
      size,
      row ? child.fill?.height : child.fill?.width,
      baseline,
      child.align,
    );
    const mainPos = positions[i] ?? 0;
    const raw: Box = row
      ? { x: mainPos, y: placed.pos, width: main, height: placed.size }
      : { x: placed.pos, y: mainPos, width: placed.size, height: main };
    return roundedBoxByEdges(raw, row, layout.grain);
  });
}

/**
 * `roundedBox` with the main axis rounded by its edges: the width is the difference of the rounded start and end,
 * so fractional shares (weights) never add up past the line and the gaps stay within a pixel of each other.
 */
function roundedBoxByEdges(raw: Box, row: boolean, grain = 1): Box {
  const box = roundedBox(raw, grain);
  const snap = (value: number): number => Math.round(value / grain) * grain;
  if (row) {
    const width = snap(raw.x + raw.width) - box.x;
    return { ...box, width: Math.max(grain, width) };
  }
  const height = snap(raw.y + raw.height) - box.y;
  return { ...box, height: Math.max(grain, height) };
}

function sameBox(a: Box, b: Box): boolean {
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

/** The first baseline of an instance's drawing (`undefined` = no text or no component). */
function instanceBaseline(
  types: ReadonlyMap<string, TypeDef>,
  child: Instance,
  measure: TextMeasurer,
  direction: Direction,
): number | undefined {
  const raw = types.get(child.typeId)?.component;
  if (!raw) return undefined;
  return instantiate(tokenizedComponent(raw), child.values, child.box, {
    measure,
    idPrefix: child.id,
    ...(direction === 'rtl' ? { direction } : {}),
  }).firstBaseline;
}

/**
 * Does the slot's main axis (`x` of a `row`, else `y`) hug its children: the component's `sizing` follows the content
 * on that axis, or the slot's own size does? There a `"fill"` `itemSize` has no extent to give (`layoutChildren`).
 */
export function slotMainHugs(
  component: ComponentFile,
  slot: SlotTemplate,
  values: FieldValues,
  row: boolean,
): boolean {
  const { spec } = resolveSizing(component, values)[row ? 'width' : 'height'];
  if (spec === 'hug' || isIntrinsicSize(spec)) return true;
  return slotHugAxes(slot)[row ? 'x' : 'y'];
}

/** The targets of the children of an instance with a row/column slot, or `null` when there is nothing to arrange. */
function childTargets(
  instance: Instance,
  raw: ComponentFile | undefined,
  children: readonly Instance[],
  measure: TextMeasurer,
  types: ReadonlyMap<string, TypeDef>,
  direction: Direction,
): Box[] | null {
  if (!raw || children.length === 0) return null;
  const component = tokenizedComponent(raw);
  const slot = findSlot(component);
  if (!slot) return null;
  const layout = resolveSlotLayout(slot, instance.values, component.formatVersion);
  if (isPlainNone(layout)) return null;
  const box = slotBox(component, instance, measure, direction);
  if (!box) return null;
  const baselines =
    layout.align === 'baseline'
      ? children.map((child) => instanceBaseline(types, child, measure, direction))
      : [];
  return layoutChildren(
    box,
    layout,
    children.map((child, i) => ({ box: child.box, baseline: baselines[i] })),
    direction,
    slotMainHugs(component, slot, instance.values, layout.type === 'row'),
  );
}

/** Recomputes and writes the rectangles of the children of all the components with a slot with row/column layout. Pure; returns the SAME object when nothing changes. */
export function arrange(
  screen: Screen,
  library: Library,
  measure: TextMeasurer,
  direction: Direction = 'ltr',
): Screen {
  const types = new Map(library.types.map((t) => [t.id, t]));
  let current = screen;
  // Parents before children; the order is fixed at the start, the instances are reread at each step
  // (the parent may have moved the component with a slot when arranging its children).
  const ids = renderOrder(screen).map((i) => i.id);
  // Structure (parents and order of the children) does not change when arranging, only the boxes: an index by id
  // (rebuilt when a box changes); the children come from the `childrenOf` index of the original screen.
  let byId = new Map(current.instances.map((i) => [i.id, i]));
  for (const id of ids) {
    const instance = byId.get(id);
    if (!instance) continue;
    const children = childrenOf(screen, id).map((k) => byId.get(k.id) as Instance);
    const targets = childTargets(
      instance,
      types.get(instance.typeId)?.component,
      children,
      measure,
      types,
      direction,
    );
    if (!targets) continue;
    children.forEach((child, i) => {
      const target = targets[i];
      if (!target || sameBox(child.box, target)) return;
      current = updateBox(current, child.id, target);
      byId = new Map(current.instances.map((x) => [x.id, x]));
    });
  }
  return current;
}

/** Index among the siblings where a point (the dragged one's center) would fall, along the layout's axis: how many siblings (except `excludeId`) have their center before it. For 'none' it returns the end. */
export function dropIndex(
  screen: Screen,
  parentId: string,
  layout: ResolvedSlotLayout,
  point: { x: number; y: number },
  excludeId?: string,
  direction: Direction = 'ltr',
): number {
  const siblings = childrenOf(screen, parentId).filter((i) => i.id !== excludeId);
  if (layout.type === 'none') return siblings.length;
  return siblings.filter((s) => {
    const center =
      layout.type === 'row' ? s.box.x + s.box.width / 2 : s.box.y + s.box.height / 2;
    const at = layout.type === 'row' ? point.x : point.y;
    // In `reverse` the order runs from end to start: before it are the siblings after the point.
    // In a `row` in `rtl` it also inverts (the line runs to the left); the two compose.
    const backwards = layout.reverse !== (layout.type === 'row' && direction === 'rtl');
    return backwards ? center > at : center < at;
  }).length;
}

/**
 * The size of a `fill` axis outside a slot (decision 13 of #3136), in component units: the room from where the
 * marking starts (`start`) to the far edge of what gives space (`far`: the observation parent's box, or the
 * container's image). On the canvas nothing gives space and the axis takes the component's `size` on it. With
 * neither, `undefined` (the axis keeps what it has). Never negative: the floor of decision 11 is applied after.
 */
export function fillOutsideSlot(
  start: number,
  far: number | undefined,
  canvasSize: number | undefined,
): number | undefined {
  if (far !== undefined) return Math.max(0, far - start);
  return canvasSize;
}

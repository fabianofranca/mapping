import {
  boundedShare,
  contentExtent,
  fillOutsideSlot,
  layoutChildren,
  passedSpaces,
  type PassedSpace,
  isPlainNone,
  resolveSlotLayout,
  settleOwnChildren,
  slotBoxOfScene,
  type FillLimits,
  type LayoutChild,
  type ResolvedSlotLayout,
  slotScrollAxis,
} from './components/arrange';
import { alignInCell } from './components/gridLayout';
import { assignSlots, componentSlots, slotKey } from './components/slots';
import { slotInputsOf } from './componentSlotInputs';
import type { ComponentFile, FieldValues } from './components/componentFormat';
import type { InstanceAnchor } from './components/anchor';
import { withContainer, type InstanceContainer } from './components/container';
import type { IconSet } from './components/icons';
import type { InstanceStyle } from './components/style';
import {
  fitComponentSize,
  followedAxes,
  resolveSizing,
  resolveWeight,
  resolveWeightLimits,
} from './components/sizing';
import { resolveWeightFill } from './components/sizingResolve';
import type { NamedTokenLookup, ResolvedTokens } from './components/tokens';
import {
  approximateMeasurer,
  instantiate,
  type InstantiateOptions,
  type TextMeasurer,
} from './components/instantiate';
import {
  markingComponent,
  type ComponentCatalog,
  type MarkingComponent,
  markingSlotOffers,
} from './componentCatalog';
import { mayLieOutside } from './edgeRule';
import { typeSlots } from './specSlots';
import {
  anchoredRect,
  clampedInto,
  outsideWarning,
  resolveMarkingAnchor,
  type AnchorDefaultsUnits,
  type AnchorDefaultsSource,
} from './anchorPlacement';
import { withAnchoredFollowers } from './anchors';
import { markingAnchorDefaults } from './anchorDefaults';
import { sizeNode, type NodeSize } from './materializedSizing';
import { treeMembers } from './materializedTrees';
import { sizeFieldWarnings, writeEmptySizeFields } from './sizeFields';
import { drawingValues } from './componentValues';
import { DEFAULT_LABEL_TEXTS } from './refs';
import type { PeopleLookup } from './mentions';
import {
  componentForDrawing,
  drawOptions,
  instanceAnchorOf,
  measuringAnchor,
} from './drawingMode';
import { effectiveDirection } from './direction';
import { ModelError, fail } from './errors';
import {
  MIN_STORED_MARKING_SIZE,
  bottom,
  clamp,
  imagePixelRect,
  right,
  translateRect,
} from './geometry';
import {
  effectiveDensity,
  rectFromUnits,
  rectToUnits,
  unitSpaceOf,
  unitsToPixels,
} from './density';
import { settleFrom, type SettleOptions } from './hierarchySettle';
import { markingLockStates } from './locks';
import { modelMessage, type ModelMessage } from './modelMessage';
import { templateMessage } from './messages';
import { findById } from './project';
import { projectIndex } from './projectIndex';
import type { Marking, Project, ReadingDirection, Rect } from './types';

// Arrange (Library stage, B3): recomputes and writes the rectangles of the children of a component
// with a slot by the slot's `layout`, and the size of the component that hugs its content (`hug`).
// Only by the person's action: never on load, in the MCP or when applying a proposal. Pure; the
// store turns it into an undo entry.

export interface ArrangeResult {
  readonly project: Project;
  /** What did not fit or was clamped, one warning per line, without repeats (of equal text). */
  readonly warnings: readonly ModelMessage[];
}

/** Maximum passes until the sizes stabilize (a component with a slot stretched by its parent rearranges the children). */
const MAX_PASSES = 4;

/** One slot of a container that holds children: its layout and the children the geometry put in it. */
interface ContainerSlot {
  /** The slot's `id` (`slotKey`; the empty key for the only slot without `id`). */
  readonly id: string;
  readonly layout: ResolvedSlotLayout;
  readonly kids: readonly Marking[];
}

/**
 * A component with slots that arranges: at least one slot with a `row`/`column`/`grid`/aligned layout
 * that holds children.
 */
interface Container {
  readonly id: string;
  readonly component: ComponentFile;
  /** Token table of the drawing mode (the same one the `component` already carries applied). */
  readonly tokens: ResolvedTokens | undefined;
  readonly tokenNamed?: NamedTokenLookup | undefined;
  /** Effective reading direction of the marking's space (`rtl` mirrors the row and the grid). */
  readonly direction: ReadingDirection;
  /** The container's `$container.*` context, when the component reads it (`componentForDrawing`). */
  readonly container: InstanceContainer | undefined;
  /** The `$style.name` and the icon set the drawing reads (`componentForDrawing`), so the layout measures what is drawn. */
  readonly style: InstanceStyle | undefined;
  readonly icons: IconSet | undefined;
  readonly values: FieldValues;
  /** The slots that hold children, in template order (a plain `none` layout is not arranged). */
  readonly slots: readonly ContainerSlot[];
  /** The slot of each child (by id) that is in one. */
  readonly slotOf: ReadonlyMap<string, string>;
  /** All the children of the marking. */
  readonly kids: readonly Marking[];
  readonly label: string;
}

/**
 * The children by slot (`assignSlots`, decision 4): the stored slot of each, else the geometry; the component drawn
 * with the slots empty gives the boxes. A component with a single slot takes every child with no probe.
 */
function kidsBySlot(
  p: Project,
  catalog: ComponentCatalog,
  marking: Marking,
  mc: MarkingComponent,
  drawn: ReturnType<typeof componentForDrawing> & {
    readonly anchor?: InstanceAnchor | undefined;
  },
  values: FieldValues,
  kids: readonly Marking[],
  measure: TextMeasurer,
): ReadonlyMap<string, readonly Marking[]> {
  const slots = componentSlots(drawn.component);
  const only = slots[0];
  if (slots.length === 1 && only !== undefined) return new Map([[slotKey(only), kids]]);
  const space = unitSpaceOf(marking.rect, effectiveDensity(p, marking.containerId));
  const options = { measure, idPrefix: marking.id, ...drawOptions(drawn) };
  const { root } = instantiate(drawn.component, values, space.box, options);
  // A slot hidden by `visible` keeps its children (#1978): they are not arranged, and do not move into another slot.
  const { inputs, revealed } = slotInputsOf({
    component: drawn.component,
    values,
    target: space.box,
    options,
    probe: root,
    space,
    // The type's `accepts` decide too, as in the drawing (`planSlots`): both put a child in the same slot.
    defs: new Map(
      typeSlots(p, mc.specId, mc.typeId, mc.component).map((def) => [def.id, def]),
    ),
    hasKids: true,
  });
  const assignment = assignSlots(
    inputs,
    kids.map((kid) => ({
      id: kid.id,
      rect: kid.rect,
      typeId: markingComponent(p, catalog, kid.id)?.type.id,
      slot: kid.slot,
    })),
  );
  const byId = new Map(kids.map((kid) => [kid.id, kid]));
  return new Map(
    [...assignment.children]
      .filter(([id]) => !revealed.has(id))
      .map(([id, ids]) => [id, ids.flatMap((kidId) => byId.get(kidId) ?? [])]),
  );
}

const NO_KIDS: ReadonlyMap<string, readonly Marking[]> = new Map();

/** The slots that hold children, in template order, with each slot's layout and the children it holds. */
function slotsWithKids(
  templates: ReturnType<typeof componentSlots>,
  bySlot: ReadonlyMap<string, readonly Marking[]>,
  values: FieldValues,
  formatVersion: number,
): ContainerSlot[] {
  return templates.flatMap((template): ContainerSlot[] => {
    const id = slotKey(template);
    const own = bySlot.get(id) ?? [];
    return own.length === 0
      ? []
      : [{ id, layout: resolveSlotLayout(template, values, formatVersion), kids: own }];
  });
}

/** What the legacy question (`fitMarking`'s target) refuses: no slot, no child, or only plain `none` slots. */
function refusedByLegacy(
  templates: ReturnType<typeof componentSlots>,
  kids: readonly Marking[],
): boolean {
  return templates.length === 0 || kids.length === 0;
}

/**
 * The marking as the layout sees it. `relaxed` (the layout of a materialized tree, decision 9 of #3136) returns
 * every marking that draws a component, with no slot, no child or only plain `none` slots; the legacy answer
 * (`fitMarking`'s target) stays `null` for those.
 */
function containerOf(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  measure: TextMeasurer,
  relaxed: boolean,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Container | null {
  const mc = markingComponent(p, catalog, markingId);
  const marking = projectIndex(p).markings.get(markingId);
  if (mc === null || marking === undefined) return null;
  const drawn = {
    ...componentForDrawing(
      p,
      mc.component,
      marking.containerId,
      mc.specId,
      mc.annotation,
    ),
    anchor: measuringAnchor(p, marking, mc.component),
  };
  const templates = componentSlots(drawn.component);
  const kids = projectIndex(p).children.get(markingId) ?? [];
  if (!relaxed && refusedByLegacy(templates, kids)) return null;
  const values = withContainer(
    drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
      component: mc.component,
      slotOffers: markingSlotOffers(p, catalog, markingId, mc, people),
    }).values,
    drawn.container,
  );
  const bySlot = refusedByLegacy(templates, kids)
    ? NO_KIDS
    : kidsBySlot(p, catalog, marking, mc, drawn, values, kids, measure);
  const slots = slotsWithKids(templates, bySlot, values, drawn.component.formatVersion);
  if (!relaxed && slots.every((slot) => isPlainNone(slot.layout))) return null;
  return {
    id: markingId,
    component: drawn.component,
    tokens: drawn.tokens,
    tokenNamed: drawn.tokenNamed,
    direction: drawn.direction,
    container: drawn.container,
    style: drawn.style,
    icons: drawn.icons,
    values,
    slots,
    slotOf: new Map(slots.flatMap((slot) => slot.kids.map((kid) => [kid.id, slot.id]))),
    kids,
    label: marking.name ?? mc.type.name,
  };
}

/** Does the slot's space decide the lines (`wrap`) or the tracks (`minColumnWidth`/`minRowHeight`, `columnWidth`/`rowHeight`)? */
function needsAvailable(layout: ResolvedSlotLayout): boolean {
  if (layout.type === 'grid')
    return layout.grid?.min !== undefined || layout.grid?.fixed !== undefined;
  return layout.wrap !== 'none';
}

/** The slot's main axis (what `available` measures) is the horizontal one: `row`, or a vertical grid. */
function alongTracks(layout: ResolvedSlotLayout): boolean {
  if (layout.type === 'grid') return layout.grid?.orientation !== 'horizontal';
  return layout.type === 'row';
}

/** The layout of the slot of `parent` that holds the child `kidId`, if any. */
function layoutOfKid(parent: Container, kidId: string): ResolvedSlotLayout | undefined {
  const id = parent.slotOf.get(kidId);
  return parent.slots.find((slot) => slot.id === id)?.layout;
}

/** The main axis of a `row`/`column` slot layout (`row`: the width); `undefined` in `grid` and `none`, which ignore `weight`. */
function mainAxisOf(layout: ResolvedSlotLayout): 'width' | 'height' | undefined {
  if (layout.type === 'row') return 'width';
  return layout.type === 'column' ? 'height' : undefined;
}

/**
 * The axis a child's `weight` (and `fill` share) is read on: the main axis of a `row`/`column`; none in a scrolling slot,
 * which has no free space to share (decision 22 of #5441).
 */
function weightAxisOf(layout: ResolvedSlotLayout): 'width' | 'height' | undefined {
  return layout.scroll === true ? undefined : mainAxisOf(layout);
}

/** The component's `sizing` (or `size`) on this axis is `fill` or an expression that may evaluate to it. */
function mayFill(component: ComponentFile, axis: AxisName): boolean {
  const raw = component.sizing?.[axis] ?? component.size[axis];
  return (
    raw === 'fill' || raw === 'fill-max' || (typeof raw === 'object' && raw !== null)
  );
}

/**
 * What a child marking asks of its `row`/`column` slot through the root `weight` of its component (decision 10
 * of #2829): the weight and its main-axis floor and ceiling, or the warning of an invalid result. A child
 * without a `weight`, or with an empty one, is not weighted (no warning), unless its `sizing` on the main axis
 * is `fill`: that counts as a weight of 1 (decision 18 of #5441).
 */
interface KidWeight {
  readonly weight?: number;
  readonly minMain?: number;
  readonly maxMain?: number;
  /** The weight is the implicit 1 of a `fill` main axis (no root `weight`): the slot asks its content measure. */
  readonly implicit?: true;
  /**
   * The main axis is `fill-max` and the child has no `weight` (decision 28 of #5491): the slot passes it what is left in
   * children order, and it is never a weight.
   */
  readonly fillMax?: true;
  /**
   * The weight's `weightFill: false` (decision 6 of #5622): the child takes only what it needs within its share. The
   * pair follows the weight: a marking's own `weight` reads its own `weightFill`, a root `weight` the root's.
   */
  readonly weightFill?: false;
  readonly messages: readonly ModelMessage[];
}

/**
 * The weight a child counts as: its root `weight`, or (decision 18 of #5441) the template node's default of 1 when
 * its main axis is `fill` and it has none (`implicit`: the slot then asks for its content measure, decision 12 of #5511).
 */
function shareOf(
  resolved: ReturnType<typeof resolveWeight>,
  fillsMain: () => boolean,
): { share: number | undefined; implicit: boolean } {
  if (resolved.weight !== undefined) return { share: resolved.weight, implicit: false };
  const fills = resolved.messages.length === 0 && fillsMain();
  return { share: fills ? 1 : undefined, implicit: fills };
}

/**
 * What the main axis asks of the slot: the weight (its own, or the implicit 1 of a `fill` axis) or, with none, `fillMax`
 * (decision 28 of #5491). A `fill-max` axis is never the implicit weight of a `fill` one.
 */
function mainShareOf(
  resolved: ReturnType<typeof resolveWeight>,
  axis: ReturnType<typeof resolveSizing>['width'],
  wrapped: boolean,
): { share: number | undefined; implicit: boolean; bare: KidWeight } {
  // Only the ordered rule of a `row`/`column` without `wrap` reads `fill-max`; a wrapped one is a `fill`.
  const fillMax = axis.fillMax === true && !wrapped;
  const { share, implicit } = shareOf(resolved, () => axis.spec === 'fill' && !fillMax);
  const maxed = fillMax;
  return {
    share,
    implicit,
    bare: { ...(maxed ? { fillMax: true as const } : {}), messages: resolved.messages },
  };
}

/** A weighted child's floor and ceiling on the main axis, as the layout takes them. */
function mainLimitsOf(limits: { min: number; max: number }): {
  minMain: number;
  maxMain?: number;
} {
  return {
    minMain: Math.max(limits.min, MIN_STORED_MARKING_SIZE),
    ...(Number.isFinite(limits.max) ? { maxMain: limits.max } : {}),
  };
}

/**
 * The pair (decision 6 of #5622): the marking's own `weight` reads its own `weightFill`, a root `weight` the root's
 * (`root`), and the implicit weight of a `fill` axis takes its whole share.
 */
function weightFillOf(
  kid: Marking,
  implicit: boolean,
  root: () => ReturnType<typeof resolveWeightFill>,
): ReturnType<typeof resolveWeightFill> {
  if (kid.weight !== undefined)
    return { weightFill: kid.weightFill !== false, messages: [] };
  return implicit ? { weightFill: true, messages: [] } : root();
}

/**
 * The floor is the largest of the component's `minSize`, the root's `minWidth`/`minHeight` and the marking
 * minimum; the ceiling is the root's `maxWidth`/`maxHeight`. `anchor`: the marking's anchor as the drawing
 * reads it (`$anchor.*`).
 */
function kidWeight(
  p: Project,
  catalog: ComponentCatalog,
  kid: Marking,
  layout: ResolvedSlotLayout,
  anchor: InstanceAnchor | undefined,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): KidWeight {
  const main = weightAxisOf(layout);
  const mc = markingComponent(p, catalog, kid.id);
  if (main === undefined || mc === null) return { messages: [] };
  // Cheap exit: no `weight` (the marking's or the root's) and a main axis that is neither `fill` nor an expression
  // can never count.
  if (
    kid.weight === undefined &&
    mc.component.weight === undefined &&
    !mayFill(mc.component, main)
  )
    return { messages: [] };
  const values = drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
    component: mc.component,
    slotOffers: markingSlotOffers(p, catalog, kid.id, mc, people),
  }).values;
  const drawn = {
    ...componentForDrawing(p, mc.component, kid.containerId, mc.specId, mc.annotation),
    anchor,
  };
  // The marking's own `weight` beats the root's (decision 20 of #5491); the floors and the caps stay the component's.
  const resolved =
    kid.weight === undefined
      ? resolveWeight(mc.component, values, drawn.tokens, drawn)
      : { weight: kid.weight, messages: [] };
  const { share, implicit, bare } = mainShareOf(
    resolved,
    resolveSizing(mc.component, values, drawn.tokens, drawn)[main],
    layout.wrap !== 'none',
  );
  if (share === undefined) return bare;
  const limits = resolveWeightLimits(mc.component, values, main, drawn.tokens, drawn);
  const fill = weightFillOf(kid, implicit, () =>
    resolveWeightFill(mc.component, values, drawn.tokens, drawn),
  );
  return {
    weight: share,
    ...(implicit ? { implicit: true as const } : {}),
    ...(fill.weightFill ? {} : { weightFill: false as const }),
    ...mainLimitsOf(limits),
    messages: fill.messages,
  };
}

/**
 * The axis the parent owns because the child is weighted or `fill-max`: the main axis of the child's `row`/`column`
 * slot. Like the axis that `align: stretch` stretches, the child's own `sizing` and the fit leave it alone.
 */
function weightedAxisOf(
  p: Project,
  catalog: ComponentCatalog,
  parent: Container | null,
  kid: Marking,
  anchor: InstanceAnchor | undefined,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): 'width' | 'height' | undefined {
  return weightedOf(p, catalog, parent, kid, anchor, people).axis;
}

/**
 * `weightedAxisOf` and whether the child takes only what it needs within its share there (`weightFill: false`): the
 * parent still owns the axis for Fit, but the sizing of a `px` or `hug` axis stays the child's own (decision 7 of #5622).
 */
function weightedOf(
  p: Project,
  catalog: ComponentCatalog,
  parent: Container | null,
  kid: Marking,
  anchor: InstanceAnchor | undefined,
  people?: PeopleLookup,
): { axis: 'width' | 'height' | undefined; takesOwn: boolean } {
  const layout = parent === null ? undefined : layoutOfKid(parent, kid.id);
  if (layout === undefined) return { axis: undefined, takesOwn: false };
  const asked = kidWeight(p, catalog, kid, layout, anchor, people);
  if (asked.weight === undefined && asked.fillMax !== true)
    return { axis: undefined, takesOwn: false };
  return { axis: mainAxisOf(layout), takesOwn: asked.weightFill === false };
}

/** The marking's own `align`, `justify` and `span` as the layout reads them (only the ones that are set). */
function ownLayoutOf(kid: Marking): Pick<LayoutChild, 'align' | 'justify' | 'span'> {
  return {
    ...(kid.align === undefined ? {} : { align: kid.align }),
    ...(kid.justify === undefined ? {} : { justify: kid.justify }),
    ...(kid.span === undefined ? {} : { span: kid.span }),
  };
}

/** The parent slot's `align: stretch` stretches the child on this axis (the cross axis of its layout). */
function stretchedBy(
  parent: Container | null,
  kidId: string,
  axis: 'width' | 'height',
  /** The marking's own `align` and `justify` (decision 18 of #5491): each overrides the slot's on its axis. */
  own: {
    readonly align?: string | undefined;
    readonly justify?: string | undefined;
  } = {},
): boolean {
  const layout = parent === null ? undefined : layoutOfKid(parent, kidId);
  if (layout === undefined) return false;
  const key = placingKey(layout, axis);
  return key !== undefined && (own[key] ?? layout[key]) === 'stretch';
}

/**
 * Which of the slot's `align`/`justify` places a child on this axis: the cross axis of a `row`/`column` (`align`),
 * `justify` on a grid's tracks' axis and `align` on its lines' axis (a scrolling grid's scroll axis is the child's
 * content), and in an aligned `none` `justify` on the width and `align` on the height. `undefined`: none (the main axis).
 */
function placingKey(
  layout: ResolvedSlotLayout,
  axis: 'width' | 'height',
): 'align' | 'justify' | undefined {
  if (layout.type === 'grid') {
    if (axis === scrollAxisOf(layout)) return undefined;
    return alongTracks(layout) === (axis === 'width') ? 'justify' : 'align';
  }
  if (layout.type === 'none') return axis === 'width' ? 'justify' : 'align';
  return axis === (layout.type === 'row' ? 'height' : 'width') ? 'align' : undefined;
}

/**
 * The slot sizes this axis of a `fill` child (decisions 4 to 6 of #3350): the cross axis of a `row`/`column` (the
 * main axis is the type's `size` or the `weight`'s share), both axes of a `grid` and of a `none`.
 */
function slotSizesAxis(layout: ResolvedSlotLayout | undefined, axis: AxisName): boolean {
  if (layout === undefined) return false;
  if (layout.type === 'row') return axis === 'height';
  if (layout.type === 'column') return axis === 'width';
  // A scrolling grid gives no extent on its scroll axis (the lines' axis): a `fill` there is its content.
  return axis !== scrollAxisOf(layout);
}

type AxisName = 'width' | 'height';

/** The axis a scrolling slot scrolls along, as `width`/`height` (`slotScrollAxis`). */
function scrollAxisOf(layout: ResolvedSlotLayout): AxisName | undefined {
  const axis = slotScrollAxis(layout);
  return axis === undefined ? undefined : axis === 'x' ? 'width' : 'height';
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** `inner` clamped inside `outer`. `push` pushes (and shrinks only if larger); `shrink` keeps x and y and cuts the excess. */
function clampRect(inner: Rect, outer: Rect, mode: 'push' | 'shrink'): Rect {
  if (mode === 'shrink') {
    const x = clamp(inner.x, outer.x, Math.max(outer.x, right(outer) - 1));
    const y = clamp(inner.y, outer.y, Math.max(outer.y, bottom(outer) - 1));
    return {
      x,
      y,
      width: Math.max(1, Math.min(right(inner), right(outer)) - x),
      height: Math.max(1, Math.min(bottom(inner), bottom(outer)) - y),
    };
  }
  const width = Math.min(inner.width, outer.width);
  const height = Math.min(inner.height, outer.height);
  return {
    x: clamp(inner.x, outer.x, right(outer) - width),
    y: clamp(inner.y, outer.y, bottom(outer) - height),
    width,
    height,
  };
}

/** What the children ask of a slot: their extent (a single line, or by the `available` main-axis space) plus the padding. */
function paddedContent(
  layout: ResolvedSlotLayout,
  children: Parameters<typeof contentExtent>[1],
  available: number | null,
): { width: number; height: number } {
  const extent = contentExtent(layout, children, available);
  const pad = layout.padding;
  return {
    width: extent.width + pad.left + pad.right,
    height: extent.height + pad.top + pad.bottom,
  };
}

/**
 * The `$anchor.*` of a marking of the arranged subtree as the drawing will read it, from the WORKING
 * rectangles (units, density 1: both are already in units); the target outside the subtree keeps its
 * stored `rect` (`fallback`, in units). `undefined` without an anchor or without the target
 * (decision 5 of #1893).
 */
function workingAnchor(
  marking: Marking,
  component: ComponentFile,
  rects: ReadonlyMap<string, Rect>,
  fallback: (id: string) => Rect | undefined,
  values: FieldValues | undefined,
  direction: ReadingDirection,
): InstanceAnchor | undefined {
  const { anchor } = marking;
  const rect = rects.get(marking.id);
  if (anchor == null || rect === undefined) return undefined;
  const anchorRect = rects.get(anchor.to) ?? fallback(anchor.to);
  if (anchorRect === undefined) return undefined;
  return instanceAnchorOf({
    rect,
    anchorRect,
    side: anchor.side,
    component,
    density: 1,
    direction,
    ...(values === undefined ? {} : { values }),
  });
}

/** Where a child of a plain `none` slot sits, from the slot box's top-left corner, in component units. */
export type NoneOffsets = ReadonlyMap<string, { readonly x: number; readonly y: number }>;

export interface ArrangeOptions extends SettleOptions {
  /**
   * The offsets a plain `none` slot keeps for its children (decision 16 of #3136), read from the project before
   * the operation (`layoutChanged`); without an entry a child keeps the offset it has now.
   */
  readonly noneOffsets?: NoneOffsets;
}

/** The box of a slot in an instance drawn at `rect`; `undefined` when the slot is not drawn. */
function slotOrigin(
  info: Container,
  rect: Rect,
  slotId: string,
  measure: TextMeasurer,
  anchor: InstanceAnchor | undefined,
): { x: number; y: number } | undefined {
  const { root } = instantiate(info.component, info.values, rect, {
    measure,
    idPrefix: info.id,
    ...drawOptions({ ...info, anchor }),
  });
  const box = slotBoxOfScene(root, slotId);
  return box === undefined ? undefined : { x: box.x, y: box.y };
}

/** The extent of the children of a plain `none` slot: each child's offset from the slot box plus its size. */
function noneContent(
  kids: readonly Marking[],
  offsetOf: (kid: Marking) => { x: number; y: number },
  rectOf: (kid: Marking) => Rect,
): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const kid of kids) {
    const offset = offsetOf(kid);
    const rect = rectOf(kid);
    width = Math.max(width, offset.x + rect.width);
    height = Math.max(height, offset.y + rect.height);
  }
  return { width, height };
}

/**
 * Lays out one materialized tree from its root (decision 9 of #3136): every member's rectangle is the size its
 * materialization gives (`sizing`: fixed, `$field`, `hug`, `fill`), and the children of each slot take the
 * positions the slot's layout gives (`row`, `column`, `grid` and aligned `none`, in the order of the siblings;
 * a plain `none` slot keeps each child's offset from the slot box). The root's top-left corner stays. From the
 * deepest to the shallowest, each member positions its children in the slot's box (the order is the array's, the
 * main-axis size stays except for the `hug` children, remeasured, `align: stretch` stretches the cross axis,
 * `justify` distributes) and sizes itself by its `sizing`, then the passes repeat until the sizes stabilize.
 * Moving a child takes its descendants along. At the end every marking is whole and inside the image (a box that
 * grows past the edge slides back, one larger than the image is cut), and an anchored marking whose size
 * changed is snapped to its anchor again. An empty `$field` axis first takes the current size into its field.
 * Settles at the end. Returns the same `Project` when nothing changes; a marking whose component the catalog
 * does not have is not laid out. A lock does not stop it (decision 18).
 */
export function arrangeMarking(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  measure: TextMeasurer,
  options?: ArrangeOptions,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ArrangeResult {
  // The layout measures an anchored marking with the anchor read at the rectangle it has, and the snap moves it
  // afterwards: another pass measures it where it now is, until the snap changes nothing (CL2, 4.8; at most
  // `MAX_SNAP_PASSES` passes, which a layout that does not settle would exhaust).
  let result = arrangeOnce(p, catalog, markingId, measure, options, people);
  const warnings = new Map(result.warnings.map((warning) => [warning.text, warning]));
  for (let pass = 1; result.snapped && pass < MAX_SNAP_PASSES; pass++) {
    result = arrangeOnce(result.project, catalog, markingId, measure, options, people);
    for (const warning of result.warnings) warnings.set(warning.text, warning);
  }
  return { project: result.project, warnings: [...warnings.values()] };
}

/** Passes of `arrangeMarking` that a snap to an anchor may ask for (the first lays out, the others measure again). */
const MAX_SNAP_PASSES = 4;

/** One layout pass; `snapped` says that an anchored marking was snapped to its anchor at the end of it. */
function arrangeOnce(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  measure: TextMeasurer,
  options?: ArrangeOptions,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ArrangeResult & { readonly snapped: boolean } {
  if (containerOf(p, catalog, markingId, measure, true, people) === null)
    return { project: p, warnings: [], snapped: false };
  const base = writeEmptySizeFields(p, catalog, treeMembers(p, markingId), people);
  p = base;
  const index = projectIndex(p);
  const rects = new Map<string, Rect>();
  const childrenOf = (id: string): readonly Marking[] => index.children.get(id) ?? [];

  // Subtree: top-down (the root first) and post-order (the deepest first).
  const topDownIds: string[] = [];
  const queue = [markingId];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    topDownIds.push(id);
    queue.push(...childrenOf(id).map((c) => c.id));
  }
  // The layout runs in component units (the density of the root's container: the subtree is all in
  // the same space) and goes back to image pixels before clamping to the image.
  const density = effectiveDensity(
    p,
    (index.markings.get(markingId) as Marking).containerId,
  );
  const originals = new Map<string, Rect>();
  for (const id of topDownIds) {
    const { rect } = index.markings.get(id) as Marking;
    originals.set(id, rect);
    rects.set(id, rectToUnits(rect, density));
  }
  const postOrder: string[] = [];
  const visit = (id: string) => {
    for (const child of childrenOf(id)) visit(child.id);
    postOrder.push(id);
  };
  visit(markingId);

  const containers = new Map<string, Container | null>();
  const containerAt = (id: string): Container | null => {
    if (!containers.has(id))
      containers.set(id, containerOf(p, catalog, id, measure, true, people));
    return containers.get(id) ?? null;
  };
  /** The anchor of a marking of the subtree, from the working rectangles (decision 5 of #1893). */
  const anchorOf = (id: string): InstanceAnchor | undefined => {
    const marking = index.markings.get(id) as Marking;
    // No anchor, nothing to resolve: its values are not computed (every size question of the pass asks here).
    const mc = marking.anchor == null ? null : markingComponent(p, catalog, id);
    return mc === null
      ? undefined
      : workingAnchor(
          marking,
          mc.component,
          rects,
          (to) => {
            const target = index.markings.get(to);
            return target === undefined ? undefined : rectToUnits(target.rect, density);
          },
          drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, undefined, {
            component: mc.component,
          }).values,
          effectiveDirection(p, (index.markings.get(id) as Marking).containerId),
        );
  };
  const labelOf = (id: string): string => {
    const marking = index.markings.get(id) as Marking;
    return marking.name ?? markingComponent(p, catalog, id)?.type.name ?? marking.id;
  };

  const translate = (id: string, dx: number, dy: number) => {
    if (dx === 0 && dy === 0) return;
    for (const child of childrenOf(id)) {
      const r = rects.get(child.id) as Rect;
      rects.set(child.id, { ...r, x: r.x + dx, y: r.y + dy });
      translate(child.id, dx, dy);
    }
  };

  /**
   * The parent owns this component's axis: its `stretch` stretches it, the slot sizes its `fill` axis, or the
   * component is weighted and the axis is the main one of the parent's slot (each outweighs the component's own
   * `hug`).
   */
  const stretchedByParent = (id: string, axis: AxisName): boolean => {
    const marking = index.markings.get(id) as Marking;
    const parent = marking.parentId === null ? null : containerAt(marking.parentId);
    if (
      stretchedBy(parent, id, axis, marking) ||
      slotFills(id, axis) ||
      slotImposes(id, axis)
    )
      return true;
    const weighted = weightedOf(p, catalog, parent, marking, anchorOf(id), people);
    // A `weightFill: false` child sizes its own `px`/`hug` main axis (a `fill` one counts as its content measure).
    return weighted.axis === axis && !(weighted.takesOwn && !fillsAxis(id, axis));
  };

  /** The layout of the slot that holds the marking, if its parent is laid out. */
  const slotLayoutOf = (id: string): ResolvedSlotLayout | undefined => {
    const { parentId } = index.markings.get(id) as Marking;
    const parent = parentId === null ? null : containerAt(parentId);
    return parent === null ? undefined : layoutOfKid(parent, id);
  };

  /** The marking's `sizing` is `fill` on this axis (as its own component and values read it). */
  const fillsAxis = (id: string, axis: AxisName): boolean => {
    const info = containerAt(id);
    if (info === null) return false;
    const resolved = resolveSizing(
      info.component,
      info.values,
      info.tokens,
      drawOptions({ ...info, anchor: anchorOf(id) }),
    );
    return resolved[axis].spec === 'fill';
  };

  /** The parent's slot sizes this axis of the marking: it is `fill` and the layout hands the share to the slot. */
  const slotFills = (id: string, axis: AxisName): boolean =>
    slotSizesAxis(slotLayoutOf(id), axis) && fillsAxis(id, axis);

  /**
   * The parent's slot imposes this axis through its `itemSize` (decision 26 of #5128): the main axis of the slot. A
   * `"fill"` in a slot that is `hug` on the main axis has no extent to give, so the child keeps its own size there.
   */
  const slotImposes = (id: string, axis: AxisName): boolean => {
    const layout = slotLayoutOf(id);
    if (layout?.itemSize === undefined || mainAxisOf(layout) !== axis) return false;
    if (layout.itemSize !== 'fill') return true;
    const { parentId } = index.markings.get(id) as Marking;
    return !hugsAxis(parentId as string, axis);
  };

  /** The parent's slot scrolls on this axis and the marking is `fill` there: its size is its content (decision 22). */
  const scrollFills = (id: string, axis: AxisName): boolean => {
    const layout = slotLayoutOf(id);
    return (
      layout?.scroll === true &&
      scrollAxisOf(layout) === axis &&
      !slotImposes(id, axis) &&
      fillsAxis(id, axis)
    );
  };

  /** The marking's `sizing` is `hug` on this axis (as its own component and values read it). */
  const hugsAxis = (id: string, axis: AxisName): boolean => {
    const info = containerAt(id);
    if (info === null) return false;
    const resolved = resolveSizing(
      info.component,
      info.values,
      info.tokens,
      drawOptions({ ...info, anchor: anchorOf(id) }),
    );
    return resolved[axis].spec === 'hug' && !stretchedByParent(id, axis);
  };

  /** The main axis of the parent's `row`/`column` slot (where a `fill` axis is the type's `size`). */
  const slotMainOf = (id: string): AxisName | undefined => {
    const layout = slotLayoutOf(id);
    return layout === undefined ? undefined : mainAxisOf(layout);
  };

  /** The marking sits in a slot of a laid-out parent: the slot owns the room a `fill` axis could take. */
  const inSlot = (id: string): boolean => {
    const { parentId } = index.markings.get(id) as Marking;
    return parentId !== null && containerAt(parentId) !== null;
  };

  /** The image of the marking's container, in component units (`undefined` on the canvas). */
  const imageUnits = (id: string): Rect | undefined => {
    const { containerId } = index.markings.get(id) as Marking;
    const container =
      containerId === null ? undefined : index.containers.get(containerId);
    return container === undefined
      ? undefined
      : rectToUnits(imagePixelRect(container), density);
  };

  /** The room a `fill` axis takes outside a slot (decision 13): the parent's box, the image, or the canvas `size`. */
  const roomOf = (
    id: string,
    component: ComponentFile,
  ): Partial<Record<'width' | 'height', number>> => {
    if (inSlot(id)) return {};
    const marking = index.markings.get(id) as Marking;
    const { x, y } = rects.get(id) as Rect;
    const parent =
      marking.parentId === null ? undefined : index.markings.get(marking.parentId);
    const bounds =
      parent === undefined ? imageUnits(id) : rectToUnits(parent.rect, density);
    const canvasSize = (axis: 'width' | 'height'): number | undefined =>
      typeof component.size[axis] === 'number'
        ? (component.size[axis] as number)
        : undefined;
    const out: Partial<Record<'width' | 'height', number>> = {};
    const width = fillOutsideSlot(x, bounds && right(bounds), canvasSize('width'));
    const height = fillOutsideSlot(y, bounds && bottom(bounds), canvasSize('height'));
    if (width !== undefined) out.width = width;
    if (height !== undefined) out.height = height;
    return out;
  };

  /**
   * The right edge of the slot box a width-limited `hug` parent gave each of its kids in its last pass: the room that
   * limits the kid's `hug` width in the next one (decision 15 of #5128). It stays for the rest of the passes (a
   * parent that fits after its kids shrank would otherwise let them grow back); a kid of any other parent has no entry.
   */
  const roomRight = new Map<string, number>();
  /**
   * The space the parent's slot passed each kid in its last pass (the rule, item 1 of #5491, decision 21): what limits
   * the kid's px and its `hug` measure in the next one. Like `roomRight` it stays for the rest of the passes.
   */
  const passed = new Map<string, PassedSpace>();
  /**
   * The narrowest width of each `hug` marking whose `fill` children can shrink (its children at their floors): what a
   * parent that counts it as a child cannot shrink it under, instead of the one-line width it has now.
   */
  const leastWidths = new Map<string, number>();

  /**
   * The room to the image's right edge (or, in a slot, to the right edge of the box a limited `hug` parent gave it),
   * which limits a `hug` width (decisions 14 and 15 of #5128).
   */
  const edgeOf = (id: string): number | undefined => {
    const at = (rects.get(id) as Rect).x;
    if (inSlot(id)) {
      const edge = roomRight.get(id);
      const space = passed.get(id)?.width;
      const limits = [edge === undefined ? undefined : edge - at, space].filter(
        (v): v is number => v !== undefined,
      );
      return limits.length === 0 ? undefined : Math.min(...limits);
    }
    const image = imageUnits(id);
    return image === undefined ? undefined : right(image) - at;
  };

  // By text, so the same warning is not repeated across passes. The ones that depend only on the project come first.
  const fixed = topDownIds.flatMap((id) => sizeFieldWarnings(p, catalog, id, people));
  let warnings = new Map<string, ModelMessage>();
  const warn = (message: ModelMessage): void => {
    warnings.set(message.text, message);
  };

  /** The slot contents each arranged marking measured (post-order: a child's are there when its parent lays out). */
  const slotContents = new Map<
    string,
    ReadonlyMap<string, { width: number; height: number }>
  >();

  /**
   * The marking's own content measure on one axis, as if it `hug`ged there (`fitComponentSize` with that axis
   * `auto`, decisions 3 and 9 of #3350): what a `hug` parent counts for a child whose axis the slot sizes.
   */
  const contentMeasure = (id: string, axis: AxisName): number => {
    const info = containerAt(id);
    const rect = rects.get(id) as Rect;
    if (info === null) return rect[axis];
    const content = slotContents.get(id);
    const fitted = fitComponentSize(
      info.component,
      info.values,
      {
        measure,
        ...(content === undefined ? {} : { slotContent: content }),
        ...drawOptions({ ...info, anchor: anchorOf(id) }),
      },
      {
        base: { width: rect.width, height: rect.height },
        auto: { width: axis === 'width', height: axis === 'height' },
      },
    );
    return fitted?.[axis] ?? rect[axis];
  };

  /** The floor and the cap of a `fill` axis (decision 7): the component's `min`, the root's `max`, one image pixel. */
  const limitsOf = (id: string, axis: AxisName): FillLimits => {
    const info = containerAt(id);
    const least = MIN_STORED_MARKING_SIZE / density;
    if (info === null) return { min: least, max: Infinity };
    const limits = resolveWeightLimits(
      info.component,
      info.values,
      axis,
      info.tokens,
      drawOptions({ ...info, anchor: anchorOf(id) }),
    );
    return { min: Math.max(limits.min, least), max: limits.max };
  };

  /**
   * What a child asks of its slot: its box, with an axis the slot sizes (`fill`, or stretched by `align`) counted by
   * the child's own content measure, never by its current rectangle (decision 3), and the limits of its `fill` axes.
   */
  const askedBy = (
    kid: Marking,
  ): { box: Rect; floor: Rect; fill: LayoutChild['fill'] } => {
    const rect = rects.get(kid.id) as Rect;
    const parent = kid.parentId === null ? null : containerAt(kid.parentId);
    const shared = {
      width: slotFills(kid.id, 'width'),
      height: slotFills(kid.id, 'height'),
    };
    // On a scrolling slot's scroll axis a `fill` child is its content (decision 22 of #5441), as `hug`.
    const scrolled = (axis: AxisName): boolean => scrollFills(kid.id, axis);
    const measured = (axis: AxisName): number =>
      shared[axis] || scrolled(axis) || stretchedBy(parent, kid.id, axis, kid)
        ? contentMeasure(kid.id, axis)
        : rect[axis];
    const fill = {
      ...(shared.width ? { width: limitsOf(kid.id, 'width') } : {}),
      ...(shared.height ? { height: limitsOf(kid.id, 'height') } : {}),
    };
    // What the child cannot go below on an axis the slot sizes: the slot shrinks it to this, so a long content
    // measure is no overflow.
    const floored = (axis: AxisName): number =>
      fill[axis] !== undefined
        ? fill[axis].min
        : scrolled(axis)
          ? measured(axis)
          : stretchedBy(parent, kid.id, axis, kid)
            ? MIN_STORED_MARKING_SIZE / density
            : axis === 'width'
              ? Math.min(rect.width, leastWidths.get(kid.id) ?? rect.width)
              : rect[axis];
    return {
      box: { ...rect, width: measured('width'), height: measured('height') },
      floor: { ...rect, width: floored('width'), height: floored('height') },
      fill: shared.width || shared.height ? fill : undefined,
    };
  };

  /** The first baseline of a child's drawing (the slot's `align: "baseline"`). */
  const baselineOf = (kid: Marking): number | undefined => {
    const mc = markingComponent(p, catalog, kid.id);
    if (mc === null) return undefined;
    const values = drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
      component: mc.component,
      slotOffers: markingSlotOffers(p, catalog, kid.id, mc, people),
    }).values;
    const drawn = {
      ...componentForDrawing(p, mc.component, kid.containerId, mc.specId, mc.annotation),
      anchor: anchorOf(kid.id),
    };
    return instantiate(drawn.component, values, rects.get(kid.id) as Rect, {
      measure,
      idPrefix: kid.id,
      ...drawOptions(drawn),
    }).firstBaseline;
  };

  /** What the children of one slot ask of it: their boxes (and baselines) and the size of the content. */
  interface SlotWork {
    readonly slot: ContainerSlot;
    readonly children: readonly LayoutChild[];
    content: { width: number; height: number };
    /** The content with each axis the slot sizes at its floor: what the slot's children cannot shrink below. */
    readonly floor: { width: number; height: number };
  }

  /**
   * Decision 28 of #5491: a `fill-max` main axis asks the slot for its content measure (a `hug` slot counts it so), can
   * shrink to its floor, and is capped by the root's `max`; the slot passes it the space left in order.
   */
  const maxedAsk = (
    kid: Marking,
    asked: { box: Rect; floor: Rect },
    fillMax: boolean,
    main: AxisName | undefined,
  ): { box: Rect; floor: Rect; maxMain?: number } => {
    if (!fillMax || main === undefined) return asked;
    const limits = limitsOf(kid.id, main);
    return {
      box: { ...asked.box, [main]: contentMeasure(kid.id, main) },
      floor: { ...asked.floor, [main]: limits.min },
      ...(Number.isFinite(limits.max) ? { maxMain: limits.max } : {}),
    };
  };

  /**
   * What a `weightFill: false` child needs on the main axis (decision 7 of #5622): its own size, or, on a `fill` axis (which
   * counts as `hug` there), its content measure, between its floor and its ceiling.
   */
  const ownMainOf = (kid: Marking, box: Rect, main: AxisName): number =>
    fillsAxis(kid.id, main)
      ? boundedShare(contentMeasure(kid.id, main), limitsOf(kid.id, main))
      : box[main];

  /**
   * A `hug` main axis counts a `weightFill: false` child by its share of the space the marking was passed (decision 8 of
   * #5622; no space passed: its own size). `passed` is last pass's space, so the first pass counts the own size.
   */
  const settledInHug = (
    layout: ResolvedSlotLayout,
    children: readonly LayoutChild[],
    owner: string,
  ): readonly LayoutChild[] => {
    const main = mainAxisOf(layout);
    if (main === undefined || !children.some((c) => c.weightFill === false))
      return children;
    if (!hugsAxis(owner, main)) return children;
    const given = passed.get(owner)?.[main];
    const { padding } = layout;
    const inset =
      main === 'width' ? padding.left + padding.right : padding.top + padding.bottom;
    const space = given === undefined ? Infinity : Math.max(0, given - inset);
    return settleOwnChildren(layout, children, space);
  };

  const workOf = (slot: ContainerSlot, owner: string): SlotWork => {
    const { layout, kids } = slot;
    const baselines =
      layout.align === 'baseline' ? kids.map((kid) => baselineOf(kid)) : [];
    const floors: Rect[] = [];
    const children: LayoutChild[] = kids.map((kid, i) => {
      const { messages, implicit, ...weighted } = kidWeight(
        p,
        catalog,
        kid,
        layout,
        anchorOf(kid.id),
        people,
      );
      messages.forEach(warn);
      const asked = askedBy(kid);
      const { fill } = asked;
      const main = weightAxisOf(layout);
      const { box, floor, maxMain } = maxedAsk(
        kid,
        asked,
        weighted.fillMax === true,
        main,
      );
      floors.push(floor);
      // Decision 12 of #5511: a `fill` main axis with no root `weight` asks the slot for its content measure.
      const contentMain =
        implicit === true && main !== undefined
          ? contentMeasure(kid.id, main)
          : undefined;
      return {
        box,
        // A child with its own `align` leaves the slot's baseline alignment.
        baseline: kid.align === undefined ? baselines[i] : undefined,
        ...ownLayoutOf(kid),
        ...weighted,
        ...(weighted.weightFill === false && main !== undefined
          ? { ownMain: ownMainOf(kid, asked.box, main) }
          : {}),
        ...(maxMain === undefined ? {} : { maxMain }),
        ...(contentMain === undefined ? {} : { contentMain }),
        fill,
      };
    });
    // The slot's floor counts the floors, not what the `fill` children ask: `contentMain` is dropped here.
    const floored = children.map((child, i) => ({
      ...child,
      contentMain: undefined,
      box: floors[i] as Rect,
    }));
    const settled = settledInHug(layout, children, owner);
    return {
      slot,
      children: settled,
      content: paddedContent(layout, settled, null),
      floor: paddedContent(layout, floored, null),
    };
  };

  /** Moves a child to `target` (and its descendants with it). */
  const place = (kid: Marking, target: Rect): void => {
    const before = rects.get(kid.id) as Rect;
    if (sameRect(before, target)) return;
    rects.set(kid.id, target);
    translate(kid.id, target.x - before.x, target.y - before.y);
  };

  /**
   * Whether the child asks for more than `least` on the axis (decision 11 of #5702). Its `box` is not enough: a child
   * an earlier pass squeezed to one pixel has that as its rectangle, so its declared size (or, for `hug` and the
   * intrinsic sizes, its content) still counts.
   */
  const asksSpace = (kid: Marking, box: Rect, axis: AxisName, least: number): boolean => {
    if (box[axis] > least + 1e-6) return true;
    const info = containerAt(kid.id);
    if (info === null) return false;
    const drawn = drawOptions({ ...info, anchor: anchorOf(kid.id) });
    const { spec } = resolveSizing(info.component, info.values, info.tokens, drawn)[axis];
    if (typeof spec === 'number') return spec > least + 1e-6;
    // `hug` and the intrinsic sizes ask for their content; an empty one measures the smallest stored size, in units.
    return (
      spec !== 'fill' && contentMeasure(kid.id, axis) > MIN_STORED_MARKING_SIZE + 1e-6
    );
  };

  /**
   * Decision 7 of #5491: a child the space ran out before gets one image pixel and a warning, never a block. One that
   * asks for no more than that pixel on the axis needs no space, so it gets no warning (decision 11 of #5702).
   */
  const warnNoSpace = (
    kids: readonly Marking[],
    spaces: readonly PassedSpace[],
    children: readonly LayoutChild[],
    least: number,
  ): void => {
    kids.forEach((kid, i) => {
      const space = spaces[i];
      if (space === undefined) return;
      const { box } = children[i] as LayoutChild;
      const none = (['width', 'height'] as const).some((axis) => {
        const v = space[axis];
        return v !== undefined && v <= least + 1e-6 && asksSpace(kid, box, axis, least);
      });
      if (!none) return;
      const label = labelOf(kid.id);
      warn(modelMessage('arrange.noSpace', { label }, `no space left for ${label}`));
    });
  };

  const arrangeOne = (id: string) => {
    const info = containerAt(id);
    if (info === null) return;
    const { component, values } = info;
    // What the children ask of each slot (the component's `hug`): a single line, or, with `wrap`, the
    // lines by the main-axis space the slot has (the drawing with the single-line request gives the space).
    const work = info.slots
      .filter((slot) => !isPlainNone(slot.layout))
      .map((slot) => workOf(slot, id));
    const plain = info.slots.filter((slot) => isPlainNone(slot.layout));
    const contents = new Map(work.map((w) => [w.slot.id, w.content]));
    slotContents.set(id, contents);
    // A plain `none` slot keeps each child's offset from the slot box (decision 16): what it asks is the
    // extent of the children from that corner.
    const origins = new Map<string, { x: number; y: number }>();
    for (const slot of plain) {
      const origin = slotOrigin(
        info,
        rects.get(id) as Rect,
        slot.id,
        measure,
        anchorOf(id),
      );
      if (origin !== undefined) origins.set(slot.id, origin);
    }
    const offsetOf =
      (slot: ContainerSlot) =>
      (kid: Marking): { x: number; y: number } => {
        const given = options?.noneOffsets?.get(kid.id);
        if (given !== undefined) return given;
        const origin = origins.get(slot.id) ?? { x: 0, y: 0 };
        const at = rects.get(kid.id) as Rect;
        return { x: at.x - origin.x, y: at.y - origin.y };
      };
    // An axis the child's own `align`/`justify` places has no offset to keep (decision 20 of #5491).
    const contentOffsetOf =
      (slot: ContainerSlot) =>
      (kid: Marking): { x: number; y: number } => {
        const { x, y } = offsetOf(slot)(kid);
        return {
          x: kid.justify === undefined ? x : 0,
          y: kid.align === undefined ? y : 0,
        };
      };
    for (const slot of plain) {
      contents.set(
        slot.id,
        noneContent(slot.kids, contentOffsetOf(slot), (kid) => askedBy(kid).box),
      );
    }
    // The marking's own anchor, at its working rectangle at the moment of each use (the size moves it).
    const drawnNow = () => ({ ...info, anchor: anchorOf(id) });
    const slotOptions = (): InstantiateOptions => ({
      measure,
      idPrefix: id,
      slotContent: contents,
      ...drawOptions(drawnNow()),
    });
    if (work.some((w) => needsAvailable(w.slot.layout))) {
      const { root, messages } = instantiate(
        component,
        values,
        rects.get(id) as Rect,
        slotOptions(),
      );
      messages.forEach(warn);
      for (const w of work) {
        const probe = needsAvailable(w.slot.layout)
          ? slotBoxOfScene(root, w.slot.id)
          : undefined;
        if (probe === undefined) continue;
        const { padding } = w.slot.layout;
        const available = alongTracks(w.slot.layout)
          ? probe.width - padding.left - padding.right
          : probe.height - padding.top - padding.bottom;
        w.content = paddedContent(w.slot.layout, w.children, Math.max(0, available));
        contents.set(w.slot.id, w.content);
      }
    }

    // The size of the marking: its `sizing` (decision 1), with the floors and the room of decisions 11 to 14.
    const edge = edgeOf(id);
    const owned = {
      width: stretchedByParent(id, 'width'),
      height: stretchedByParent(id, 'height'),
    };
    const room = roomOf(id, component);
    const sizeWith = (
      slotContent: typeof contents,
      limit: number | undefined,
    ): NodeSize =>
      sizeNode({
        component,
        values,
        options: { measure, slotContent, ...drawOptions(drawnNow()) },
        rect: rects.get(id) as Rect,
        owned,
        room,
        slotMain: slotMainOf(id),
        edge: limit,
        space: passed.get(id),
        least: MIN_STORED_MARKING_SIZE / density,
      });
    /** The width of a `hug` marking with its children at their floors (only when some of them can shrink). */
    const leastWidth = (now: NodeSize): number | undefined => {
      const shrinks = work.some((w) => w.floor.width < w.content.width);
      if (!now.hugW || !shrinks) {
        leastWidths.delete(id);
        return undefined;
      }
      const floors = new Map(contents);
      for (const w of work) floors.set(w.slot.id, w.floor);
      const least = sizeWith(floors, undefined).rect.width;
      leastWidths.set(id, least);
      return least;
    };
    /**
     * A `hug` width wider than the room to `edge` (its `fill` children asked for their one-line width) is cut to the
     * room, never below what its children cannot shrink under (their floors): they then get the narrower width and are
     * measured again at it (decision 15 of #5128).
     */
    const first = sizeWith(contents, edge);
    const least = leastWidth(first);
    const limit =
      edge === undefined || least === undefined || first.rect.width <= edge + 0.5
        ? undefined
        : Math.min(first.rect.width, Math.max(edge, least));
    const sized: NodeSize =
      limit === undefined ? first : { ...first, rect: { ...first.rect, width: limit } };
    sized.messages.forEach(warn);
    const rect = sized.rect;
    rects.set(id, rect);
    if (info.slots.length === 0) {
      // No slot to place: the drawing is still the one that knows an unknown icon (decision 21 of #4002).
      instantiate(component, values, rect, slotOptions()).messages.forEach(warn);
      return;
    }

    const { root, messages } = instantiate(component, values, rect, slotOptions());
    messages.forEach(warn);
    for (const w of work) {
      const box = slotBoxOfScene(root, w.slot.id);
      if (box === undefined) continue;
      // A wrapped slot's content is already bounded by its line; otherwise the slot-sized axes count at their floors.
      const held = needsAvailable(w.slot.layout) ? w.content : w.floor;
      // An `itemSize` slot is meant to overflow its main axis (a pager, cut by `clip`); a `"fill"` in a `hug` slot has
      // no extent to give: each child keeps its own size, with a warning.
      const { itemSize } = w.slot.layout;
      const mainHug = w.slot.layout.type === 'row' ? sized.hugW : sized.hugH;
      const hugFill = itemSize === 'fill' && mainHug;
      if (hugFill)
        warn(templateMessage('engine.itemSizeFillInHug', { path: info.label }));
      // A scrolling slot passes its box on the scroll axis on purpose (decision 22 of #5441).
      const scrollAxis =
        w.slot.layout.scroll === true ? scrollAxisOf(w.slot.layout) : undefined;
      const overflowW =
        scrollAxis === 'width' ||
        (w.slot.layout.type === 'row' && itemSize !== undefined && !hugFill);
      const overflowH =
        scrollAxis === 'height' ||
        (w.slot.layout.type === 'column' && itemSize !== undefined && !hugFill);
      if (
        (!sized.hugW && !overflowW && held.width > box.width + 0.5) ||
        (!sized.hugH && !overflowH && held.height > box.height + 0.5)
      ) {
        warn(
          modelMessage(
            'arrange.overflow',
            { label: info.label },
            `${info.label}: content is larger than the container`,
          ),
        );
      }
      // A `hug` axis is its children's result: only the other axes limit them (the marking's own space bounds the hug).
      const limited = { width: !sized.hugW, height: !sized.hugH };
      const laidOut = { ...w.slot.layout, grain: 1 / density };
      const targets = layoutChildren(
        box,
        laidOut,
        w.children,
        info.direction,
        mainHug,
        limited,
      );
      const spaces = passedSpaces(box, laidOut, w.children, limited);
      warnNoSpace(w.slot.kids, spaces, w.children, 1 / density);
      w.slot.kids.forEach((kid, i) => {
        const space = spaces[i];
        if (space !== undefined) passed.set(kid.id, space);
        place(kid, targets[i] as Rect);
        if (limit !== undefined) roomRight.set(kid.id, box.x + box.width);
      });
    }
    for (const slot of plain) {
      const box = slotBoxOfScene(root, slot.id);
      if (box === undefined) continue;
      const offset = offsetOf(slot);
      for (const kid of slot.kids) {
        const { x, y } = offset(kid);
        const rect = rects.get(kid.id) as Rect;
        // One axis: a `fill` axis takes the room from the child's offset to the slot box's far edge (decision 6 of
        // #3350); the child's own `align`/`justify` places it in the slot box on that axis (decision 20 of #5491);
        // otherwise it keeps its offset.
        const along = (
          axis: AxisName,
          own: Marking['align'],
          from: number,
          extent: number,
        ): { pos: number; size: number } => {
          const start = own === undefined ? from : 0;
          if (slotFills(kid.id, axis))
            return {
              pos: start,
              size: boundedShare(Math.max(0, extent - start), limitsOf(kid.id, axis)),
            };
          if (own === undefined) return { pos: from, size: rect[axis] };
          const placed = alignInCell(own, extent, rect[axis]);
          // Whole image pixels, as the other layouts' `roundedBox` (a centered child can land on a half).
          const snap = (v: number): number => Math.round(v * density) / density;
          return { pos: snap(placed.pos), size: snap(placed.size) };
        };
        const across = along('width', kid.justify, x, box.width);
        const down = along('height', kid.align, y, box.height);
        place(kid, {
          ...rect,
          width: across.size,
          height: down.size,
          x: box.x + across.pos,
          y: box.y + down.pos,
        });
      }
    }
  };

  const snapshot = () => postOrder.map((id) => rects.get(id) as Rect);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const before = snapshot();
    warnings = new Map(fixed.map((message) => [message.text, message]));
    for (const id of postOrder) arrangeOne(id);
    const after = snapshot();
    if (after.every((r, i) => sameRect(r, before[i] as Rect))) break;
  }

  for (const id of topDownIds) {
    rects.set(
      id,
      rectFromUnits(rects.get(id) as Rect, originals.get(id) as Rect, density),
    );
  }

  // Invariants: whole numbers and inside the image. The root slides back when its growth went past the
  // edge (one larger than the image is cut there); the others are pushed inside and only shrink if they
  // are larger than the image. The parent's rectangle does not limit a child (the stored structure,
  // decision 11 of #3087): a child the layout puts past its slot's edge stays there, drawn cut by the
  // slot's `clip`. A canvas marking has no image: nothing limits it.
  for (const id of topDownIds) {
    const marking = index.markings.get(id) as Marking;
    const rect = rects.get(id) as Rect;
    if (marking.containerId === null) continue;
    const container = index.containers.get(marking.containerId);
    const outer = imagePixelRect(container ?? { width: 0, height: 0 });
    const where = container?.name ?? marking.containerId;
    // A laid-out child stays where the layout put it, past the container's edge (the edge rule, D1).
    if (id !== markingId && mayLieOutside(p, marking)) continue;
    const fixed =
      id === markingId ? slideRect(rect, outer) : clampRect(rect, outer, 'push');
    if (sameRect(rect, fixed)) continue;
    rects.set(id, fixed);
    translate(id, fixed.x - rect.x, fixed.y - rect.y);
    warn(outsideWarning(labelOf(id), where));
  }

  const changed = topDownIds.filter(
    (id) => !sameRect(rects.get(id) as Rect, (index.markings.get(id) as Marking).rect),
  );
  if (changed.length === 0)
    return { project: p, warnings: [...warnings.values()], snapped: false };
  const next = new Set(changed);
  const laid = settleFrom(
    p,
    {
      ...p,
      markings: p.markings.map((m) =>
        next.has(m.id) ? { ...m, rect: rects.get(m.id) as Rect } : m,
      ),
    },
    options,
  );
  const snapped = snapAnchored(laid, catalog, changed, index.markings, options);
  return {
    project: snapped,
    warnings: [...warnings.values()],
    snapped: snapped !== laid,
  };
}

/**
 * An anchored marking whose size the layout changed is snapped to its anchor again, in the same pass, with its
 * side, alignment and offset (and the component's defaults); its followers move with it (decision 17 of #3136).
 * So is a marking anchored to one the layout changed (its target grew or moved by the layout, CL1 P1): it follows.
 */
function snapAnchored(
  laid: Project,
  catalog: ComponentCatalog,
  changed: readonly string[],
  was: ReadonlyMap<string, Marking>,
  options: SettleOptions | undefined,
): Project {
  let project = laid;
  const snap = (id: string): void => {
    try {
      project = snapToAnchor(project, id, {
        ...options,
        defaults: markingAnchorDefaults(project, catalog),
      }).project;
    } catch (error) {
      // An anchor that cannot be followed (the target is gone) leaves the marking where the layout put it.
      if (!(error instanceof ModelError)) throw error;
    }
  };
  for (const id of changed) {
    if (resizedAnchored(projectIndex(project).markings.get(id), was.get(id))) snap(id);
  }
  for (const id of changed) {
    for (const follower of projectIndex(project).anchoredBy.get(id) ?? []) {
      if (!changed.includes(follower.id)) snap(follower.id);
    }
  }
  return project;
}

/** Is `now` an anchored marking whose size differs from `old` (the layout resized it)? */
function resizedAnchored(now: Marking | undefined, old: Marking | undefined): boolean {
  if (now?.anchor == null || old === undefined) return false;
  return now.rect.width !== old.rect.width || now.rect.height !== old.rect.height;
}

/** `rect` slid back inside `outer` when its growth went past the far edge; one larger than `outer` is cut at it. */
function slideRect(rect: Rect, outer: Rect): Rect {
  const across = slideInto(rect.x, rect.width, outer.x, right(outer));
  const down = slideInto(rect.y, rect.height, outer.y, bottom(outer));
  return {
    x: Math.max(across.start, outer.x),
    y: Math.max(down.start, outer.y),
    width: Math.max(1, across.size),
    height: Math.max(1, down.size),
  };
}

/**
 * The offsets the plain `none` slots of the trees keep for their children (decision 16 of #3136): for each child
 * that has the same stored parent and the same rectangle in `after`, its rectangle minus the slot box's top-left corner, as the slot
 * is drawn in `before`, in component units. `layoutChanged` hands them to the layout of `after`.
 */
export function plainNoneOffsets(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  roots: readonly string[],
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): NoneOffsets {
  const out = new Map<string, { x: number; y: number }>();
  for (const root of roots)
    for (const id of treeMembers(before, root))
      collectNoneOffsets(before, after, catalog, measure, id, out, people);
  return out;
}

/** The plain `none` slots of marking `id`: the offset of each child that kept its parent and its rectangle. */
function collectNoneOffsets(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  id: string,
  out: Map<string, { x: number; y: number }>,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): void {
  const marking = projectIndex(before).markings.get(id);
  const info = containerOf(before, catalog, id, measure, true, people);
  if (info === null || marking === undefined) return;
  const now = projectIndex(after).markings;
  const density = effectiveDensity(before, marking.containerId);
  const rect = rectToUnits(marking.rect, density);
  const anchor = measuringAnchor(before, marking, info.component);
  for (const slot of info.slots.filter((s) => isPlainNone(s.layout))) {
    const origin = slotOrigin(info, rect, slot.id, measure, anchor);
    if (origin === undefined) continue;
    for (const kid of slot.kids) {
      const next = now.get(kid.id);
      // A child whose rectangle changed (a move) keeps the place it was given: the layout reads it from `after`.
      if (next?.parentId !== id || next.rect !== kid.rect) continue;
      const at = rectToUnits(kid.rect, density);
      out.set(kid.id, { x: at.x - origin.x, y: at.y - origin.y });
    }
  }
}

/** What fitting to the content needs from a component marking with no children in the slot. */
interface FitTarget {
  readonly marking: Marking;
  readonly component: ComponentFile;
  readonly tokens: ResolvedTokens | undefined;
  readonly tokenNamed?: NamedTokenLookup | undefined;
  readonly direction: ReadingDirection;
  /** The container's `$container.*` context, when the component reads it. */
  readonly container: InstanceContainer | undefined;
  readonly style: InstanceStyle | undefined;
  readonly icons: IconSet | undefined;
  /** The marking's anchor as the drawing reads it (`$anchor.*`); `undefined` with no anchor. */
  readonly anchor: InstanceAnchor | undefined;
  readonly values: FieldValues;
  readonly parent: Container | null;
}

/**
 * The marking is of a component whose evaluated `sizing` depends on the content (`hug` or px by
 * expression) on one of the axes and which is not a component with a slot with children (that one
 * is arranged: `arrangeMarking` already fits its `hug`). `null` when it is not.
 */
function fitTargetOf(
  p: Project,
  catalog: ComponentCatalog,
  marking: Marking,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): FitTarget | null {
  if (containerOf(p, catalog, marking.id, approximateMeasurer, false, people) !== null)
    return null;
  const mc = markingComponent(p, catalog, marking.id);
  if (mc === null) return null;
  // Children in a slot without a `row`/`column` layout do not fit either: measuring without them
  // would shrink the component and the settle would take the children out of it.
  const hasKids = (projectIndex(p).children.get(marking.id)?.length ?? 0) > 0;
  if (hasKids && componentSlots(mc.component).length > 0) return null;
  const values = drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
    component: mc.component,
    slotOffers: markingSlotOffers(p, catalog, marking.id, mc, people),
  }).values;
  const drawn = componentForDrawing(
    p,
    mc.component,
    marking.containerId,
    mc.specId,
    mc.annotation,
  );
  const anchor = measuringAnchor(p, marking, mc.component);
  const followed = followedAxes(
    resolveSizing(mc.component, values, drawn.tokens, {
      anchor,
      direction: drawn.direction,
      container: drawn.container,
    }),
  );
  if (!followed.width && !followed.height) return null;
  return {
    marking,
    component: drawn.component,
    tokens: drawn.tokens,
    tokenNamed: drawn.tokenNamed,
    direction: drawn.direction,
    container: drawn.container,
    style: drawn.style,
    icons: drawn.icons,
    anchor,
    values,
    parent:
      marking.parentId === null
        ? null
        : containerOf(p, catalog, marking.parentId, approximateMeasurer, false, people),
  };
}

function optionalMaxWidth(value: number | undefined): { maxWidth?: number } {
  return value === undefined || value < MIN_STORED_MARKING_SIZE
    ? {}
    : { maxWidth: value };
}

/** The width left from position `x` to the container image's edge; on the canvas there is no limit. */
function widthToImageEdge(p: Project, marking: Marking): number | undefined {
  if (marking.containerId === null) return undefined;
  const container = projectIndex(p).containers.get(marking.containerId);
  return container === undefined
    ? undefined
    : right(imagePixelRect(container)) - marking.rect.x;
}

/**
 * One axis of a fitted box inside the image's span: a box that fits the image slides back from the edge
 * (the content stays whole); only one larger than the image keeps its start and is cut at the edge.
 */
function slideInto(
  start: number,
  size: number,
  lo: number,
  hi: number,
): { start: number; size: number } {
  if (start + size <= hi) return { start, size };
  return size <= hi - lo
    ? { start: hi - size, size }
    : { start, size: Math.max(0, hi - start) };
}

/**
 * The rectangle inside the container's image (the fit does not go past it): a fitted box that is past the
 * edge but fits the image moves back inside (a hug text that cannot wrap is not cut at the edge); one
 * larger than the image is cut at it. On the canvas there is no limit.
 */
function withinImage(p: Project, marking: Marking, rect: Rect): Rect {
  if (marking.containerId === null) return rect;
  const container = projectIndex(p).containers.get(marking.containerId);
  if (container === undefined) return rect;
  const image = imagePixelRect(container);
  const across = slideInto(rect.x, rect.width, image.x, right(image));
  const down = slideInto(rect.y, rect.height, image.y, bottom(image));
  return { x: across.start, y: down.start, width: across.size, height: down.size };
}

/**
 * Fits a component's marking to the content (decision 14 of #898): each axis whose `sizing` is
 * `hug` (or an expression that gives `hug` or px) becomes the size measured with the annotation's
 * values, rounded up, between the `minSize` and the limits of the component's root and never below
 * `MIN_STORED_MARKING_SIZE`. The position (top-left corner) stays; the `fill` axis, the absent one
 * and the one the parent's `align: stretch` stretches do not change; the result never goes past the
 * image (a box that fits the image slides back inside it, one larger is cut at the edge). Only by the
 * person's or the agent's action: never on load or when editing a value. Settles
 * at the end (the marking may come to contain others), in one undo entry. Returns the same
 * `Project` when nothing changes; fails with `not-found`, `not-fittable` (no axis depends on the
 * content, the marking is not of a component or is a component with children in the slot, which
 * is arranged) and `locked` (the geometry is locked and would change).
 */
export function fitMarking(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  measure: TextMeasurer,
  options?: SettleOptions,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Project {
  const marking = findById(p.markings, markingId);
  const target =
    fitTargetOf(p, catalog, marking, people) ?? fail('not-fittable', markingId);
  const auto: { width?: boolean; height?: boolean } = {};
  // The parent owns the axis its `align: stretch` stretches and the weighted one (the main axis of its slot).
  const weighted = weightedAxisOf(
    p,
    catalog,
    target.parent,
    marking,
    target.anchor,
    people,
  );
  for (const axis of ['width', 'height'] as const)
    if (
      stretchedBy(target.parent, target.marking.id, axis, target.marking) ||
      weighted === axis
    )
      auto[axis] = false;
  // Measures in component units and writes in image pixels (× density, rounded up).
  const density = effectiveDensity(p, marking.containerId);
  const base = rectToUnits(marking.rect, density);
  const edge = widthToImageEdge(p, marking);
  const fitted = fitComponentSize(
    target.component,
    target.values,
    { measure, ...drawOptions(target) },
    {
      base,
      auto,
      ...optionalMaxWidth(edge === undefined ? undefined : edge / density),
    },
  );
  if (fitted === undefined) return p;
  const pixels = (axis: 'width' | 'height'): number =>
    fitted[axis] === base[axis]
      ? marking.rect[axis]
      : Math.max(MIN_STORED_MARKING_SIZE, unitsToPixels(fitted[axis], density));
  const rect = withinImage(p, marking, {
    ...marking.rect,
    width: pixels('width'),
    height: pixels('height'),
  });
  if (sameRect(rect, marking.rect)) return p;
  if (markingLockStates(p).has(markingId)) fail('locked');
  return settleFrom(
    p,
    { ...p, markings: p.markings.map((m) => (m.id === markingId ? { ...m, rect } : m)) },
    options,
  );
}

/** Snap options: the settle and the component's anchor defaults (offset in units). */
export interface SnapToAnchorOptions extends SettleOptions {
  readonly defaults?: AnchorDefaultsSource<Marking>;
}

function defaultsOf(
  source: AnchorDefaultsSource<Marking> | undefined,
  marking: Marking,
): AnchorDefaultsUnits | undefined {
  return typeof source === 'function' ? source(marking) : source;
}

/** The rectangle of the marking snapped to the anchor, clamped to the container's image (and whether clamping was needed). */
function snappedRect(
  p: Project,
  marking: Marking,
  options: SnapToAnchorOptions | undefined,
): { readonly rect: Rect; readonly clamped: boolean } {
  const index = projectIndex(p);
  const anchor = marking.anchor ?? fail('not-anchored', marking.id);
  const target = index.markings.get(anchor.to) ?? fail('anchor-missing', anchor.to);
  const resolved = resolveMarkingAnchor(
    anchor,
    defaultsOf(options?.defaults, marking),
    effectiveDensity(p, marking.containerId),
  );
  const container =
    marking.containerId === null ? undefined : index.containers.get(marking.containerId);
  const bounds = container === undefined ? undefined : imagePixelRect(container);
  const wanted = anchoredRect(
    target.rect,
    marking.rect,
    resolved,
    effectiveDirection(p, marking.containerId),
    bounds,
  );
  return bounds === undefined
    ? { rect: wanted, clamped: false }
    : clampedInto(wanted, bounds);
}

/** The warning that the snap went past the container and was clamped inside it. */
function clampedWarning(p: Project, marking: Marking): ModelMessage {
  const label = marking.name ?? marking.id;
  const container =
    marking.containerId === null
      ? undefined
      : projectIndex(p).containers.get(marking.containerId);
  const where = container?.name ?? marking.containerId ?? '';
  return outsideWarning(label, where);
}

/**
 * Snaps the anchored marking (`anchor`) to the anchor (R3, decision 12) and takes its children and
 * the markings anchored to it along (`withAnchoredFollowers`, the same as `moveMarking`). It
 * computes the rectangle by `side`, `align` and `offset` (`anchoredRect`; what is missing comes from
 * `options.defaults`, its `offset` in units × the container's density), keeps the size and, in a
 * container, clamps the result inside the image with a warning (`arrange.outside`). Settles at the
 * end, in one undo entry. Returns the same `Project` when the rectangle does not change (the lock
 * does not count); fails with `not-found`, `not-anchored` (the marking has no anchor) and `locked`
 * (the geometry is locked and would change). Only by the person's or the agent's action.
 */
export function snapToAnchor(
  p: Project,
  markingId: string,
  options?: SnapToAnchorOptions,
): ArrangeResult {
  const marking = projectIndex(p).markings.get(markingId) ?? fail('not-found', markingId);
  const snapped = snappedRect(p, marking, options);
  const followers = withAnchoredFollowers(p, [markingId]);
  const { dx, dy, limited } = followersDelta(p, marking, snapped.rect, followers);
  const warnings = snapped.clamped || limited ? [clampedWarning(p, marking)] : [];
  if (dx === 0 && dy === 0) return { project: p, warnings };
  if (markingLockStates(p).has(markingId)) fail('locked');
  // The children and the ones anchored to it (and those anchored to those) move by the same offset,
  // as in `moveMarking`; the size does not change, so the offset is the corner's.
  const next = {
    ...p,
    markings: p.markings.map((m) =>
      followers.has(m.id) ? { ...m, rect: translateRect(m.rect, dx, dy) } : m,
    ),
  };
  return { project: settleFrom(p, next, options), warnings };
}

/**
 * The snap offset, reduced so that the set that moves together (`followers`, the marking
 * included) stays inside the container's image: a follower that left it would be converted into a
 * canvas marking by the settle, dropping the anchor without a warning. Without a container
 * (canvas) there is no limit. `limited`: the offset had to be reduced beyond what was clamped on
 * the marking itself.
 */
function followersDelta(
  p: Project,
  marking: Marking,
  rect: Rect,
  followers: ReadonlySet<string>,
): { readonly dx: number; readonly dy: number; readonly limited: boolean } {
  const wanted = { dx: rect.x - marking.rect.x, dy: rect.y - marking.rect.y };
  const index = projectIndex(p);
  const container =
    marking.containerId === null ? undefined : index.containers.get(marking.containerId);
  if (container === undefined) return { ...wanted, limited: false };
  const bounds = imagePixelRect(container);
  let [loX, hiX, loY, hiY] = [-Infinity, Infinity, -Infinity, Infinity];
  for (const id of followers) {
    const follower = index.markings.get(id) as Marking;
    // A laid-out child may lie outside the image (the edge rule, D1): it does not limit the snap.
    if (mayLieOutside(p, follower)) continue;
    const r = follower.rect;
    loX = Math.max(loX, bounds.x - r.x);
    hiX = Math.min(hiX, bounds.x + bounds.width - (r.x + r.width));
    loY = Math.max(loY, bounds.y - r.y);
    hiY = Math.min(hiY, bounds.y + bounds.height - (r.y + r.height));
  }
  // A set wider than the image has no offset that fits it: it does not move on that axis.

  const fit = (v: number, lo: number, hi: number): number =>
    lo > hi ? 0 : Math.min(Math.max(v, lo), hi);
  const dx = fit(wanted.dx, loX, hiX);
  const dy = fit(wanted.dy, loY, hiY);
  return { dx, dy, limited: dx !== wanted.dx || dy !== wanted.dy };
}

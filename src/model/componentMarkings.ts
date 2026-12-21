import {
  resolveSlotLayout,
  slotsOfScene,
  type ResolvedGrid,
  type ResolvedSlotLayout,
  slotScrollAxis,
} from './components/arrange';
import {
  assignSlots,
  componentSlots,
  slotForPlacement,
  slotHugAxes,
  slotKey,
} from './components/slots';
import type { ComponentDrawings } from './componentDrawings';
import { typeSlots } from './specSlots';
import type { InstanceAnchor } from './components/anchor';
import { placeCells, trackCount, type Track } from './components/gridLayout';
import { lineExtents, slotTrackGeometry } from './components/gridPlan';
import { WRAP_EPS, breakLines, stackLines } from './components/wrapLines';
import type { ComponentFile, FieldValues } from './components/componentFormat';
import { fitComponentSize, sizingFollowsContent } from './components/sizing';
import { instantiate, type TextMeasurer } from './components/instantiate';
import {
  componentFileMinSize,
  hasSlotComponent,
  markingComponent,
  type ComponentCatalog,
  type MarkingComponent,
} from './componentCatalog';
import { contentDependentAxes } from './components/sizing';
import { resolveSizing } from './components/sizingResolve';
import { anchorValues, drawingValues } from './componentValues';
import { DEFAULT_LABEL_TEXTS } from './refs';
import type { PeopleLookup } from './mentions';
import { effectiveDensity, unitSpaceOf, unitsToPixels } from './density';
import { slotInputsOf } from './componentSlotInputs';
import { withContainer } from './components/container';
import { componentForDrawing, drawOptions } from './drawingMode';
import {
  anchoredRect,
  clampedInto,
  outsideWarning,
  resolveMarkingAnchor,
  usedAnchorSide,
  type AnchorDefaultsUnits,
  type ResolvedMarkingAnchor,
} from './anchorPlacement';
import { checkAnchorTarget, setNewMarkingAnchor } from './anchors';
import { effectiveDirection } from './direction';
import { mirrorX } from './components/direction';
import { fail, ModelError } from './errors';
import type { ModelMessage } from './modelMessage';
import {
  MIN_STORED_MARKING_SIZE,
  clamp,
  containsRect,
  imagePixelRect,
  rectsOverlap,
  right,
  bottom,
  type Size,
} from './geometry';
import {
  crowdedRectIn,
  freeRectGoingUp,
  freeRectIn,
  isFreeInLevel,
  placementLevel,
} from './freePlacement';
import { childrenOf } from './hierarchy';
import { settleFrom } from './hierarchySettle';
import {
  createMarking,
  newMarking,
  placeFloatingNear,
  type FloatingNearTarget,
  type NewMarkingArgs,
  type RectOptions,
} from './markings';
import { findById } from './project';
import { annotationOf, markingOf, projectIndex } from './projectIndex';
import { writeEmptySizeFields } from './sizeFields';
import { firstPageId } from './spaces';
import type { SpecAnnotationType } from './spec';
import { findSpecType, projectLayerFor } from './specLookup';
import type { SlotReader } from './structure';
import {
  addTypedAnnotation,
  acceptedFieldValues,
  setFieldValue,
  typedAnnotation,
  withTypedAnnotation,
  type NewTypedAnnotationArgs,
} from './typed';
import type {
  JsonValue,
  Marking,
  MarkingAnchor,
  Project,
  ProjectContainer,
  ReadingDirection,
  AnchorSide,
  Rect,
  TypedValues,
} from './types';

// Creating a component instance (Library stage, B3): a marking with a typed annotation,
// at the component's initial size. Pure operation: the store makes it **one** undo
// entry. Nothing of the drawing is written (see `componentDrawings.ts`).

export interface ComponentType {
  readonly specId: string;
  readonly typeId: string;
  readonly name: string;
  /** Layer of the specialization that the type belongs to. */
  readonly layerId: string;
  /** The component has a slot that adopts child markings. */
  readonly container: boolean;
  /** The type declares `floating`: the instance is born floating, on the canvas (`formatVersion` 7). */
  readonly floating: boolean;
  /** The type declares `decorative`: the instance is born decorative and at the back (`formatVersion` 25). */
  readonly decorative: boolean;
  readonly component: ComponentFile;
}

/**
 * Types with a component of the applied specializations, in the specialization's order (layers and
 * then types). Only the specialization whose version matches the catalog's gets in.
 */
export function componentTypes(p: Project, catalog: ComponentCatalog): ComponentType[] {
  const result: ComponentType[] = [];
  for (const applied of p.specializations) {
    const components = catalog.get(applied.id);
    if (!applied.spec || components?.version !== applied.version) continue;
    for (const layer of applied.spec.layers) {
      for (const type of layer.annotationTypes) {
        const component = components.byType.get(type.id);
        if (component === undefined) continue;
        result.push({
          specId: applied.id,
          typeId: type.id,
          name: type.name,
          layerId: layer.id,
          container: hasSlotComponent(component),
          floating: type.floating === true,
          decorative: type.decorative === true,
          component,
        });
      }
    }
  }
  return result;
}

/** How much of the component's `preview` an instance takes (see `NewComponentArgs.preview`). */
export type PreviewMode = 'all' | 'required';

export interface NewComponentArgs {
  readonly markingId: string;
  readonly annotationId: string;
  /** Container of the instance (position in its pixels); `null` = the canvas (canvas units). */
  readonly containerId: string | null;
  /**
   * Page of a canvas instance (v21): default, the page of the target (`parentId`) or of `near`,
   * else the first page. A container instance has none.
   */
  readonly pageId?: string;
  /**
   * The parent of the instance (stage #3087): a component with a slot, where the instance is positioned
   * (inside the slot), or an observation marking; the stored parent is the one named, and the rectangle no
   * longer has to be inside it. `null` = no parent named: the creation rule gives the parent the geometry gives, once.
   */
  readonly parentId: string | null;
  /**
   * The slot of the target (`parentId`) the instance goes to (`slotKey`; its `id`). The slot asked
   * for wins; absent, the first visible slot that accepts the new child's type (`typeId`) and is not
   * full (the `accepts` and `max` of the type, via `typeSlots`), as `slotToUse` decides. A slot the
   * target does not have fails with `invalid-parent`. It is stored (`slot`) when the target has several.
   */
  readonly slot?: string;
  readonly specId: string;
  readonly typeId: string;
  /**
   * Desired center without a component with a slot, in the instance's space: container pixels
   * (absent = its center) or canvas units (absent = `{ x: 0, y: 0 }`). A floating
   * type only exists on the canvas: `containerId` and `parentId` null, otherwise `invalid-space`.
   */
  readonly center?: { readonly x: number; readonly y: number };
  /** Explicit rectangle (MCP), in the instance's space; absent = `componentPlacement`. */
  readonly rect?: Rect;
  /** Decorative (v25): absent takes the type's `decorative`; `false` makes an instance of a decorative type ordinary. */
  readonly decorative?: boolean;
  /**
   * Floating type only: positions the instance in a free spot of the target's margin (container or
   * marking; `placeFloatingNear`) with the component's size. An explicit `rect` wins.
   */
  readonly near?: FloatingNearTarget;
  /**
   * Initial values on top of the component's `preview` (which is already on top of the `default`s):
   * the fields that do not come here start with the `preview`; absent = only the `preview`.
   */
  readonly values?: TypedValues;
  /**
   * Which `preview` fields start the instance: `'all'` (absent; the app's Palette) or `'required'` (the
   * MCP): only the fields with `required: true` and no `default`; the others keep the `default` or stay
   * empty. The size measured without `rect` follows the same choice.
   */
  readonly preview?: PreviewMode;
  readonly name?: string | null;
  /**
   * The app's drawings (`derived.drawingsOf`): the placement reads the slot of each child from the
   * target's `ComponentDrawing` instead of instantiating the probe (the same result without them).
   */
  readonly drawings?: ComponentDrawings;
  /**
   * Anchor (v20): the instance is linked to another marking of the same space. Without `rect`, it is born at the
   * measured size and already attached (`componentAnchoredPlacement`); with `rect`, that one rules.
   */
  readonly anchor?: MarkingAnchor;
  /** Defaults of the component's anchor (the `offset` in units) for what `anchor` does not specify. */
  readonly anchorDefaults?: AnchorDefaultsUnits;
}

interface Resolved {
  readonly component: ComponentFile;
  readonly type: SpecAnnotationType;
  readonly layerId: string;
}

function resolveType(
  p: Project,
  catalog: ComponentCatalog,
  specId: string,
  typeId: string,
): Resolved {
  const applied = projectIndex(p).specializations.get(specId);
  const components = catalog.get(specId);
  const component = components?.byType.get(typeId);
  const resolved = findSpecType(p, { specId, typeId });
  if (
    !applied ||
    components?.version !== applied.version ||
    component === undefined ||
    resolved === null
  ) {
    return fail('unknown-type', `${specId}/${typeId}`);
  }
  return { component, type: resolved.type, layerId: resolved.layer.id };
}

interface SlotBox {
  readonly area: Rect;
  readonly padding: { left: number; top: number; right: number; bottom: number };
  readonly gap: number;
  readonly flow: 'row' | 'column' | 'grid' | 'none';
  /** `grid` only: the grid's tracks. */
  readonly grid?: ResolvedGrid | undefined;
  readonly reverse: boolean;
  /** Reading direction of the slot's space: in `rtl` the grid mirrors (as in Arrange). */
  readonly direction: ReadingDirection;
  /** Row wrap of the slot (`layout.wrap`, v4) and its limits. */
  readonly wrap: 'none' | 'wrap' | 'wrap-reverse';
  readonly lineGap: number;
  readonly maxPerLine: number | undefined;
  readonly maxLines: number | undefined;
  readonly hasSlot: boolean;
  /** The slot's cross-axis alignment (`layout.align`): where a new child sits across a row or column. */
  readonly align: ResolvedSlotLayout['align'];
  /** The axes on which the slot takes its children's size (`hug`): its box there is not a limit for them. */
  readonly hug: { readonly x: boolean; readonly y: boolean };
  /** The main axis of a slot with an `itemSize` (a pager): its pages add up to more than the area on purpose. */
  readonly pagerAxis?: 'x' | 'y' | undefined;
  /** The children the geometry put in this slot, in sibling order (the new one goes after the last). */
  readonly kids: readonly Marking[];
}

/** The slot's layout (in units) with the measures in image pixels: padding, gap, lineGap, `grid.min` and `grid.fixed`. */
function scaledLayout(layout: ResolvedSlotLayout, density: number): ResolvedSlotLayout {
  if (density === 1) return layout;
  const px = (units: number): number => units * density;
  const { padding, grid } = layout;
  return {
    ...layout,
    padding: {
      left: px(padding.left),
      top: px(padding.top),
      right: px(padding.right),
      bottom: px(padding.bottom),
    },
    gap: px(layout.gap),
    lineGap: px(layout.lineGap),
    grid: grid === undefined ? grid : scaledGrid(grid, px),
  };
}

/** The grid's measures in image pixels: the `min` of the adaptive grid, the fixed track size and the px tracks of a list. */
function scaledGrid(
  grid: NonNullable<ResolvedSlotLayout['grid']>,
  px: (units: number) => number,
): NonNullable<ResolvedSlotLayout['grid']> {
  const scaleTrack = (track: Track): Track =>
    track.kind === 'px' ? { kind: 'px', px: px(track.px) } : track;
  return {
    ...grid,
    ...(grid.min === undefined ? {} : { min: px(grid.min) }),
    ...(grid.fixed === undefined ? {} : { fixed: px(grid.fixed) }),
    ...(grid.tracks === undefined ? {} : { tracks: grid.tracks.map(scaleTrack) }),
  };
}

/** The boxes (image pixels) of the visible slots of a marking and the children the geometry put in each. */
interface SlotScene {
  readonly boxes: ReadonlyMap<string, Rect>;
  /** The boxes (image pixels) of the slots hidden by `visible`: where they sit if shown; only an explicit ask uses them. */
  readonly revealed: ReadonlyMap<string, Rect>;
  readonly kids: ReadonlyMap<string, readonly Marking[]>;
}

/**
 * The visible slots of the component drawn with its slots empty (the probe) and the children of
 * each slot (`assignSlots`, decision 4). With the app's `drawings`, the assignment comes from the
 * marking's `ComponentDrawing`, and so do the boxes when no slot holds children (then the drawing is
 * the probe itself); the result is the same either way.
 */
function sceneOfSlots(
  p: Project,
  catalog: ComponentCatalog,
  container: Marking,
  mc: MarkingComponent,
  drawn: ReturnType<typeof componentForDrawing>,
  measure: TextMeasurer,
  drawings: ComponentDrawings | undefined,
  /** `false`: the caller reads only the boxes, so the children are not assigned (`kids` comes back empty). */
  withKids = true,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): SlotScene {
  // A `screen` component takes its children whole (the drawing has no slot plan for it): no slot box.
  if (drawn.component.screen !== undefined)
    return { boxes: new Map(), revealed: new Map(), kids: new Map() };
  const known = drawings?.get(container.id);
  let byId: ReadonlyMap<string, Marking> | undefined;
  const own = (ids: readonly string[]): readonly Marking[] => {
    const index = (byId ??= new Map(
      childrenOf(p, container.id).map((kid) => [kid.id, kid]),
    ));
    return ids.flatMap((id) => index.get(id) ?? []);
  };
  // A hidden slot with no child is not listed in `known`: with fewer listed slots than the template has, the
  // revealed boxes come from the probe below.
  const listsAll = known?.slots.length === componentSlots(drawn.component).length;
  if (
    known !== undefined &&
    listsAll &&
    known.slots.every((slot) => slot.children.length === 0)
  ) {
    return {
      boxes: new Map(
        known.slots.flatMap((slot) =>
          slot.hidden ? [] : [[slot.id, slot.box] as const],
        ),
      ),
      revealed: new Map(),
      kids: new Map(known.slots.map((slot) => [slot.id, []])),
    };
  }
  const values = drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
    component: mc.component,
  }).values;
  const space = unitSpaceOf(container.rect, effectiveDensity(p, container.containerId));
  const options = { measure, idPrefix: container.id, ...drawOptions(drawn) };
  const { root } = instantiate(drawn.component, values, space.box, options);
  const boxes = new Map(
    [...slotsOfScene(root)].map(([id, slot]) => [id, space.toPixels(slot.box)]),
  );
  const defs = new Map(
    typeSlots(p, mc.specId, mc.typeId, mc.component).map((def) => [def.id, def]),
  );
  const { inputs, revealed } = slotInputsOf({
    component: drawn.component,
    values,
    target: space.box,
    options,
    probe: root,
    space,
    defs,
    // Always reveal: a slot asked for by name (`slot` of `inside`) may be hidden while it has no child.
    hasKids: true,
  });
  if (known !== undefined)
    return {
      boxes,
      revealed: new Map([...revealed].map(([id, slot]) => [id, slot.box])),
      kids: new Map(known.slots.map((s) => [s.id, own(s.children)])),
    };
  if (!withKids) {
    return {
      boxes,
      revealed: new Map([...revealed].map(([id, slot]) => [id, slot.box])),
      kids: new Map(),
    };
  }
  const kids = childrenOf(p, container.id);
  // A child's type only matters to a slot that lists what it `accepts`: without one, no child's type is looked up.
  const typed = inputs.some((input) => input.accepts !== undefined);
  const assignment = assignSlots(
    inputs,
    kids.map((kid) => ({
      id: kid.id,
      rect: kid.rect,
      typeId: typed ? markingComponent(p, catalog, kid.id)?.type.id : undefined,
      slot: kid.slot,
    })),
  );
  const kidById = new Map(kids.map((kid) => [kid.id, kid]));
  return {
    boxes,
    revealed: new Map([...revealed].map(([id, slot]) => [id, slot.box])),
    kids: new Map(
      [...assignment.children].map(([id, ids]) => [
        id,
        ids.flatMap((kidId) => kidById.get(kidId) ?? []),
      ]),
    ),
  };
}

/**
 * The slot (by `slotKey`) a new child goes to when there is no geometry (decision 5): the one asked
 * for, else the first visible one that accepts the child's type (`typeId`) and is not full, with the
 * `accepts` and the `max` of the type (`typeSlots`); `undefined` when no slot is visible (the whole
 * component then). A slot the component does not have fails with `invalid-parent`.
 */
function slotToUse(
  p: Project,
  mc: MarkingComponent,
  scene: SlotScene,
  asked: string | undefined,
  typeId: string | undefined,
): string | undefined {
  const chosen = slotForPlacement(
    typeSlots(p, mc.specId, mc.typeId, mc.component).map((slot) => ({
      id: slot.id,
      accepts: slot.accepts,
      max: slot.max,
      visible: scene.boxes.has(slot.id),
    })),
    {
      ...(asked === undefined ? {} : { slot: asked }),
      typeId,
      counts: new Map([...scene.kids].map(([id, kids]) => [id, kids.length])),
    },
  );
  if (chosen.ok) {
    const shown = scene.boxes.has(chosen.id);
    return shown || (asked !== undefined && scene.revealed.has(chosen.id))
      ? chosen.id
      : undefined;
  }
  if (chosen.reason === 'unknown-slot') return fail('invalid-parent', chosen.slot);
  return undefined;
}

/**
 * Slot box in whole pixels, inside the component with a slot (`slotId`: the one asked for, or the
 * first visible one); its rectangle if there is no slot.
 */
function slotArea(
  p: Project,
  catalog: ComponentCatalog,
  containerId: string,
  measure: TextMeasurer,
  slotId?: string,
  drawings?: ComponentDrawings,
  typeId?: string,
  /** `false`: only the area and `hasSlot` are read, not `kids` (the children are not assigned). */
  withKids = true,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): SlotBox {
  const container = markingOf(p, containerId);
  const none = { left: 0, top: 0, right: 0, bottom: 0 };
  const whole = {
    area: container.rect,
    padding: none,
    gap: 0,
    flow: 'none' as const,
    reverse: false,
    direction: 'ltr' as const,
    wrap: 'none' as const,
    lineGap: 0,
    maxPerLine: undefined,
    maxLines: undefined,
    hasSlot: false,
    align: 'start' as const,
    hug: { x: false, y: false },
    kids: [],
  };
  const mc = markingComponent(p, catalog, containerId);
  const drawn = drawnWithSlots(p, mc, container.containerId);
  if (mc === null || drawn === null) return whole;
  const scene = sceneOfSlots(
    p,
    catalog,
    container,
    mc,
    drawn,
    measure,
    drawings,
    withKids,
    people,
  );
  const key = slotToUse(p, mc, scene, slotId, typeId);
  const slot = componentSlots(drawn.component).find((s) => slotKey(s) === key);
  const box =
    key === undefined ? undefined : (scene.boxes.get(key) ?? scene.revealed.get(key));
  if (slot === undefined || box === undefined) return whole;
  return slotBoxOf(p, container, mc, drawn, slot, box, scene, people) ?? whole;
}

/** The `SlotBox` of one slot of a drawn component (`null` when less than a pixel of it is left). */
function slotBoxOf(
  p: Project,
  container: Marking,
  mc: MarkingComponent,
  drawn: NonNullable<ReturnType<typeof drawnWithSlots>>,
  slot: ReturnType<typeof componentSlots>[number],
  box: Rect,
  scene: SlotScene,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): SlotBox | null {
  const hug = slotHugAxes(slot);
  const area = wholePixels(hugged(box, hug, container.rect), container.rect);
  if (area === null) return null;
  const values = withContainer(
    drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
      component: mc.component,
    }).values,
    drawn.container,
  );
  const density = effectiveDensity(p, container.containerId);
  const layout = scaledLayout(
    resolveSlotLayout(slot, values, drawn.component.formatVersion),
    density,
  );
  return {
    area,
    padding: layout.padding,
    gap: layout.gap,
    flow: layout.type,
    grid: layout.grid,
    // In a row in `rtl` the order runs from right to left: the children's flow inverts.
    reverse: layout.reverse !== (layout.type === 'row' && drawn.direction === 'rtl'),
    direction: drawn.direction,
    wrap: layout.wrap,
    lineGap: layout.lineGap,
    maxPerLine: layout.maxPerLine,
    maxLines: layout.maxLines,
    hasSlot: true,
    align: layout.align,
    hug,
    pagerAxis: pagerAxisOf(layout),
    kids: scene.kids.get(slotKey(slot)) ?? [],
  };
}

/** The component as drawn in its container when it has at least one slot; otherwise `null`. */
function drawnWithSlots(
  p: Project,
  mc: ReturnType<typeof markingComponent>,
  containerId: string | null,
): ReturnType<typeof componentForDrawing> | null {
  if (mc === null) return null;
  const drawn = componentForDrawing(
    p,
    mc.component,
    containerId,
    mc.specId,
    mc.annotation,
  );
  return drawn === null || componentSlots(drawn.component).length === 0 ? null : drawn;
}

/**
 * An empty slot that takes its content's size (`hug`) has no extent on that axis (a bar's `actions` without a label):
 * its area grows to the side the slot grows to, so the child still goes into the slot (decision 13 of #5511). It runs
 * from the slot to the component's far edge (right, bottom) when at least a pixel is left there; a slot that sits at the
 * far edge (the Scaffold's `bottomBar` after the content) runs from the component's start edge (left, top) to the slot.
 */
function hugged(
  box: Rect,
  hug: { readonly x: boolean; readonly y: boolean },
  within: Rect,
): Rect {
  const x = grown(hug.x, box.x, box.width, within.x, right(within));
  const y = grown(hug.y, box.y, box.height, within.y, bottom(within));
  return { x: x.start, y: y.start, width: x.size, height: y.size };
}

/**
 * One axis of `hugged`: an empty `hug` axis runs to the far edge, or, with less than a pixel left there, from the
 * start edge; any other axis keeps the box.
 */
function grown(
  hug: boolean,
  at: number,
  size: number,
  near: number,
  far: number,
): { start: number; size: number } {
  if (!hug || size >= 1) return { start: at, size };
  if (far - at >= 1) return { start: at, size: far - at };
  return { start: near, size: at + size - near };
}

/** A box in whole pixels inside `within` (`null` when less than a pixel is left). */
function wholePixels(box: Rect, within: Rect): Rect | null {
  const x = Math.max(Math.ceil(box.x), within.x);
  const y = Math.max(Math.ceil(box.y), within.y);
  const r = Math.min(Math.floor(box.x + box.width), right(within));
  const b = Math.min(Math.floor(box.y + box.height), bottom(within));
  return r - x < 1 || b - y < 1 ? null : { x, y, width: r - x, height: b - y };
}

/**
 * Where a new child may go: the slot area, except on an empty `hug` axis, where the component is the limit.
 * Once the slot holds children it has a real extent and its own area is the limit again.
 */
function hugRoom(slot: SlotBox, outer: Rect): Rect {
  const open = slot.kids.length === 0;
  const axis = (hug: boolean, o: number, a: number): number => (hug && open ? o : a);
  const room = hugRoomBox(slot, outer, axis);
  // A pager's pages go past the area on its main axis (decision 26 of #5128): only the cross axis is a limit.
  if (slot.pagerAxis === 'x') return { ...room, x: -UNBOUNDED, width: 2 * UNBOUNDED };
  if (slot.pagerAxis === 'y') return { ...room, y: -UNBOUNDED, height: 2 * UNBOUNDED };
  return room;
}

/** The main axis of an `itemSize` slot (`x` of a `row`, `y` of a `column`); `undefined` without one. */
function pagerAxisOf(layout: ResolvedSlotLayout): 'x' | 'y' | undefined {
  const scrolled = slotScrollAxis(layout);
  if (scrolled !== undefined) return scrolled;
  if (layout.itemSize === undefined) return undefined;
  if (layout.type === 'row') return 'x';
  return layout.type === 'column' ? 'y' : undefined;
}

const UNBOUNDED = 1e9;

function hugRoomBox(
  slot: SlotBox,
  outer: Rect,
  axis: (hug: boolean, o: number, a: number) => number,
): Rect {
  return {
    x: axis(slot.hug.x, outer.x, slot.area.x),
    y: axis(slot.hug.y, outer.y, slot.area.y),
    width: axis(slot.hug.x, outer.width, slot.area.width),
    height: axis(slot.hug.y, outer.height, slot.area.height),
  };
}

/**
 * Did the rectangle `rect` end up inside the slot area of the component with a slot `targetId` (the same
 * `slotArea` as `componentPlacement`) and, in a row or column layout, outside the last child? `false`
 * also when the target does not draw a component with a slot. Serves to know whether a new instance
 * fit or stayed stuck to the component (full slot).
 */
export function placementFitsSlot(
  p: Project,
  catalog: ComponentCatalog,
  targetId: string,
  rect: Rect,
  measure: TextMeasurer,
  slotId?: string,
  typeId?: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): boolean {
  const { slot, outer } = slotRoom(p, catalog, targetId, measure, slotId, typeId, people);
  if (!slot.hasSlot) return false;
  // On a `hug` axis the area is only where the slot starts (empty, it may be a few pixels): the component is the limit.
  if (!containsRect(hugRoom(slot, outer), rect)) return false;
  // Row or column layout: stuck to the component, the child may be inside the slot area and still
  // on top of the last sibling (slot the size of the component): it also did not fit.
  const { kids } = slot;
  // In a grid, the new child must not cover any sibling (the neighboring cells stay free).
  if (slot.flow === 'grid') return !kids.some((k) => rectsOverlap(k.rect, rect));
  const last = kids.at(-1);
  return slot.flow === 'none' || last === undefined || !rectsOverlap(last.rect, rect);
}

/** The slot of `targetId` and the rectangle of the component that holds it (the limit of an empty `hug` axis). */
function slotRoom(
  p: Project,
  catalog: ComponentCatalog,
  targetId: string,
  measure: TextMeasurer,
  slotId: string | undefined,
  typeId: string | undefined,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): { slot: SlotBox; outer: Rect } {
  const target = markingOf(p, targetId);
  const image =
    target.containerId === null ? null : findById(p.containers, target.containerId);
  const slot = growWithContent(
    slotArea(p, catalog, targetId, measure, slotId, undefined, typeId, true, people),
    parentHugAxes(p, catalog, target, people),
    image,
  );
  return { slot, outer: target.rect };
}

/** A child already in the project, whose slot (`slot`, the stored one) and type tell where it should be. */
export interface SlotChildRef {
  readonly id: string;
  readonly slot: string | undefined;
  readonly typeId: string;
}

/**
 * The children of the component with a slot `targetId` that did not end up in their slot, read from the project as
 * it is (laid out): the same check as `placementFitsSlot`, made on the markings once they exist. Each child is judged
 * as when it was created, against the siblings before it in the slot: the first one of an empty `hug` slot has the
 * component as its limit, and the siblings it covers are the one right before it (a grid: any other). Each slot is
 * read once, whatever the number of children, so a batch of creations does not read its siblings per child (stage
 * #3596, decision 3). A child that is no longer in the project is not listed.
 */
export function childrenOutOfTheirSlot(
  p: Project,
  catalog: ComponentCatalog,
  targetId: string,
  measure: TextMeasurer,
  children: readonly SlotChildRef[],
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ReadonlySet<string> {
  const out = new Set<string>();
  const markings = projectIndex(p).markings;
  for (const [slotId, group] of groupBySlot(children)) {
    const { slot, outer } = slotRoom(
      p,
      catalog,
      targetId,
      measure,
      slotId,
      group[0]!.typeId,
      people,
    );
    const order = new Map(slot.kids.map((kid, i) => [kid.id, i] as const));
    for (const child of group) {
      const rect = markings.get(child.id)?.rect;
      const before = order.get(child.id) ?? slot.kids.length;
      if (rect !== undefined && !childFits(slot, outer, before, child.id, rect)) {
        out.add(child.id);
      }
    }
  }
  return out;
}

function groupBySlot(
  children: readonly SlotChildRef[],
): ReadonlyMap<string | undefined, readonly SlotChildRef[]> {
  const groups = new Map<string | undefined, SlotChildRef[]>();
  for (const child of children) {
    const group = groups.get(child.slot);
    if (group === undefined) groups.set(child.slot, [child]);
    else group.push(child);
  }
  return groups;
}

/** One child against its slot, as `placementFitsSlot` judged it at creation: against the `before` siblings that precede it. */
function childFits(
  slot: SlotBox,
  outer: Rect,
  before: number,
  id: string,
  rect: Rect,
): boolean {
  if (!slot.hasSlot) return false;
  const room = hugRoom(before === 0 ? { ...slot, kids: [] } : slot, outer);
  if (!containsRect(room, rect)) return false;
  if (slot.flow === 'none') return true;
  if (slot.flow === 'grid') {
    // Only the siblings before it: one created after it may cover it, and that one is the one that did not fit.
    return !slot.kids
      .slice(0, before)
      .some((k) => k.id !== id && rectsOverlap(k.rect, rect));
  }
  return before === 0 || !rectsOverlap(slot.kids[before - 1]!.rect, rect);
}

/** Does the target draw a component with a slot? (what `componentPlacement` uses to position the child) */
export function hasComponentSlot(
  p: Project,
  catalog: ComponentCatalog,
  targetId: string,
  measure: TextMeasurer,
  slotId?: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): boolean {
  // The children only matter to a slot with a `max` (the count of a full slot): without one they are not assigned.
  const mc = markingComponent(p, catalog, targetId);
  const counted =
    mc !== null &&
    typeSlots(p, mc.specId, mc.typeId, mc.component).some(
      (slot) => slot.max !== undefined,
    );
  return slotArea(
    p,
    catalog,
    targetId,
    measure,
    slotId,
    undefined,
    undefined,
    counted,
    people,
  ).hasSlot;
}

type PlacementArgs = Pick<
  NewComponentArgs,
  | 'containerId'
  | 'parentId'
  | 'slot'
  | 'specId'
  | 'typeId'
  | 'center'
  | 'values'
  | 'pageId'
  | 'preview'
> & {
  /** The app's drawings: the slot of each child and the boxes come from them (the same result without them). */
  readonly drawings?: ComponentDrawings;
  /** Replaces the component's `size` (MCP: the `rect` of `inside`), with the same rules. */
  readonly size?: { readonly width: number; readonly height: number };
  /** The instance's anchor (`$anchor.*`) with which the size is measured; absent = no anchor. */
  readonly instanceAnchor?: InstanceAnchor;
};

/** What the placement of a new instance needs: the type, the target parent, its slot and the area. */
interface PlacementSpace {
  readonly component: ComponentFile;
  readonly type: SpecAnnotationType;
  readonly layerId: string;
  readonly floating: boolean;
  readonly image: ProjectContainer | null;
  readonly parent: Marking | null;
  readonly slot: SlotBox | null;
  /** The image or the slot's box; `null` on the canvas without a slot (no limit). */
  readonly area: Rect | null;
  /** Density of the instance's container (1 on the canvas): `size` and `minSize` are units. */
  readonly density: number;
}

function placementSpace(
  p: Project,
  catalog: ComponentCatalog,
  args: PlacementArgs,
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): PlacementSpace {
  const { component, type, layerId } = resolveType(p, catalog, args.specId, args.typeId);
  const image =
    args.containerId === null ? null : findById(p.containers, args.containerId);
  const parent = args.parentId === null ? null : markingOf(p, args.parentId);
  if (parent !== null && parent.containerId !== args.containerId)
    fail('invalid-parent', parent.id);
  const slot =
    parent === null
      ? null
      : growWithContent(
          slotArea(
            p,
            catalog,
            parent.id,
            measure,
            args.slot,
            args.drawings,
            args.typeId,
            true,
            people,
          ),
          parentHugAxes(p, catalog, parent, people),
          image,
        );
  // Without an image (canvas) and without a slot, there is no limit.
  const area: Rect | null = slot?.area ?? (image === null ? null : imagePixelRect(image));
  return {
    component,
    type,
    layerId,
    floating: type.floating === true,
    image,
    parent,
    slot,
    area,
    density: effectiveDensity(p, args.containerId),
  };
}

/** Room given to a child of a hugging parent on the canvas (px): the layout fits the parent around it. */
const CANVAS_ROOM = 100_000;

/**
 * A parent that hugs its content on an axis grows around its children (the layout fits it right after each one): its
 * laid-out slot box is not a limit there, only the image is (an empty one is shrunk to its floor). The slot's origin stays.
 */
function growWithContent(
  slot: SlotBox,
  hug: { readonly width: boolean; readonly height: boolean },
  image: ProjectContainer | null,
): SlotBox {
  if (!hug.width && !hug.height) return slot;
  // On the canvas nothing limits the child: a far edge well past any marking.
  const room = image === null ? null : imagePixelRect(image);
  const far = (area: Rect, axis: 'width' | 'height'): number =>
    room === null
      ? CANVAS_ROOM
      : Math.max(
          area[axis],
          axis === 'width' ? right(room) - area.x : bottom(room) - area.y,
        );
  const { area } = slot;
  return {
    ...slot,
    area: {
      ...area,
      width: hug.width ? far(area, 'width') : area.width,
      height: hug.height ? far(area, 'height') : area.height,
    },
  };
}

/** The axes on which the parent's `sizing` follows the content (the layout grows it around its children). */
function parentHugAxes(
  p: Project,
  catalog: ComponentCatalog,
  parent: Marking | null,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): { readonly width: boolean; readonly height: boolean } {
  const mc = parent === null ? null : markingComponent(p, catalog, parent.id);
  if (mc === null) return { width: false, height: false };
  const { values } = drawingValues(
    p,
    mc.annotation,
    mc.type,
    DEFAULT_LABEL_TEXTS,
    people,
    { component: mc.component },
  );
  return contentDependentAxes(resolveSizing(mc.component, values));
}

/** Id of the provisional marking and annotation with which the initial values are read (never written). */
const SCRATCH_MARKING = '__initial-size__';
const SCRATCH_ANNOTATION = '__initial-size-annotation__';

/**
 * The values with which the new instance is born, in the engine's form: the fields' `default`s, the component's
 * `preview` and the given `values` on top (the same order as `addComponentMarking`). They are read from a
 * provisional annotation in a throwaway project; a value the field refuses stays out (the creation,
 * later, fails with its error). `undefined` if the type's layer is not in the project.
 */
function initialValues(
  p: Project,
  space: PlacementSpace,
  args: PlacementArgs,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): FieldValues | undefined {
  const layer = projectLayerFor(p, args.specId, space.layerId);
  if (layer === null) return undefined;
  const scratch: Marking = {
    id: SCRATCH_MARKING,
    containerId: args.containerId,
    parentId: null,
    pageId: args.containerId === null ? (args.pageId ?? firstPageId(p)) : null,
    name: null,
    rect: { x: 0, y: 0, width: MIN_STORED_MARKING_SIZE, height: MIN_STORED_MARKING_SIZE },
    needsReview: false,
    locked: false,
    floating: false,
    decorative: false,
    source: null,
  };
  // One write: the project with the scratch marking and its annotation (the checks of a `ref` field read both from
  // the project). The preview and the given values are checked one at a time against it, in the order and with the
  // rules `applyPreview` and `setFieldValue` had, and no project version is built for each value.
  const annotation = typedAnnotation(p, {
    id: SCRATCH_ANNOTATION,
    markingId: SCRATCH_MARKING,
    layerId: layer.id,
    type: { specId: args.specId, typeId: args.typeId },
  });
  const next: Project = {
    ...p,
    markings: [...p.markings, scratch],
    annotations: [...p.annotations, annotation],
  };
  const values = acceptedFieldValues(next, annotation, [
    ...previewEntries(space.type, space.component, args.values, args.preview),
    ...Object.entries(args.values ?? {}),
  ]);
  return drawingValues(
    next,
    { ...annotation, values },
    space.type,
    DEFAULT_LABEL_TEXTS,
    people,
    { component: space.component },
  ).values;
}

/** The values `componentPlacement` measures with for a new instance (the tests compare them with the slow way). */
export function initialPlacementValues(
  p: Project,
  catalog: ComponentCatalog,
  args: PlacementArgs,
  measure: TextMeasurer,
  people?: PeopleLookup,
): FieldValues | undefined {
  return initialValues(
    p,
    placementSpace(p, catalog, args, measure, people),
    args,
    people,
  );
}

/**
 * The values an instance of the type is born with when the creation gives no `values` (the MCP's creation:
 * `preview: 'required'`): each field's `default` and, for a required field without one, the component's
 * `preview`; the other fields stay empty. The creation (`addComponentMarking`) and the intent tree reader
 * (`intentTreeRead.ts`) share this rule, so a field the reader leaves out is the one a creation fills in.
 * The numeric fields a `sizing` axis reads are not here: the creation writes them from the instance's size,
 * which only exists once it is laid out. `undefined` when the type or its layer is not in the project.
 */
export function bornValues(
  p: Project,
  catalog: ComponentCatalog,
  specId: string,
  typeId: string,
  containerId: string | null,
): TypedValues | undefined {
  const { component, type, layerId } = resolveType(p, catalog, specId, typeId);
  const layer = projectLayerFor(p, specId, layerId);
  if (layer === null) return undefined;
  const scratch: Marking = {
    id: SCRATCH_MARKING,
    containerId,
    parentId: null,
    pageId: containerId === null ? firstPageId(p) : null,
    name: null,
    rect: { x: 0, y: 0, width: MIN_STORED_MARKING_SIZE, height: MIN_STORED_MARKING_SIZE },
    needsReview: false,
    locked: false,
    floating: false,
    decorative: false,
    source: null,
  };
  let next: Project = { ...p, markings: [...p.markings, scratch] };
  next = withTypedAnnotation(next, {
    id: SCRATCH_ANNOTATION,
    markingId: SCRATCH_MARKING,
    layerId: layer.id,
    type: { specId, typeId },
  });
  next = applyPreview(next, SCRATCH_ANNOTATION, type, component, undefined, 'required');
  return annotationOf(next, SCRATCH_ANNOTATION).values ?? {};
}

/**
 * The size the new instance wants (decision 16 of #898): the component's `size` and, on the axes where the
 * `sizing` depends on the content (`hug` or expression), the size measured with the initial values
 * (`preview` plus the given ones). Whoever gives the size (`args.size`) rules, without measuring; a component without `sizing`
 * does not measure (the common case does not pay for the provisional project), nor does a component with a slot
 * and an axis that follows the content (its children do not exist yet).
 */
function wantedSize(
  p: Project,
  space: PlacementSpace,
  args: PlacementArgs,
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Size {
  if (args.size !== undefined) return args.size;
  const { component, density } = space;
  // The component's `size` is in units; the instance is born in image pixels (× density).
  const nominal: Size = {
    width: unitsToPixels(component.size.width, density),
    height: unitsToPixels(component.size.height, density),
  };
  if (component.sizing === undefined) return nominal;
  const values = initialValues(p, space, args, people);
  if (values === undefined) return nominal;
  // Component with a slot and an axis that follows the content: the content is the children, which do not
  // exist yet (born at `size`; Arrange adjusts it after they come in). With no such axis (the Material 3
  // top app bar's height by `style`) nothing depends on them and the component is measured as always.
  const drawn = componentForDrawing(p, component, args.containerId, args.specId);
  const reserved = {
    anchor: args.instanceAnchor,
    direction: drawn.direction,
    container: drawn.container,
  };
  if (hasSlotComponent(component) && sizingFollowsContent(component, values, reserved))
    return nominal;
  const fitted = fitComponentSize(
    drawn.component,
    values,
    { measure, ...drawOptions({ ...drawn, anchor: args.instanceAnchor }) },
    { base: component.size },
  );
  return fitted === undefined
    ? nominal
    : {
        width: unitsToPixels(fitted.width, density),
        height: unitsToPixels(fitted.height, density),
      };
}

/**
 * Size of a new instance: the component's `size` (or `args.size`) clamped to the available area
 * (the image or the slot's box of the component with a slot) and never below `minSize`; if not even the
 * minimum fits, `rect-out-of-image` (image level) or `rect-outside-parent` (component with a
 * slot). On the canvas without a slot there is no limit. It is only the size, without the search for a place: it serves whoever does not
 * need the position (the initial size and the MCP's `near`).
 */
function fitSize(space: PlacementSpace, wanted: Size): Size {
  const unitMin = space.component.minSize;
  const min = unitMin && {
    width: unitsToPixels(unitMin.width, space.density),
    height: unitsToPixels(unitMin.height, space.density),
  };
  // On a `hug` axis of the slot its box is the content's, not a limit: the component itself is.
  const outer = space.parent?.rect;
  const hug = space.slot?.hug;
  const room = (axis: 'width' | 'height'): number => {
    const own = space.area?.[axis] ?? Infinity;
    if (outer === undefined || hug === undefined) return own;
    return (axis === 'width' ? hug.x : hug.y) ? Math.max(own, outer[axis]) : own;
  };
  const fit = (size: number, minimum: number, available: number): number => {
    const value = Math.max(
      Math.min(Math.round(size), available),
      minimum,
      MIN_STORED_MARKING_SIZE,
    );
    if (value > available)
      fail(space.parent === null ? 'rect-out-of-image' : 'rect-outside-parent');
    return value;
  };
  return {
    width: fit(wanted.width, min?.width ?? 0, room('width')),
    height: fit(wanted.height, min?.height ?? 0, room('height')),
  };
}

export function componentSize(
  p: Project,
  catalog: ComponentCatalog,
  args: Pick<
    PlacementArgs,
    | 'containerId'
    | 'parentId'
    | 'specId'
    | 'typeId'
    | 'size'
    | 'values'
    | 'preview'
    | 'instanceAnchor'
  >,
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Size {
  const space = placementSpace(p, catalog, args, measure, people);
  return fitSize(space, wantedSize(p, space, args, measure, people));
}

/** R0 outside a slot: the size centered on `center` (default, the image center), clamped to the image. */
function centeredRect(
  space: PlacementSpace,
  size: Size,
  center?: { readonly x: number; readonly y: number },
): Rect {
  const at =
    center ??
    (space.image === null
      ? { x: 0, y: 0 }
      : { x: space.image.width / 2, y: space.image.height / 2 });
  const x = Math.round(at.x - size.width / 2);
  const y = Math.round(at.y - size.height / 2);
  const { area } = space;
  if (area === null) return { x, y, ...size };
  return {
    x: clamp(x, area.x, right(area) - size.width),
    y: clamp(y, area.y, bottom(area) - size.height),
    ...size,
  };
}

/** The axes of the slot with `wrap`: main (width in a `row`) and cross, and where the content ends. */
interface WrapAxes {
  readonly row: boolean;
  readonly start: number;
  readonly end: number;
  readonly main: (r: Rect) => number;
  readonly mainStart: (r: Rect) => number;
  readonly mainEnd: (r: Rect) => number;
  readonly crossStart: (r: Rect) => number;
  readonly crossEnd: (r: Rect) => number;
}

function wrapAxes(slot: SlotBox): WrapAxes {
  const row = slot.flow === 'row';
  const { area, padding } = slot;
  return {
    row,
    start: row ? area.x + padding.left : area.y + padding.top,
    end: row ? right(area) - padding.right : bottom(area) - padding.bottom,
    main: (r) => (row ? r.width : r.height),
    mainStart: (r) => (row ? r.x : r.y),
    mainEnd: (r) => (row ? right(r) : bottom(r)),
    crossStart: (r) => (row ? r.y : r.x),
    crossEnd: (r) => (row ? bottom(r) : right(r)),
  };
}

/** Does the new child fit after the last one on its line (main-axis space and `maxPerLine`)? */
function fitsLastLine(
  lastLine: readonly Marking[],
  slot: SlotBox,
  axes: WrapAxes,
  mainSize: number,
): boolean {
  if (slot.maxPerLine !== undefined && lastLine.length >= slot.maxPerLine) return false;
  const used =
    lastLine.reduce((sum, k) => sum + axes.main(k.rect), 0) +
    slot.gap * (lastLine.length - 1);
  return used + slot.gap + mainSize <= axes.end - axes.start + WRAP_EPS;
}

/** Where the child that follows the last one on the same line starts, on the main axis. */
function sameLineMain(
  slot: SlotBox,
  axes: WrapAxes,
  last: Rect,
  mainSize: number,
): number {
  return slot.reverse
    ? axes.mainStart(last) - slot.gap - mainSize
    : axes.mainEnd(last) + slot.gap;
}

/** Does one more line fit without going past `maxLines`? */
function canOpenLine(slot: SlotBox, lines: number): boolean {
  return slot.maxLines === undefined || lines < slot.maxLines;
}

/**
 * R0 in a slot with `wrap` and at least one child: on the last child's line, after it, if it fits (and
 * `maxPerLine` allows); otherwise at the start of the next line, below the last one (or to the right, in a
 * `column`), with the `lineGap`. The children's lines come from the same `breakLines` as the arrangement. In
 * `wrap-reverse` the new line also goes after the last one: Arrange puts the lines in the right order.
 */
function wrapSlotPoint(
  kids: readonly Marking[],
  slot: SlotBox,
  size: Size,
): { x: number; y: number } | undefined {
  const axes = wrapAxes(slot);
  const { lines } = breakLines(
    kids.map((k) => axes.main(k.rect)),
    axes.end - axes.start,
    { gap: slot.gap, maxPerLine: slot.maxPerLine },
  );
  const lastLine = (lines.at(-1) ?? []).map((i) => kids[i] as Marking);
  const lastKid = lastLine.at(-1);
  if (lastKid === undefined) return undefined;
  const mainSize = axes.row ? size.width : size.height;
  const fits = fitsLastLine(lastLine, slot, axes, mainSize);
  // A new line beyond `maxLines` would not be arranged: it follows the single-line flow.
  if (!fits && !canOpenLine(slot, lines.length)) return undefined;
  const main = fits
    ? sameLineMain(slot, axes, lastKid.rect, mainSize)
    : slot.reverse
      ? axes.end - mainSize
      : axes.start;
  const cross = fits
    ? Math.min(...lastLine.map((k) => axes.crossStart(k.rect)))
    : Math.max(...lastLine.map((k) => axes.crossEnd(k.rect))) + slot.lineGap;
  return axes.row ? { x: main, y: cross } : { x: cross, y: main };
}

/** The R0 of a slot with `wrap` (see `wrapSlotPoint`); `undefined` without `wrap`, without a layout or without children. */
function wrappedSlotRect(
  p: Project,
  parent: Marking,
  slot: SlotBox,
  size: Size,
): Rect | undefined {
  if (slot.flow === 'none' || slot.wrap === 'none') return undefined;
  const point = wrapSlotPoint(slot.kids, slot, size);
  return point === undefined
    ? undefined
    : { x: Math.round(point.x), y: Math.round(point.y), ...size };
}

/** The axes of the grid: where the content area starts and how large it is on the tracks, and where the lines start. */
interface GridAxes {
  readonly vertical: boolean;
  readonly tStart: number;
  readonly tContent: number;
  readonly fStart: number;
}

function gridAxes(slot: SlotBox): GridAxes {
  const vertical = slot.grid?.orientation !== 'horizontal';
  const { area, padding } = slot;
  return {
    vertical,
    tStart: vertical ? area.x + padding.left : area.y + padding.top,
    tContent: vertical
      ? area.width - padding.left - padding.right
      : area.height - padding.top - padding.bottom,
    fStart: vertical ? area.y + padding.top : area.x + padding.left,
  };
}

/** The child's extent on the tracks' axis (width in the vertical grid). */
const trackExtent = (axes: GridAxes, r: Rect): number =>
  axes.vertical ? r.width : r.height;

/** The child's extent on the flow line (height in the vertical grid). */
const flowExtent = (axes: GridAxes, r: Rect): number =>
  axes.vertical ? r.height : r.width;

/**
 * In `rtl`, the rectangle mirrored inside the slot's content area (`mirrorX`), as Arrange mirrors
 * the grid; in `ltr`, the rectangle itself.
 */
function mirroredInSlot(slot: SlotBox, rect: Rect): Rect {
  if (slot.direction !== 'rtl') return rect;
  const left = slot.area.x + slot.padding.left;
  const content = slot.area.width - slot.padding.left - slot.padding.right;
  return { ...rect, x: Math.round(mirrorX(rect.x, rect.width, left, content)) };
}

/**
 * R0 in a grid slot: the first cell, in placement order (those of the children already there, plus the
 * first after the last line), whose rectangle, with the new child's size, does not cover any
 * sibling. The flow lines have the extent of the largest child and stack with the `lineGap`, as in
 * Arrange. `layout.reverse` does not count here: Arrange reorders afterward. In `rtl` the cell is the mirrored one
 * (the first sits at the right end), both in the search and in the overlap check.
 */
function gridSlotRect(kids: readonly Marking[], slot: SlotBox, size: Size): Rect {
  const axes = gridAxes(slot);
  const count = trackCount(slot.grid ?? {}, axes.tContent, slot.gap);
  const { cells, lines } = placeCells(
    kids.map(() => 1),
    count,
  );
  const extents = lineExtents(
    cells,
    lines,
    kids.map((kid) => flowExtent(axes, kid.rect)),
  );
  const tops = stackLines([...extents, 0], slot.lineGap, false).tops;
  const tracks = slotTrackGeometry(
    slot.grid?.tracks,
    cells,
    kids.map((kid) => trackExtent(axes, kid.rect)),
    axes.tContent,
    { count, gap: slot.gap },
  );
  const at = (line: number, trackIndex: number): Rect => {
    const t = axes.tStart + tracks.offsetOf(trackIndex);
    const f = axes.fStart + (tops[line] ?? 0);
    const [x, y] = axes.vertical ? [t, f] : [f, t];
    return mirroredInSlot(slot, { x: Math.round(x), y: Math.round(y), ...size });
  };
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < count; i++) {
      const rect = at(line, i);
      if (!kids.some((k) => rectsOverlap(k.rect, rect))) return rect;
    }
  }
  return at(lines, 0);
}

/** R0 in a component with a slot: after the last child on the layout's axis, or at the start of the content (before the `clamp`). */
function slotRect(p: Project, parent: Marking, slot: SlotBox, size: Size): Rect {
  if (slot.flow === 'grid') return gridSlotRect(slot.kids, slot, size);
  const wrapped = wrappedSlotRect(p, parent, slot, size);
  if (wrapped !== undefined) return wrapped;
  const slotBox = slot.area;
  let x = slotBox.x + slot.padding.left;
  let y = slotBox.y + slot.padding.top;
  const last = slot.kids.at(-1);
  if (slot.reverse && slot.flow !== 'none') {
    // `layout.reverse`: the first child touches the end of the slot and the following ones go before the last.
    const column = slot.flow === 'column';
    const edge = column
      ? bottom(slotBox) - slot.padding.bottom
      : right(slotBox) - slot.padding.right;
    const near =
      last === undefined ? edge : (column ? last.rect.y : last.rect.x) - slot.gap;
    if (column) y = near - size.height;
    else x = near - size.width;
  } else if (last !== undefined && slot.flow === 'row') x = right(last.rect) + slot.gap;
  else if (last !== undefined && slot.flow === 'column') y = bottom(last.rect) + slot.gap;
  const across = crossOffset(slot, size);
  if (slot.flow === 'row') y += across;
  else if (slot.flow === 'column') x += across;
  return { x: Math.round(x), y: Math.round(y), ...size };
}

/**
 * Where the new child sits across a row (vertically) or a column (horizontally) of the slot: the slot's
 * `align` (`center`, `end`; `start` and `stretch` stay at the start) inside the content area, as the arrangement
 * does. On a `hug` cross axis the box takes the child's size, so there is nothing to offset.
 */
function crossOffset(slot: SlotBox, size: Size): number {
  const row = slot.flow === 'row';
  if (!row && slot.flow !== 'column') return 0;
  if (row ? slot.hug.y : slot.hug.x) return 0;
  const content = row
    ? slot.area.height - slot.padding.top - slot.padding.bottom
    : slot.area.width - slot.padding.left - slot.padding.right;
  const free = Math.max(0, content - (row ? size.height : size.width));
  if (slot.align === 'center') return free / 2;
  return slot.align === 'end' ? free : 0;
}

/** No free place in the slot: the previous position (the slot's if it fits; otherwise clamped inside the component). */
function clampToParent(parent: Marking, slotBox: Rect, placed: Rect): Rect {
  if (containsRect(slotBox, placed)) return placed;
  const outer = parent.rect;
  return {
    x: clamp(placed.x, outer.x, right(outer) - placed.width),
    y: clamp(placed.y, outer.y, bottom(outer) - placed.height),
    width: placed.width,
    height: placed.height,
  };
}

/**
 * The page of a new canvas instance: the one asked for, else the page of the target (`parentId`) or of
 * `near`; `undefined` when it has no page of its own (a container instance) or none of these applies
 * (the first page, by `createMarking`).
 */
function componentPageId(
  p: Project,
  args: Pick<NewComponentArgs, 'containerId' | 'parentId' | 'pageId' | 'anchor'>,
  near: { readonly id: string } | null,
): string | undefined {
  if (args.containerId !== null) return undefined;
  if (args.pageId !== undefined) return args.pageId;
  const ref = args.parentId ?? args.anchor?.to ?? near?.id ?? null;
  return ref === null ? undefined : projectIndex(p).pageOf.get(ref);
}

/**
 * Rectangle of a new instance, in a free place (stage #1087). R0 is the previous position:
 * without a component with a slot, the component's size centered on `center` (default, the
 * image center) and clamped to the image; on the canvas (`containerId` null), centered on `center` (default
 * `{ x: 0, y: 0 }`), without a limit; in a component with a slot, inside the slot's box, right after the
 * last child on the layout's axis (row: to the right; column: below; with the slot's `gap` and `padding`;
 * with `layout.reverse`, the first at the end of the slot and the following ones before the last), or at the
 * start of the content if the layout is `none` or there are no children (before the `clamp`).
 *
 * If R0 is already free, it is the one. Otherwise it goes to the free place nearest to it (`placementLevel`:
 * inside the smallest marking that contains it and is different from it, or on the image, without covering or
 * coinciding with other markings), with the gap `PLACEMENT_GAP`. With no place in the area, outside a component with a
 * slot the search goes up a level at a time, up to the root (`freeRectGoingUp`); with no place at any level (and in a
 * full slot) it stays at the origin level, clamped to the component with a slot, never contained in or equal to a
 * sibling (`crowdedRectIn`), without error. The floating type (outside the tree) returns R0 without searching.
 */
export function componentPlacement(
  p: Project,
  catalog: ComponentCatalog,
  args: PlacementArgs,
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Rect {
  const space = placementSpace(p, catalog, args, measure, people);
  const size = fitSize(space, wantedSize(p, space, args, measure, people));
  const { parent, slot } = space;
  if (parent === null || slot === null) {
    const r0 = centeredRect(space, size, args.center);
    if (space.floating) return r0;
    // No spot at the level where it would be born: it goes up level by level; with none at any, it
    // stays at the origin level, never contained in or equal to a sibling (decision 4 of #1891).
    const level = placementLevel(p, args.containerId, r0, undefined, args.pageId);
    return (
      freeRectGoingUp(p, args.containerId, level, r0, args.pageId) ??
      crowdedRectIn(level, r0)
    );
  }
  const placed = slotRect(p, parent, slot, size);
  const level = placementLevel(
    p,
    args.containerId,
    placed,
    { parent, area: slot.area },
    args.pageId ?? projectIndex(p).pageOf.get(parent.id),
  );
  const free = freeRectIn(level, placed);
  // Full slot: the previous position, but never contained in or equal to a sibling (3.1): otherwise the settle
  // would make it a child of that one, and not of the slot's component.
  return free ?? crowdedRectIn(level, clampToParent(parent, slot.area, placed));
}

/**
 * The rectangle `rect` is free where `componentPlacement` would put it, at the level that contains it (the one it
 * was found at, going up): it fits in the level's area (the image,
 * the marking that contains it or the box of the slot of `parentId`) and does not overlap any
 * non-floating marking (nor, on the canvas, any container) that crosses the area, except the parent and the ancestors.
 * It gives the test, and whoever wants to warn later, whether the chosen piece ended up free (decision 5).
 */
export function placementIsFree(
  p: Project,
  catalog: ComponentCatalog,
  args: Pick<
    PlacementArgs,
    'containerId' | 'parentId' | 'slot' | 'specId' | 'typeId' | 'drawings' | 'pageId'
  > & {
    readonly rect: Rect;
  },
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): boolean {
  const { slot, parent } = placementSpace(p, catalog, args, measure, people);
  const target =
    parent === null || slot === null ? undefined : { parent, area: slot.area };
  return isFreeInLevel(
    placementLevel(p, args.containerId, args.rect, target, args.pageId),
    args.rect,
  );
}

/** The `preview` of the field if it is a simple value; `undefined` for `table`, `ref`, absent or composite. */
function simplePreview(
  field: SpecAnnotationType['fields'][number],
  component: ComponentFile,
): string | number | null | undefined {
  if (field.type === 'table' || field.type === 'ref') return undefined;
  const preview = component.preview?.[field.key];
  // The rows of a table do not pass through here (the `table` field was already skipped).
  const simple =
    typeof preview === 'string' || typeof preview === 'number' || preview === null;
  return simple ? preview : undefined;
}

/** Whether the field takes the `preview` in this mode (`'required'`: only a required field without a `default`). */
function takesPreview(
  field: SpecAnnotationType['fields'][number],
  mode: PreviewMode,
): boolean {
  return (
    mode === 'all' ||
    (field.required === true && !('default' in field && field.default !== undefined))
  );
}

/**
 * Puts the component's `preview` into the annotation fields that `given` does not specify (the `table`
 * and `ref` fields stay at the `default`). A `preview` that the field does not accept stays at the `default`.
 * In `'required'` mode only the required fields without a `default` take it.
 */
function applyPreview(
  p: Project,
  annotationId: string,
  type: SpecAnnotationType,
  component: ComponentFile,
  given: TypedValues | undefined,
  mode: PreviewMode = 'all',
): Project {
  let next = p;
  for (const [key, preview] of previewEntries(type, component, given, mode)) {
    try {
      next = setFieldValue(next, annotationId, key, preview);
    } catch (error) {
      if (!(error instanceof ModelError)) throw error;
    }
  }
  return next;
}

/**
 * The `[field key, preview value]` pairs a creation writes: the fields `mode` takes that the given values leave alone.
 * A `string` field that declares a `placeholder` is never one of them: it is born empty (decision 3 of #5100).
 */
export function previewEntries(
  type: SpecAnnotationType,
  component: ComponentFile,
  given: TypedValues | undefined,
  mode: PreviewMode = 'all',
): (readonly [string, JsonValue])[] {
  const entries: (readonly [string, JsonValue])[] = [];
  for (const field of type.fields) {
    if (given !== undefined && field.key in given) continue;
    if (!takesPreview(field, mode)) continue;
    if (field.type === 'string' && field.placeholder !== undefined) continue;
    const preview = simplePreview(field, component);
    if (preview !== undefined) entries.push([field.key, preview]);
  }
  return entries;
}

/** A size snapped to its anchor: the rectangle, whether the clamp moved it, and the side used (`anchor.flip`). */
interface SnappedSize {
  readonly rect: Rect;
  readonly clamped: boolean;
  readonly side: AnchorSide;
}

/** The container's image rectangle, none on the canvas. */
function boundsOf(container: ProjectContainer | undefined): Rect | undefined {
  return container === undefined ? undefined : imagePixelRect(container);
}

/** `size` attached to `target`, clamped inside `bounds` (the container's image; none on the canvas). */
function snapInto(
  target: Rect,
  size: Size,
  anchor: ResolvedMarkingAnchor,
  direction: ReadingDirection,
  bounds: Rect | undefined,
): SnappedSize {
  const side = usedAnchorSide(target, size, anchor, direction, bounds);
  const wanted = anchoredRect(target, size, anchor, direction, bounds);
  return bounds === undefined
    ? { rect: wanted, clamped: false, side }
    : { ...clampedInto(wanted, bounds), side };
}

/** How many times the creation measures with the anchor before it stops (decision 7 of #1893). */
const ANCHOR_MEASURES = 3;

/**
 * The rectangle of a new anchored instance, without creating anything (the MCP and `addComponentMarking`): the
 * measured size (`componentSize`, with the `values`) attached to the anchor (`anchoredRect`, with the
 * defaults of `anchorDefaults` and the space's density and direction), clamped to the container's image
 * with a warning (`arrange.outside`). The size is measured with the `$anchor.*` read at the box it ends up
 * in (it repeats until the size repeats, at most 3 measures with the anchor). The anchor is checked as in
 * `setMarkingAnchor`.
 */
export function componentAnchoredPlacement(
  p: Project,
  catalog: ComponentCatalog,
  args: Pick<
    NewComponentArgs,
    | 'markingId'
    | 'containerId'
    | 'parentId'
    | 'specId'
    | 'typeId'
    | 'values'
    | 'preview'
    | 'name'
    | 'anchorDefaults'
    | 'pageId'
  > & { readonly anchor: MarkingAnchor },
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): { readonly rect: Rect; readonly warnings: readonly ModelMessage[] } {
  const target = checkAnchorTarget(
    p,
    args.markingId,
    args.containerId,
    args.anchor,
    componentPageId(p, { ...args, anchor: args.anchor }, null) ?? null,
  );
  const density = effectiveDensity(p, args.containerId);
  const direction = effectiveDirection(p, args.containerId);
  const resolved = resolveMarkingAnchor(args.anchor, args.anchorDefaults, density);
  const container =
    args.containerId === null
      ? undefined
      : projectIndex(p).containers.get(args.containerId);
  /** The size attached to the anchor, clamped to the container's image (and whether it had to be). */
  const bounds = boundsOf(container);
  const snap = (size: Size): SnappedSize =>
    snapInto(target.rect, size, resolved, direction, bounds);
  // The `$anchor.*` enters the measure (a size that depends on the anchor measures on the branch it draws).
  // The instance's `rect` does not exist yet: it measures once without the anchor, snaps that size, and then
  // repeats (reads the anchor at the last snapped and clamped box, measures, snaps) until the size repeats,
  // at most `ANCHOR_MEASURES` times (decision 7 of #1893). A size that depends on `$anchor.side`, `.width` and
  // `.height` converges at once; one that depends on `.x`/`.y` is born at the box it draws at, or, if it
  // never settles, at the box of the last measure.
  let size = componentSize(p, catalog, args, measure, people);
  let placed = snap(size);
  for (let measured = 0; measured < ANCHOR_MEASURES; measured++) {
    const instanceAnchor = anchorValues({
      rect: placed.rect,
      anchorRect: target.rect,
      side: placed.side,
      defaults: { side: resolved.side },
      density,
    });
    const next = componentSize(p, catalog, { ...args, instanceAnchor }, measure, people);
    if (next.width === size.width && next.height === size.height) break;
    size = next;
    placed = snap(size);
  }
  const { rect, clamped } = placed;
  if (container === undefined || !clamped) return { rect, warnings: [] };
  const label = args.name ?? args.markingId;
  const where = container.name ?? container.id;
  return { rect, warnings: [outsideWarning(label, where)] };
}

/** The slot keys of a materialized parent that has several (the others never store a slot), or `[]`. */
function namedSlotsOf(p: Project, catalog: ComponentCatalog, parent: Marking): string[] {
  const drawn = drawnWithSlots(
    p,
    markingComponent(p, catalog, parent.id),
    parent.containerId,
  );
  const keys = drawn === null ? [] : componentSlots(drawn.component).map(slotKey);
  return keys.length > 1 ? keys : [];
}

/**
 * The slot each child of a materialized parent is in, as the drawing assigns it (`assignSlots`: the stored one,
 * else the one the geometry gives; a child with no stored slot reads today's assignment), by child id: only a
 * parent with several slots has any; empty otherwise.
 */
export function slotAssignment(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  parentId: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  const parent = projectIndex(p).markings.get(parentId);
  if (parent === undefined) return out;
  const mc = markingComponent(p, catalog, parentId);
  const drawn = drawnWithSlots(p, mc, parent.containerId);
  if (mc === null || drawn === null || namedSlotsOf(p, catalog, parent).length === 0) {
    return out;
  }
  const scene = sceneOfSlots(
    p,
    catalog,
    parent,
    mc,
    drawn,
    measure,
    undefined,
    undefined,
    people,
  );
  for (const [key, kids] of scene.kids) for (const kid of kids) out.set(kid.id, key);
  return out;
}

/**
 * Reads the slot a child of a materialized parent is in (`slotAssignment`): only a parent with several slots has
 * one to read; `undefined` otherwise. The structure operations write it
 * along with the parent when the catalog is at hand (stage #3087, decision 2).
 */
export function slotReader(
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): SlotReader {
  return (p, parentId, childId) =>
    slotAssignment(p, catalog, measure, parentId, people).get(childId);
}

/**
 * The new component marking, with no named parent, is materialized (stage #3087): it already took the parent the geometry gives, of either
 * nature (the creation rule, in `addTypedAnnotation`); the parent the caller named replaces it. The slot goes
 * along when the parent has several: the one asked for, else the one the geometry gives.
 */
function storeStructure(
  created: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  args: NewComponentArgs,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Project {
  const marking = markingOf(created, args.markingId);
  const parentId = args.parentId ?? marking.parentId;
  if (parentId === null) return created;
  const parent = markingOf(created, parentId);
  const staged: Project = {
    ...created,
    markings: created.markings.map((m) => (m.id === marking.id ? { ...m, parentId } : m)),
  };
  const keys = namedSlotsOf(staged, catalog, parent);
  const asked = args.parentId === null ? undefined : args.slot;
  if (asked !== undefined && keys.length > 0 && !keys.includes(asked)) {
    fail('invalid-parent', asked);
  }
  const slot =
    asked !== undefined && keys.length > 0
      ? asked
      : slotReader(catalog, measure, people)(staged, parentId, marking.id);
  const stored: Project =
    slot === undefined
      ? staged
      : {
          ...staged,
          markings: staged.markings.map((m) =>
            m.id === marking.id ? { ...m, slot } : m,
          ),
        };
  return settleFrom(created, stored);
}

/**
 * The new marking, appended with the named parent. A decorative one is born first among its siblings, which
 * today is decided at the observation stage (`createMarking`): that path keeps its first settle, so the order
 * stays the one it always had; the others skip it.
 */
function appendInSlot(
  p: Project,
  newArgs: NewMarkingArgs,
  options: RectOptions,
  parentId: string,
): Project {
  if (newArgs.decorative !== true) {
    const marking = { ...newMarking(p, newArgs, options), parentId };
    return { ...p, markings: [...p.markings, marking] };
  }
  const created = createMarking(p, newArgs, options);
  return {
    ...created,
    markings: created.markings.map((m) => (m.id === newArgs.id ? { ...m, parentId } : m)),
  };
}

/**
 * The creation of a component marking inside a named parent (stage #4508, SC3): one staged project and one
 * settle. The new marking is materialized (stage #3087), so its parent is the one the caller named and its slot is
 * the one asked for, else the one `slotReader` gives on the staged project; nothing is chosen by geometry, and
 * the settle of `createMarking`, the nature pass and the structure's own would only repeat this one.
 */
function createInSlot(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  args: NewComponentArgs,
  newArgs: NewMarkingArgs,
  options: RectOptions,
  typed: NewTypedAnnotationArgs,
  people?: PeopleLookup,
): Project {
  const parentId = args.parentId ?? fail('invalid-parent', args.markingId);
  const born = appendInSlot(p, newArgs, options, parentId);
  const marking = markingOf(born, newArgs.id);
  const staged = withTypedAnnotation(born, typed);
  const keys = namedSlotsOf(staged, catalog, markingOf(staged, parentId));
  if (args.slot !== undefined && keys.length > 0 && !keys.includes(args.slot)) {
    fail('invalid-parent', args.slot);
  }
  const slot =
    args.slot !== undefined && keys.length > 0
      ? args.slot
      : slotReader(catalog, measure, people)(staged, parentId, marking.id);
  const stored: Project =
    slot === undefined
      ? staged
      : {
          ...staged,
          markings: staged.markings.map((m) =>
            m.id === marking.id ? { ...m, slot } : m,
          ),
        };
  const min = options.minSize ?? null;
  return settleFrom(p, stored, {
    minSizeOf: (id) => (id === marking.id ? min : null),
  });
}

/**
 * Creates the marking and the typed annotation that draws it, in a single operation (the store makes one
 * undo entry). `parentId` is the target component with a slot where the instance is positioned;
 * the new marking is materialized, so the parent the caller names is the one stored (the settle
 * no longer picks it by geometry, stage #3087). The annotation goes in the project layer that came from the layer of the
 * type's specialization, with the component's `preview` in the fields that `args.values` does not
 * specify and the values of `args.values` on top (`table` and `ref` fields stay at the `default`). The component's minimum
 * size applies from the creation.
 */
export function addComponentMarking(
  p: Project,
  catalog: ComponentCatalog,
  args: NewComponentArgs,
  measure: TextMeasurer,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Project {
  const { component, type, layerId } = resolveType(p, catalog, args.specId, args.typeId);
  const layer =
    projectLayerFor(p, args.specId, layerId) ?? fail('type-not-in-layer', args.typeId);
  // The anchor is checked before creating anything (the invariant's errors); after the settle, only the
  // space may have changed and then it is released (`setNewMarkingAnchor`).
  if (args.anchor) {
    checkAnchorTarget(
      p,
      args.markingId,
      args.containerId,
      args.anchor,
      componentPageId(p, args, null) ?? null,
    );
  }
  // Floating type (decision 10): a floating marking is born on the canvas, outside the belonging.
  const floating = type.floating === true;
  const defaultSize = (): Size =>
    componentSize(
      p,
      catalog,
      {
        containerId: null,
        parentId: null,
        specId: args.specId,
        typeId: args.typeId,
        ...(args.values ? { values: args.values } : {}),
        ...(args.preview ? { preview: args.preview } : {}),
      },
      measure,
      people,
    );
  if (floating && (args.containerId !== null || args.parentId !== null)) {
    fail('invalid-space', args.typeId);
  }
  const near = floating && args.near && !args.rect ? args.near : null;
  const pageId = componentPageId(p, args, near);
  const rect =
    args.rect ??
    (args.anchor
      ? componentAnchoredPlacement(
          p,
          catalog,
          { ...args, anchor: args.anchor },
          measure,
          people,
        ).rect
      : null) ??
    (near ? placeFloatingNear(p, near, defaultSize()) : null) ??
    componentPlacement(
      p,
      catalog,
      {
        containerId: args.containerId,
        parentId: args.parentId,
        ...(pageId === undefined ? {} : { pageId }),
        ...(args.slot === undefined ? {} : { slot: args.slot }),
        specId: args.specId,
        typeId: args.typeId,
        ...(args.center ? { center: args.center } : {}),
        ...(args.values ? { values: args.values } : {}),
        ...(args.preview ? { preview: args.preview } : {}),
        ...(args.drawings ? { drawings: args.drawings } : {}),
      },
      measure,
      people,
    );
  if (args.parentId !== null) {
    const parent = markingOf(p, args.parentId);
    // The same edge the settle accepts (`validEdge`): otherwise it would drop the parent without an error.
    if (
      parent.containerId !== args.containerId ||
      parent.pageId !== (pageId ?? null) ||
      parent.floating ||
      parent.decorative
    )
      fail('invalid-parent', parent.id);
  }

  const newArgs: NewMarkingArgs = {
    id: args.markingId,
    containerId: args.containerId,
    ...(pageId === undefined ? {} : { pageId }),
    rect,
    ...(args.name !== undefined ? { name: args.name } : {}),
    ...(floating ? { floating: true } : {}),
    ...((args.decorative ?? type.decorative === true) ? { decorative: true } : {}),
  };
  const options = {
    minSize: componentFileMinSize(component, effectiveDensity(p, args.containerId)),
  };
  const typed = {
    id: args.annotationId,
    markingId: args.markingId,
    layerId: layer.id,
    type: { specId: args.specId, typeId: args.typeId },
  };
  let next =
    args.parentId === null
      ? storeStructure(
          addTypedAnnotation(createMarking(p, newArgs, options), typed),
          catalog,
          measure,
          args,
          people,
        )
      : createInSlot(p, catalog, measure, args, newArgs, options, typed, people);
  next = applyPreview(
    next,
    args.annotationId,
    type,
    component,
    args.values,
    args.preview,
  );
  for (const [key, value] of Object.entries(args.values ?? {})) {
    next = setFieldValue(next, args.annotationId, key, value);
  }
  // A new instance whose library declares size fields starts with them written (stage #3136, decision 15).
  next = writeEmptySizeFields(next, catalog, [args.markingId], people);
  // The settle may have put the new one in a different space than the target: the anchor is released, the creation does not fail.
  return args.anchor ? setNewMarkingAnchor(next, args.markingId, args.anchor) : next;
}

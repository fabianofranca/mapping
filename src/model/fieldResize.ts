import {
  componentMinSize,
  markingComponent,
  type ComponentCatalog,
} from './componentCatalog';
import { drawingValues } from './componentValues';
import { DEFAULT_LABEL_TEXTS } from './refs';
import type { PeopleLookup } from './mentions';
import { componentForDrawing, measuringAnchor } from './drawingMode';
import { isPlainNone, resolveSlotLayout } from './components/arrange';
import { componentSlots, slotKey } from './components/slots';
import { resolveWeightLimits, type SizingAxis } from './components/sizing';
import { effectiveDensity, unitsToPixels } from './density';
import { fail } from './errors';
import { MIN_STORED_MARKING_SIZE, bottom, clamp, right } from './geometry';
import { canEditMarkingGeometry } from './locks';
import { markingBounds, setMarkingRect, type RectOptions } from './markings';
import { projectIndex } from './projectIndex';
import { sizeFieldsOf } from './sizeFields';
import { setFieldValues } from './typed';
import type { JsonValue, Marking, Project, Rect } from './types';

// Resizing by a field (stage #3136, MZ4, decision 19): a materialized marking is always the size its materialization
// gives, so the only way to change that size is to edit the number field its `sizing` reads. `sizeFieldsOf` names the
// axes that have one (the canvas shows handles on those only); `resizeByField` turns a rectangle (a handle's drag, or
// a value typed in Details) into the field values, in component units, within the floors and the root's ceiling.

export { sizeFieldsOf };

/** Which axes of a marking are resized by a field (the canvas shows handles on those only). */
export interface ResizeAxes {
  readonly width?: boolean;
  readonly height?: boolean;
}

/** The least a stored marking can be, on both axes (the floor of a component with no `minSize`). */
const MIN_STORED = { width: MIN_STORED_MARKING_SIZE, height: MIN_STORED_MARKING_SIZE };

const AXES: readonly SizingAxis[] = ['width', 'height'];
const START = { width: 'x', height: 'y' } as const;

/** The root's `maxWidth`/`maxHeight` of the marking's component, in component units (`Infinity` without one). */
function ceilingUnits(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  axis: SizingAxis,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): number {
  const mc = markingComponent(p, catalog, markingId);
  const marking = projectIndex(p).markings.get(markingId);
  if (mc === null || marking === undefined) return Infinity;
  // The same component, tokens and reserved values as the layout reads the ceiling with (and `sizeFieldsOf` the axes).
  const drawn = componentForDrawing(
    p,
    mc.component,
    marking.containerId,
    mc.specId,
    mc.annotation,
  );
  const { values } = drawingValues(
    p,
    mc.annotation,
    mc.type,
    DEFAULT_LABEL_TEXTS,
    people,
    { component: mc.component },
  );
  return resolveWeightLimits(mc.component, values, axis, drawn.tokens, {
    anchor: measuringAnchor(p, marking, mc.component),
    direction: drawn.direction,
    container: drawn.container,
  }).max;
}

/**
 * The units a requested size in pixels becomes: `round(px ÷ density)`, no lower than the floor (the component's
 * `minSize` and the root's `minWidth`/`minHeight`, already in pixels) and no higher than the root's ceiling (units).
 */
function unitsFor(
  pixels: number,
  density: number,
  floorPixels: number,
  ceiling: number,
): number {
  const floorUnits = Math.max(1, Math.ceil(floorPixels / density - 1e-9));
  const high = Number.isFinite(ceiling)
    ? Math.max(floorUnits, Math.floor(ceiling))
    : Infinity;
  return clamp(Math.round(pixels / density), floorUnits, high);
}

/** One axis of the new rectangle: the size the field gives and where the axis starts. */
interface AxisResult {
  readonly start: number;
  readonly size: number;
  readonly units: number;
}

/**
 * The axis of a drag: its field's new value and the start. A drag from the west or north edge moves the start and
 * keeps the opposite edge (the far one), also when the density's rounding or a floor changes the size.
 */
function resizedAxis(
  p: Project,
  catalog: ComponentCatalog,
  marking: Marking,
  rect: Rect,
  axis: SizingAxis,
  density: number,
  floorPixels: number,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): AxisResult {
  const start = START[axis];
  const farEdge = marking.rect[start] + marking.rect[axis];
  const units = unitsFor(
    rect[axis],
    density,
    floorPixels,
    ceilingUnits(p, catalog, marking.id, axis, people),
  );
  const size = Math.max(MIN_STORED_MARKING_SIZE, unitsToPixels(units, density));
  const fromFarEdge =
    rect[start] + rect[axis] === farEdge && rect[start] !== marking.rect[start];
  return { start: fromFarEdge ? farEdge - size : rect[start], size, units };
}

/**
 * The new rectangle inside the marking's bounds (a component past the image edge is the layout's to slide back).
 * `null` when the bounds cannot hold the floor (a library edited after the marking was drawn): no rectangle is valid,
 * so the field is written and the rectangle is the layout's.
 */
function insideBounds(
  p: Project,
  markingId: string,
  rect: Rect,
  floor: { readonly width: number; readonly height: number },
): Rect | null {
  const bounds = markingBounds(p, markingId);
  if (bounds === null) return rect;
  if (bounds.width < floor.width || bounds.height < floor.height) return null;
  const width = Math.min(rect.width, bounds.width);
  const height = Math.min(rect.height, bounds.height);
  return {
    x: clamp(rect.x, bounds.x, right(bounds) - width),
    y: clamp(rect.y, bounds.y, bottom(bounds) - height),
    width,
    height,
  };
}

/** What a resize works out for the axes it asks for: each one's new size, start and field value. */
type AxisResults = Partial<Record<SizingAxis, AxisResult>>;

/** The rectangle after the resize: the asked axes at their new start and size, the others as they were. */
function rectAfter(marking: Marking, next: AxisResults): Rect {
  return {
    x: next.width?.start ?? marking.rect.x,
    y: next.height?.start ?? marking.rect.y,
    width: next.width?.size ?? marking.rect.width,
    height: next.height?.size ?? marking.rect.height,
  };
}

/**
 * Writes the new field values that differ from the annotation's current ones (one project change). The same
 * `Project` when there is nothing to write (a drag stopped by a floor or the ceiling where it already was).
 */
function writeFields(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  fields: Partial<Record<SizingAxis, string>>,
  next: AxisResults,
): Project {
  const drawn = markingComponent(p, catalog, markingId);
  if (drawn === null) return p;
  const values: Record<string, JsonValue> = {};
  for (const axis of AXES) {
    const key = fields[axis];
    const result = next[axis];
    if (
      key !== undefined &&
      result !== undefined &&
      drawn.annotation.values?.[key] !== result.units
    )
      values[key] = result.units;
  }
  return Object.keys(values).length === 0
    ? p
    : setFieldValues(p, drawn.annotation.id, values);
}

/**
 * Resizes the marking by writing the number fields its `sizing` reads (decision 19 of #3136): each axis that has a
 * field takes `round(pixels ÷ density)` of `rect`, within the floor (`minSize`, root `minWidth`/`minHeight`) and the
 * root's `maxWidth`/`maxHeight`, and the marking's rectangle follows (so a preview with no layout shows the same).
 * An axis with no field keeps its size and start. A west or north drag keeps the opposite edge.
 *
 * The same `Project` when the marking draws no component, has no field axis, or `rect` asks for no new size on
 * those axes. A locked marking (its own or an ancestor's lock) fails with `locked`; the layout of a locked marking
 * still runs (decision 18), only this person's resize is refused.
 */
export function resizeByField(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  rect: Rect,
  options?: RectOptions,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Project {
  const marking = projectIndex(p).markings.get(markingId) ?? fail('not-found', markingId);
  const fields = sizeFieldsOf(p, catalog, markingId, people);
  const asked = AXES.filter(
    (axis) => fields[axis] !== undefined && rect[axis] !== marking.rect[axis],
  );
  if (asked.length === 0) return p;
  if (!canEditMarkingGeometry(p, markingId)) fail('locked', markingId);
  const floor = componentMinSize(p, catalog, markingId, undefined, people) ?? MIN_STORED;
  const density = effectiveDensity(p, marking.containerId);
  const next: AxisResults = {};
  for (const axis of asked)
    next[axis] = resizedAxis(
      p,
      catalog,
      marking,
      rect,
      axis,
      density,
      floor[axis],
      people,
    );
  const written = writeFields(p, catalog, markingId, fields, next);
  const wanted = insideBounds(written, markingId, rectAfter(marking, next), floor);
  if (wanted === null) return written;
  return setMarkingRect(written, markingId, wanted, {
    ...options,
    minSize: options?.minSize ?? floor,
  });
}

/**
 * Is the marking's position decided by the layout of the slot it is in (decision 19 of #3136)? True for a child of a
 * slot that arranges (`row`, `column`, `grid` or aligned `none`): its x and y are the layout's, so Details shows them
 * read-only. False for a marking loose in its container or on the canvas, for an observation parent, and for a child
 * of a plain `none` slot (it keeps the offset it was dropped at, which a person can still change).
 */
export function placedByLayout(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): boolean {
  const marking = projectIndex(p).markings.get(markingId);
  if (marking === undefined || marking.parentId === null) return false;
  const parent = markingComponent(p, catalog, marking.parentId);
  if (parent === null) return false;
  const slots = componentSlots(parent.component);
  const slot =
    marking.slot !== undefined
      ? slots.find((s) => slotKey(s) === marking.slot)
      : slots.length === 1
        ? slots[0]
        : undefined;
  if (slot === undefined) return false;
  const { values } = drawingValues(
    p,
    parent.annotation,
    parent.type,
    DEFAULT_LABEL_TEXTS,
    people,
    { component: parent.component },
  );
  const layout = resolveSlotLayout(slot, values, parent.component.formatVersion);
  return !isPlainNone(layout);
}

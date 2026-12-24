import {
  markingComponent,
  markingSlotOffers,
  type ComponentCatalog,
} from './componentCatalog';
import { drawingValues } from './componentValues';
import { DEFAULT_LABEL_TEXTS } from './refs';
import type { PeopleLookup } from './mentions';
import { componentForDrawing, measuringAnchor } from './drawingMode';
import { resolveSizing, resolveSizingFields, type SizingAxis } from './components/sizing';
import { effectiveDensity } from './density';
import { describeValue } from './components/layoutValues';
import { templateMessage } from './messages';
import type { ModelMessage } from './modelMessage';
import { ModelError } from './errors';
import { projectIndex } from './projectIndex';
import { isEmptyValue, setFieldValues } from './typed';
import type { JsonValue, Marking, Project } from './types';

// The numeric fields a materialized marking's `sizing` is (stage #3136, decision 15): `sizeFieldsOf` names them,
// and `writeEmptySizeFields` gives an empty one the current size, rounded and in component units, before the
// layout reads it (a rectangle drawn or stretched by hand keeps its size once its library declares the field).

/** The `sizing` axes of the marking that read a `number` field of its type, by field key. */
export function sizeFieldsOf(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Partial<Record<SizingAxis, string>> {
  const mc = markingComponent(p, catalog, markingId);
  const marking = projectIndex(p).markings.get(markingId);
  if (mc === null || marking === undefined) return {};
  const drawn = componentForDrawing(
    p,
    mc.component,
    marking.containerId,
    mc.specId,
    mc.annotation,
  );
  const values = drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
    component: mc.component,
    slotOffers: markingSlotOffers(p, catalog, marking.id, mc, people),
  }).values;
  const found = resolveSizingFields(drawn.component, values, drawn.tokens, {
    anchor: measuringAnchor(p, marking, mc.component),
    direction: drawn.direction,
    container: drawn.container,
  });
  const out: Partial<Record<SizingAxis, string>> = {};
  for (const axis of ['width', 'height'] as const) {
    const key = found[axis];
    const field =
      key === undefined ? undefined : mc.type.fields.find((f) => f.key === key);
    if (key !== undefined && field?.type === 'number') out[axis] = key;
  }
  return out;
}

/**
 * Writes `round(current size ÷ density)` into each empty `number` field a member's `sizing` axis reads (an axis
 * with a `default` is not empty). Returns the same `Project` when there is nothing to write.
 */
export function writeEmptySizeFields(
  p: Project,
  catalog: ComponentCatalog,
  ids: readonly string[],
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Project {
  let next = p;
  for (const id of ids) {
    const fields = sizeFieldsOf(next, catalog, id, people);
    if (fields.width === undefined && fields.height === undefined) continue;
    next = writeOne(next, catalog, id, fields, people);
  }
  return next;
}

function writeOne(
  p: Project,
  catalog: ComponentCatalog,
  id: string,
  fields: Partial<Record<SizingAxis, string>>,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Project {
  const mc = markingComponent(p, catalog, id);
  const marking = projectIndex(p).markings.get(id);
  if (mc === null || marking === undefined) return p;
  const write = emptyAxes(p, catalog, mc, marking, fields, people);
  if (Object.keys(write).length === 0) return p;
  try {
    return setFieldValues(p, mc.annotation.id, write);
  } catch (error) {
    // A value the field refuses (its `min`/`max`) leaves the axis on the `size`.
    if (error instanceof ModelError) return p;
    throw error;
  }
}

/** `round(current size ÷ density)` of each axis whose field is empty: the axis fell back to the `size` silently. */
function emptyAxes(
  p: Project,
  catalog: ComponentCatalog,
  mc: NonNullable<ReturnType<typeof markingComponent>>,
  marking: Marking,
  fields: Partial<Record<SizingAxis, string>>,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): Record<string, JsonValue> {
  const drawn = componentForDrawing(
    p,
    mc.component,
    marking.containerId,
    mc.specId,
    mc.annotation,
  );
  const resolved = resolveSizing(
    drawn.component,
    drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
      component: mc.component,
      slotOffers: markingSlotOffers(p, catalog, marking.id, mc, people),
    }).values,
    drawn.tokens,
    {
      anchor: measuringAnchor(p, marking, mc.component),
      direction: drawn.direction,
      container: drawn.container,
    },
  );
  const density = effectiveDensity(p, marking.containerId);
  const write: Record<string, JsonValue> = {};
  for (const axis of ['width', 'height'] as const) {
    const key = fields[axis];
    if (key === undefined || resolved[axis].source !== 'size') continue;
    if (isEmptyValue(mc.annotation.values?.[key]))
      write[key] = Math.round(marking.rect[axis] / density);
  }
  return write;
}

/**
 * The warnings of the `sizing` fields whose value is not a number (the drawing drops it and the axis falls back
 * to the `size`): `invalid value in sizing.<axis>: <value>`, as the engine words it for any invalid axis value.
 */
export function sizeFieldWarnings(
  p: Project,
  catalog: ComponentCatalog,
  id: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): readonly ModelMessage[] {
  const fields = sizeFieldsOf(p, catalog, id, people);
  const mc = markingComponent(p, catalog, id);
  if (mc === null || (fields.width === undefined && fields.height === undefined))
    return [];
  const values = drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
    component: mc.component,
    slotOffers: markingSlotOffers(p, catalog, id, mc, people),
  }).values;
  const out: ModelMessage[] = [];
  for (const axis of ['width', 'height'] as const) {
    const key = fields[axis];
    const raw = key === undefined ? undefined : mc.annotation.values?.[key];
    if (key === undefined || isEmptyValue(raw) || !isEmptyValue(values[key] as JsonValue))
      continue;
    out.push(
      templateMessage('engine.invalidValue', {
        label: `sizing.${axis}`,
        value: describeValue(raw),
      }),
    );
  }
  return out;
}

/** Every `$field` name an expression tree cites, in any branch (`$switch` cases, `$if` branches, operands). */
function citedFields(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) citedFields(item, out);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (key === '$field' && typeof value === 'string') out.add(value);
    else citedFields(value, out);
  }
}

/**
 * The `number` fields of the type that the component's `sizing` reads through a `$field`, in any branch (stage #5100,
 * decision 10). A static scan: it does not depend on the values, so a field read only in one branch (the compact note's
 * Height) is named too. Details leaves these fields out of the list; **Marking** › **Size** edits them.
 */
export function sizingFieldKeys(
  component: { readonly sizing?: unknown },
  type: { readonly fields: readonly { readonly key: string; readonly type: string }[] },
): ReadonlySet<string> {
  const cited = new Set<string>();
  citedFields(component.sizing, cited);
  const numbers = new Set(
    type.fields.filter((f) => f.type === 'number').map((f) => f.key),
  );
  return new Set([...cited].filter((key) => numbers.has(key)));
}

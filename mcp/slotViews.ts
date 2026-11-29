import {
  markingComponent,
  projectIndex,
  slotParam,
  specTypeSlots,
  typeSlots,
  type ComponentFile,
  type Marking,
  type Spec,
  type SpecAnnotationType,
} from '../src/model';
import { projectDrawings } from './drawings';
import type { Refs } from './items';

// The named slots in the reads (stage #1080, SL5, decision 12): the slots of a type (with `accepts` resolved, `max`
// and the parameter of each platform) and what a marking holds in them or sits in. A slot without `id` (the
// component of a single slot, as before) shows nothing: the answers stay the ones of before.

type Json = Record<string, unknown>;

/**
 * The slots of a type with an `id`, in the template's order: `{ id, name, description?, accepts, max, parameters? }`.
 * `accepts` is the resolved list of type ids (`null`: any type with a component), `max` the number of children
 * (`null`: no limit) and `parameters` the parameter of each platform that has a `code` for the type. `null`
 * when the component has no slot with an `id`.
 */
export function typeSlotsView(
  spec: Spec,
  type: SpecAnnotationType,
  component: ComponentFile | undefined,
): Json[] | null {
  if (component === undefined) return null;
  const slots = specTypeSlots(spec, type.id, component).filter((slot) => slot.id !== '');
  if (slots.length === 0) return null;
  const platforms = Object.entries(type.code ?? {});
  return slots.map((slot) => ({
    id: slot.id,
    name: slot.name,
    ...(slot.description === undefined ? {} : { description: slot.description }),
    accepts: slot.accepts === undefined ? null : [...slot.accepts],
    max: slot.max ?? null,
    ...(platforms.length === 0
      ? {}
      : {
          parameters: Object.fromEntries(
            platforms.map(([platform, code]) => [platform, slotParam(code, slot.id)]),
          ),
        }),
  }));
}

/** The shown name of each slot of the marking's type (the declared `name`, else the label, else the id), by id. */
function declaredNames(refs: Refs, marking: Marking): Map<string, string> {
  const drawn = markingComponent(refs.project, refs.loaded.catalog, marking.id);
  if (drawn === null) return new Map();
  const slots = typeSlots(refs.project, drawn.specId, drawn.typeId, drawn.component);
  return new Map(slots.map((slot) => [slot.id, slot.name]));
}

/**
 * `slots` of the marking that draws a component with named slots: `{ id, name, children, fallback }` per slot,
 * `children` as references in the order of the siblings, `fallback` for "the slot shows its default
 * content" and `hidden` for a slot hidden by `visible` that still holds children (#1978). Empty object when the marking has no slot with an `id`.
 */
export function markingSlotsView(refs: Refs, marking: Marking): Json {
  const drawing = projectDrawings(refs.loaded).get(marking.id);
  const slots = drawing?.slots.filter((slot) => slot.id !== '') ?? [];
  if (slots.length === 0) return {};
  const names = declaredNames(refs, marking);
  return {
    slots: slots.map((slot) => ({
      id: slot.id,
      name: names.get(slot.id) ?? slot.name,
      children: slot.children.map((id) => refs.ref('m', id)),
      fallback: slot.fallback,
      ...(slot.hidden ? { hidden: true } : {}),
    })),
  };
}

/**
 * `slot` of a child marking: `{ id, name }` of the slot its mother holds it in (and `slotStored`: whether the slot is
 * written in the project or only read from the geometry), or `null` when the mother's slot
 * has no `id` or no slot receives the child. Empty object when the mother is not a component with slots.
 */
export function childSlotView(refs: Refs, marking: Marking): Json {
  const drawing =
    marking.parentId === null
      ? undefined
      : projectDrawings(refs.loaded).get(marking.parentId);
  if (drawing === undefined || drawing.slots.every((slot) => slot.id === '')) return {};
  // `slotStored`: the slot is the one written in the project; `false` while it is only read from the geometry.
  const slotStored = marking.slot !== undefined;
  const id = drawing.slotOf.get(marking.id) ?? '';
  const slot = id === '' ? undefined : drawing.slots.find((s) => s.id === id);
  if (slot === undefined) return { slot: null, slotStored };
  const mother = projectIndex(refs.project).markings.get(marking.parentId!)!;
  const names = declaredNames(refs, mother);
  return { slot: { id: slot.id, name: names.get(slot.id) ?? slot.name }, slotStored };
}

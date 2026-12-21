import type { AnchorDefaultsUnits } from './anchorPlacement';
import { markingComponent, type ComponentCatalog } from './componentCatalog';
import { fileAnchorDefaults } from './components/anchor';
import type { FieldValues } from './components/componentFormat';
import { defaultValues } from './libraryDrawing';
import { findSpecType } from './specLookup';
import type { AnnotationTypeRef, Marking, Project } from './types';
import { drawingValues } from './componentValues';

// The snap defaults declared by the component (`anchor` at the file root), in the format that
// `snapToAnchor` and the new anchored instance read (`options.defaults`/`anchorDefaults`): the
// `offset` is in component UNITS (whoever uses it multiplies by the density).

/**
 * The defaults of the `specId/typeId` type (for the instance that does not exist yet). An `offset` by expression
 * reads `values`: the creation's values when the caller has them (see `creationAnchorValues`), else none (the
 * fields are empty).
 */
export function typeAnchorDefaults(
  catalog: ComponentCatalog,
  specId: string,
  typeId: string,
  values?: FieldValues,
): AnchorDefaultsUnits | undefined {
  const file = catalog.get(specId)?.byType.get(typeId);
  return file === undefined ? undefined : fileAnchorDefaults(file, values);
}

/**
 * The values a new instance of `ref` starts with: the type's defaults, over which the creation's own simple values
 * (text, number, `null`) go. `undefined` when the type is not in the project.
 */
export function creationAnchorValues(
  p: Project,
  ref: AnnotationTypeRef,
  given?: Readonly<Record<string, unknown>>,
): FieldValues | undefined {
  const resolved = findSpecType(p, ref);
  if (resolved === null) return undefined;
  const values: Record<string, FieldValues[string]> = { ...defaultValues(resolved.type) };
  for (const [key, value] of Object.entries(given ?? {}))
    if (value === null || typeof value === 'string' || typeof value === 'number')
      values[key] = value;
    else if (typeof value === 'boolean') values[key] = value ? 'true' : 'false';
  return values;
}

/**
 * Gives the component defaults of each marking in the project: serves as the `options.defaults` of
 * `snapToAnchor`. A marking with no component, or whose component has no `anchor`, yields `undefined`.

 */
export function markingAnchorDefaults(
  p: Project,
  catalog: ComponentCatalog,
): (marking: Marking) => AnchorDefaultsUnits | undefined {
  return (marking) => {
    const mc = markingComponent(p, catalog, marking.id);
    return mc === null
      ? undefined
      : fileAnchorDefaults(mc.component, drawingValues(p, mc.annotation, mc.type).values);
  };
}

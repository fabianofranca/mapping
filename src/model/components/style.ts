import type { FieldValues } from './componentFormat';
import { STYLE_NAME_FIELD } from './expressions';

// The style in the component engine (stage #4147, TS4, decision 23): the `$style.name` pseudo-field that the instance
// receives from its annotation. Pure functions, no DOM.

/**
 * The style an instance has: only its name (the values of a style reach the template through the type's own fields,
 * resolved by `resolvedValues`). Absent in a preview (Catalog, Playground) and on an annotation with no style.
 */
export interface InstanceStyle {
  readonly name: string;
}

/**
 * The reserved value the style hands to the engine (`$style.name`). Without a style the field is absent and the template
 * falls back to its `default`. A field of the type never has such a key (`$` is not valid in a field key).
 */
export function styleFieldValues(style: InstanceStyle | undefined): FieldValues {
  return style === undefined ? {} : { [STYLE_NAME_FIELD]: style.name };
}

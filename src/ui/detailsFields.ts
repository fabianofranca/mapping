import type { Annotation, ComponentCatalog, SpecField } from '../model';
import { sizingFieldKeys } from '../model/sizeFields';
import {
  fieldDisplay,
  type DisplayFieldLike,
  type FieldDisplay,
  type SpecFieldGroup,
} from '../model/specFieldDisplay';

// What Details lists of a typed annotation (stage #5100, B3): the display of `fieldDisplay` over the fields that are not
// a size field (decision 10), with the style of the annotation given to the conditions (decision 4), and the hint a
// `string` field shows while it is empty (decision 2). No Preact here, so the rules are tested apart.

/** The fields of the type but the ones in `hidden` (the size fields the component's `sizing` reads). */
export function listedFields<F extends { readonly key: string }>(
  fields: readonly F[],
  hidden: ReadonlySet<string>,
): readonly F[] {
  return hidden.size === 0 ? fields : fields.filter((f) => !hidden.has(f.key));
}

/** `fieldDisplay` of the listed fields: no size field, `$style` reading whether the annotation has a style. */
export function detailsFieldDisplay<F extends DisplayFieldLike & { key: string }>(
  type: {
    readonly fields: readonly F[];
    readonly fieldGroups?: readonly SpecFieldGroup[] | undefined;
  },
  values: Readonly<Record<string, unknown>>,
  keep: ReadonlySet<string>,
  hasStyle: boolean,
  sizeFields: ReadonlySet<string>,
): FieldDisplay<F> {
  return fieldDisplay(
    { fields: listedFields(type.fields, sizeFields), fieldGroups: type.fieldGroups },
    values,
    keep,
    hasStyle,
  );
}

/** The placeholder of a top-level `string` field while its value is empty; `undefined` otherwise. */
export function stringPlaceholder(field: SpecField, text: string): string | undefined {
  if (field.type !== 'string' || text !== '') return undefined;
  return field.placeholder;
}

/** The `placeholder` a field declares (a top-level `string` field only), whatever the field's shape. */
export function placeholderOf(field: object): string | undefined {
  return 'placeholder' in field && typeof field.placeholder === 'string'
    ? field.placeholder
    : undefined;
}

/** The size fields of the annotation's type: those its component's `sizing` reads (none without a component). */
export function annotationSizeFields(
  catalog: ComponentCatalog,
  annotation: Annotation,
  type: { readonly fields: readonly { readonly key: string; readonly type: string }[] },
): ReadonlySet<string> {
  const at = annotation.type;
  const component = at ? catalog.get(at.specId)?.byType.get(at.typeId) : undefined;
  return component ? sizingFieldKeys(component, type) : new Set<string>();
}

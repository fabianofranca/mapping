import {
  markingComponent,
  type Annotation,
  type ComponentCatalog,
  type Project,
} from '../model';
import { sizingFieldKeys } from '../model/sizeFields';
import {
  fieldDisplay,
  type DisplayFieldLike,
  type DisplayItem,
  type FieldDisplay,
  type SpecFieldGroup,
} from '../model/specFieldDisplay';

// What Details lists of a typed annotation (stage #5100, B3): the display of `fieldDisplay` over the fields that are not
// a size field (decision 10), with the style of the annotation given to the conditions (decision 4), and the hint a
// `string` field shows while it is empty (decision 2). No Preact here, so the rules are tested apart.

/** The fields of the type but the ones in `hidden` (the size fields the component's `sizing` reads). */
export function withoutFields<F extends { readonly key: string }>(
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
    { fields: withoutFields(type.fields, sizeFields), fieldGroups: type.fieldGroups },
    values,
    keep,
    hasStyle,
  );
}

/** The size fields Details leaves out: all of them but those with a pending item, a review mark or text below (`keep`). */
export function hiddenSizeFields(
  sizeFields: ReadonlySet<string>,
  keep: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set([...sizeFields].filter((key) => !keep.has(key)));
}

/** The `placeholder` a field declares (a top-level `string` field only), whatever the field's shape. */
export function placeholderOf(field: object): string | undefined {
  return 'placeholder' in field && typeof field.placeholder === 'string'
    ? field.placeholder
    : undefined;
}

/**
 * The size fields of the annotation's type: those the component of its marking (the one Marking › Size reads, through
 * `markingComponent`) has in its `sizing`. None for an annotation that is not that marking's component annotation.
 */
export function annotationSizeFields(
  project: Project,
  catalog: ComponentCatalog,
  annotation: Annotation,
  type: { readonly fields: readonly { readonly key: string; readonly type: string }[] },
): ReadonlySet<string> {
  const mc = markingComponent(project, catalog, annotation.markingId);
  return mc !== null && mc.annotation.id === annotation.id
    ? sizingFieldKeys(mc.component, type)
    : new Set<string>();
}

/** The items with only the fields `keep` accepts; a group left with none goes too ("Only changed" of the review, RV4). */
export function onlyFields<F extends DisplayFieldLike>(
  items: readonly DisplayItem<F>[],
  keep: (field: F) => boolean,
): DisplayItem<F>[] {
  return items.flatMap((item): DisplayItem<F>[] => {
    if (item.kind === 'field') return keep(item.field) ? [item] : [];
    const fields = item.fields.filter(keep);
    return fields.length > 0 ? [{ ...item, fields }] : [];
  });
}

/** The items with the fields that have a change in the review (`ext.unchanged` says which have none): "Only changed", RV4. */
export function onlyChangedFields<F extends DisplayFieldLike>(
  items: readonly DisplayItem<F>[],
  ext: { readonly unchanged: (entityId: string, field: string) => boolean },
  annotationId: string,
): DisplayItem<F>[] {
  return onlyFields(items, (f) => !ext.unchanged(annotationId, `values.${f.key}`));
}

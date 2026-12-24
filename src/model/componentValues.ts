import type { InstanceAnchor } from './components/anchor';
import type { InstanceContainer } from './components/container';
import { specContainerClasses, unitsOf } from './containerClasses';
import { effectiveDensity } from './density';
import { effectiveDrawingMode } from './drawingMode';
import { applyTokens } from './components/tokens';
import { projectIndex } from './projectIndex';
import { authorshipDrawingValues } from './components/authorship';
import {
  COLUMN_FIELD_PREFIX,
  SECTION_FIELD,
  STYLE_NAME_FIELD,
  TAG_FIELD_PREFIX,
  columnsKey,
  placeholderKey,
  sizeKey,
  tagsKey,
} from './components/expressions';
import { tagsOfSet } from './tags';
import { isSectionRow, tableColumnsOf, type ResolvedColumn } from './tableColumns';
import { resolvedPlain, styleOf } from './styleResolve';
import { siblingPositionOf } from './siblingPosition';
import { siblingFieldValues, usesSibling } from './components/sibling';
import {
  extendProvided,
  NO_PROVIDED,
  scopedOffersOf,
  scopedSlots,
  slotFieldValues,
  slotOffersOf,
  slotReads,
  type ProvidedValues,
} from './components/provided';
import type { MarkingComponent } from './componentCatalog';
import type { ComponentFile } from './components/componentFormat';
import type {
  AnchorSide,
  FieldObject,
  FieldRow,
  FieldValue,
  FieldValues,
} from './components/componentFormat';
import {
  extractMessageMentions,
  mentionDisplay,
  mentionFaceOf,
  personNames,
  type PeopleLookup,
} from './mentions';
import { MENTION_FACES_FIELD, MENTION_TEXT_PREFIX } from './mentionGrammar';
import { modelMessage, type ModelMessage } from './modelMessage';
import {
  annotationRefLabel,
  DEFAULT_LABEL_TEXTS,
  type LabelTexts,
  isRecord,
  parseRefValue,
  resolveRef,
  tableRows,
  type ResolvedRef,
} from './refs';
import type { SpecAnnotationType, SpecColumn, SpecField } from './spec';
import { findSpecType } from './specLookup';
import { toPath } from './objectPath';
import { isEmptyValue } from './typed';
import type { Annotation, JsonValue, Project, Rect, Tag } from './types';
import { isTagIdList } from './fieldValues';

// Drawing values (Library stage, B3): the typed annotation's values in the form the component
// engine reads (`FieldValues`): text, number or empty. `ref` fields are resolved **one level**;
// the rest becomes a warning, never an error. Pure and derived: nothing is saved.

export interface DrawingValues {
  readonly values: FieldValues;
  /** References that did not yield a value: broken, cyclic or through more than one level. */
  readonly warnings: readonly ModelMessage[];
}

/** The lookup of the drawing when none is given: nobody is known, so a mention and a `person` field draw the email. */
const NO_PEOPLE: PeopleLookup = new Map();

export { MENTION_FACES_FIELD, MENTION_TEXT_PREFIX };

/** A `string` field that takes mentions (`mentions: true`, only on a top-level field). */
function isMentionsField(field: SpecField | SpecColumn): boolean {
  return field.type === 'string' && 'mentions' in field && field.mentions === true;
}

/** Text of a `person` or `mentions` field (the names, or the text with each mention as `@Name`); `null` when empty. */
function peopleText(
  field: SpecField,
  value: JsonValue,
  people: PeopleLookup | undefined,
): string | null {
  const known = people ?? NO_PEOPLE;
  if (field.type === 'person') return personNames(value, known) || null;
  return typeof value === 'string' ? mentionDisplay(value, known) : null;
}

/** The value of a top-level field that is neither a table nor a `ref`: the people's text, or the simple value. */
function plainValue(
  field: SpecField | SpecColumn | null,
  value: JsonValue | undefined,
  people: PeopleLookup | undefined,
): FieldValue {
  if (value === undefined || isEmptyValue(value)) return null;
  if (field !== null && (field.type === 'person' || isMentionsField(field)))
    return peopleText(field as SpecField, value, people);
  return simpleValue(field, value);
}

/** Simple value (text, number) of a field or column; anything else is empty. */
function simpleValue(
  field: SpecField | SpecColumn | null,
  value: JsonValue | undefined,
): FieldValue {
  if (value === undefined || isEmptyValue(value)) return null;
  const kind = field?.type;
  if (kind === 'table' || kind === 'ref' || kind === 'object') return null;
  if (kind === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
  if (kind === undefined) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    return typeof value === 'string' ? value : null;
  }
  // string, date and enum are text.
  return typeof value === 'string' ? value : null;
}

/** Text of a table row: the filled `rowLabel` column, otherwise the position (`#2`). */
function rowText(target: Extract<ResolvedRef, { kind: 'row' }>): string {
  // The row's own table: a nested row is labeled by its table's `rowLabel`, not by the top-level field's.
  const rowLabel = target.table?.rowLabel;
  const value = rowLabel ? target.row[rowLabel] : null;
  return typeof value === 'string' && value !== '' ? value : `#${target.index + 1}`;
}

/** The stored value of the target field, as its annotation means it: a typed target follows its style (stage #4147). */
function targetValue(
  p: Project,
  target: Extract<ResolvedRef, { kind: 'field' }>,
): JsonValue | undefined {
  const { annotation, key } = target;
  const [head = key, ...rest] = toPath(key);
  const type = annotation.type === null ? null : findSpecType(p, annotation.type);
  const stored =
    type === null || annotation.style === undefined
      ? annotation.values?.[head]
      : (resolvedPlain(p, annotation, type.type)[head] ?? annotation.values?.[head]);
  return rest.reduce<JsonValue | undefined>(
    (at, step) => (isRecord(at) ? at[step] : undefined),
    stored,
  );
}

/** Value of an already resolved reference for the field's `key`; warnings go to `warnings`. */
function refValue(
  p: Project,
  annotation: Annotation,
  key: string,
  value: JsonValue,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): FieldValue {
  const ref = parseRefValue(value);
  const target = ref === null ? null : resolveRef(p, ref);
  if (target === null) {
    warnings.push(modelMessage('value.refBroken', { key }, `broken reference: ${key}`));
    return null;
  }
  if (target.annotation.id === annotation.id) {
    warnings.push(modelMessage('value.refCycle', { key }, `reference cycle: ${key}`));
    return null;
  }
  switch (target.kind) {
    case 'annotation':
      return annotationRefLabel(p, target.annotation, texts);
    case 'entry':
      return target.entry.value === '' ? null : target.entry.value;
    case 'row':
      return rowText(target);
    case 'field': {
      const raw = targetValue(p, target);
      // The target is another reference: it is not followed (one level only).
      if (
        target.field?.type === 'ref' ||
        (isRecord(raw) && parseRefValue(raw) !== null)
      ) {
        warnings.push(
          modelMessage(
            'value.refDeep',
            { key },
            `reference through more than one level: ${key}`,
          ),
        );
        return null;
      }
      // A target that is a `person` or `mentions` field reads as the drawing of that field does (the names).
      return plainValue(target.field, raw, people);
    }
  }
}

/**
 * The rows of a `table` field (or of a nested `table` column) in the engine's form (`repeat`): one row per
 * row of the annotation, with the value of each column (text, number or `null`; a `table` column is its own
 * list of rows, `[]` when empty). The cell of a `ref` column is the target's text, resolved one level like the
 * `ref` field (the table row by `rowLabel`, the free tuple by `value`, the simple field by its value; warning
 * `broken reference: table[2].column` and the others), at every depth (`variations[1].options[2].link`; every index is 1-based, like the backlinks path in `refs.ts`). The
 * `_id` is not included.
 */
function tableValue(
  p: Project,
  annotation: Annotation,
  table: { readonly columns: readonly SpecColumn[] },
  path: string,
  value: JsonValue | undefined,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): readonly FieldRow[] {
  return tableRows(value).map((row, index) => {
    const out: Record<string, FieldValue> = {};
    for (const column of table.columns) {
      const at = `${path}[${index + 1}].${column.key}`;
      out[column.key] = entryValue(
        p,
        annotation,
        column,
        at,
        row[column.key],
        warnings,
        texts,
        people,
      );
    }
    return out as FieldRow;
  });
}

/** Is the field a table whose columns or section rows the annotation chooses (`customColumns` or `sections`)? */
function hasColumnsTable(
  field: SpecField,
): field is Extract<SpecField, { type: 'table' }> {
  return (
    field.type === 'table' && (field.customColumns === true || field.sections === true)
  );
}

/** What one top-level field gives the drawing: its value and, for a table with chosen columns, the resolved columns. */
function fieldValues(
  p: Project,
  annotation: Annotation,
  field: SpecField,
  value: JsonValue | undefined,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): Record<string, FieldValue> {
  if (field.type === 'tagSet') return tagSetValues(p, field, value);
  if (!hasColumnsTable(field))
    return {
      [field.key]: entryValue(
        p,
        annotation,
        field,
        field.key,
        value,
        warnings,
        texts,
        people,
      ),
    };
  return {
    [field.key]: columnsTableValue(p, annotation, field, value, warnings, texts, people),
    [columnsKey(field.key)]: columnRowsOf(p, annotation, field.key),
  };
}

/** The tags of a `tagSet` value that are tags of its set, in the order of the value (an unknown id is skipped). */
function knownTags(
  p: Project,
  set: string,
  value: JsonValue | undefined,
): readonly Tag[] {
  if (!isTagIdList(value)) return [];
  const byId = new Map(tagsOfSet(p, set).map((t) => [t.id, t]));
  return value.flatMap((id) => byId.get(id) ?? []);
}

/**
 * What a `tagSet` field gives the drawing (decision 32 of #5100): its value is the tag names, comma separated (empty
 * without tags), and `$tags:<key>` carries one row per tag in value order for a `repeat` over `tags`.
 */
function tagSetValues(
  p: Project,
  field: Extract<SpecField, { type: 'tagSet' }>,
  value: JsonValue | undefined,
): Record<string, FieldValue> {
  const tags = knownTags(p, field.set, value);
  return {
    [field.key]: tags.length === 0 ? null : tags.map((t) => t.name).join(', '),
    [tagsKey(field.key)]: tags.map((t, index): FieldRow => ({
      [`${TAG_FIELD_PREFIX}name`]: t.name,
      [`${TAG_FIELD_PREFIX}color`]: t.color,
      [`${TAG_FIELD_PREFIX}icon`]: t.icon ?? '',
      [`${TAG_FIELD_PREFIX}index`]: index,
    })),
  };
}

/** The resolved columns of a table, one row each, in the form a `repeat` over `columns` reads (decision 22 of #5100). */
function columnRowsOf(
  p: Project,
  annotation: Annotation,
  fieldKey: string,
): readonly FieldRow[] {
  return tableColumnsOf(p, annotation, fieldKey).columns.map((c, index): FieldRow => ({
    [`${COLUMN_FIELD_PREFIX}name`]: c.name,
    [`${COLUMN_FIELD_PREFIX}id`]: c.id,
    [`${COLUMN_FIELD_PREFIX}type`]: c.type,
    [`${COLUMN_FIELD_PREFIX}index`]: index,
  }));
}

const cellKind = (type: string): 'number' | 'string' =>
  type === 'number' ? 'number' : 'string';

/** The declared column a resolved column keeps its own reading from: the one with its id, when it is still the same kind. */
function declaredOfKind(
  declared: readonly SpecColumn[],
  column: ResolvedColumn,
): SpecColumn | undefined {
  const spec = declared.find((d) => d.key === column.id);
  return spec !== undefined && cellKind(spec.type) === cellKind(column.type)
    ? spec
    : undefined;
}

/** A cell of a custom column: a declared column of the same kind keeps its own reading; the rest is read by the column's type. */
function customCell(
  p: Project,
  annotation: Annotation,
  declared: readonly SpecColumn[],
  column: ResolvedColumn,
  at: string,
  value: JsonValue | undefined,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): FieldValue {
  if (value === undefined || isEmptyValue(value)) return null;
  const spec = declaredOfKind(declared, column);
  if (spec !== undefined)
    return entryValue(p, annotation, spec, at, value, warnings, texts, people);
  return typedCell(column.type, value);
}

/** The value of a custom column's cell by the column's type: a boolean is `"true"` or `"false"`, what does not fit is empty. */
function typedCell(type: ResolvedColumn['type'], value: JsonValue): FieldValue {
  if (type === 'boolean') return typeof value === 'boolean' ? String(value) : null;
  if (type === 'number')
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value;
  return typeof value === 'number' ? String(value) : null;
}

/**
 * The value of a top-level `table` with `customColumns` or `sections`: one entry per row, keyed by the resolved
 * column's id (a boolean is `"true"` or `"false"`, an empty cell `null`); a section row is `{ "$section": <title> }`
 * and carries no cell.
 */
function columnsTableValue(
  p: Project,
  annotation: Annotation,
  field: Extract<SpecField, { type: 'table' }>,
  value: JsonValue | undefined,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): readonly FieldRow[] {
  const columns = tableColumnsOf(p, annotation, field.key).columns;
  return tableRows(value).map((row, index) => {
    if (isSectionRow(row)) return { [SECTION_FIELD]: String(row._section) };
    const out: Record<string, FieldValue> = {};
    for (const column of columns) {
      const at = `${field.key}[${index + 1}].${column.id}`;
      out[column.id] = customCell(
        p,
        annotation,
        field.columns,
        column,
        at,
        row[column.id],
        warnings,
        texts,
        people,
      );
    }
    return out as FieldRow;
  });
}

/**
 * The value of an `object` field (or column) as the engine reads it: one key per inner field, in the object's
 * order (an absent or malformed stored object gives every key empty), each inner value as `entryValue` gives it,
 * so a `ref` inside is resolved one level and warns with the dotted path (`variant.link`, `items[1].price.amount`).
 */
function objectValue(
  p: Project,
  annotation: Annotation,
  object: { readonly fields: readonly SpecField[] },
  path: string,
  value: JsonValue | undefined,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): FieldObject {
  const stored = isRecord(value) ? value : {};
  const out: Record<string, FieldValue> = {};
  for (const field of object.fields) {
    const at = `${path}.${field.key}`;
    out[field.key] = entryValue(
      p,
      annotation,
      field,
      at,
      stored[field.key],
      warnings,
      texts,
      people,
    );
  }
  return out;
}

/** The engine's value of one field or column, by its type; `path` is where a warning names it. */
function entryValue(
  p: Project,
  annotation: Annotation,
  field: SpecField | SpecColumn,
  path: string,
  value: JsonValue | undefined,
  warnings: ModelMessage[],
  texts: LabelTexts,
  people?: PeopleLookup,
): FieldValue {
  switch (field.type) {
    case 'table':
      return tableValue(p, annotation, field, path, value, warnings, texts, people);
    case 'object':
      return objectValue(p, annotation, field, path, value, warnings, texts, people);
    case 'ref':
      return value === undefined || isEmptyValue(value)
        ? null
        : refValue(p, annotation, path, value, warnings, texts, people);
    default:
      return plainValue(field, value, people);
  }
}

/**
 * The reserved mention values of an annotation (stage #4537, decision 2): for each top-level `mentions` field that
 * holds at least one mention, `$mentionText.<key>` with its stored text; and `$mentionFaces`, one row per mentioned
 * email (normalized, in order of first appearance across the fields), once, when any field mentions someone. Nothing
 * else: a field without `mentions` holding the same text adds nothing.
 */
function mentionReserved(
  type: SpecAnnotationType,
  stored: Readonly<Record<string, JsonValue | FieldValue | undefined>>,
  people: PeopleLookup,
): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  const rows = new Map<string, FieldRow>();
  for (const field of type.fields) {
    const text = stored[field.key];
    if (!isMentionsField(field) || typeof text !== 'string') continue;
    const emails = extractMessageMentions(text);
    if (emails.length === 0) continue;
    out[`${MENTION_TEXT_PREFIX}${field.key}`] = text;
    for (const email of emails) {
      const face = mentionFaceOf(people, email);
      if (!rows.has(face.email)) rows.set(face.email, { ...face });
    }
  }
  if (rows.size > 0) out[MENTION_FACES_FIELD] = [...rows.values()];
  return out;
}

/**
 * The values of an instance in the form the drawing reads, with the mentions applied (stage #4537, decision 2): each
 * `mentions` field's text with its mentions written `@Name` (`@<email>` for who `people` lacks), plus the reserved
 * `$mentionText.<key>` and `$mentionFaces`. The other values stay as given. The viewer calls it with an empty lookup;
 * `drawingValues` adds the same reserved values itself.
 */
export function mentionDrawingValues(
  type: SpecAnnotationType,
  values: FieldValues,
  people: PeopleLookup,
): FieldValues {
  const out: Record<string, FieldValue> = { ...values };
  for (const field of type.fields) {
    const text = values[field.key];
    if (isMentionsField(field) && typeof text === 'string')
      out[field.key] = mentionDisplay(text, people);
  }
  return { ...out, ...mentionReserved(type, values, people) };
}

/**
 * The reserved `$author.*` and `$editor.*` values of the annotation's marking or arrow (stage #4196, decision 20), and
 * the faces of the people they name joined to `$mentionFaces` (so a bare `$author.mention` draws the chip). A preview
 * with no such marking, and one with no stamps, add nothing.
 */
function addAuthorship(
  p: Project,
  annotation: Annotation,
  values: Record<string, FieldValue>,
  people: PeopleLookup | undefined,
): void {
  const index = projectIndex(p);
  const owner =
    index.markings.get(annotation.markingId) ?? index.arrows.get(annotation.markingId);
  const { values: reserved, faces } = authorshipDrawingValues(owner, people);
  Object.assign(values, reserved);
  if (faces.length === 0) return;
  const rows = Array.isArray(values[MENTION_FACES_FIELD])
    ? (values[MENTION_FACES_FIELD] as unknown as readonly FieldRow[])
    : [];
  const known = new Set(rows.map((row) => String((row as { email?: unknown }).email)));
  const added = faces
    .filter((face) => !known.has(face.email))
    .map((face) => ({ ...face }));
  values[MENTION_FACES_FIELD] = [...rows, ...added] as unknown as FieldValue;
}

/**
 * Values of the type's fields for the drawing, in the type's order: `string`/`date`/`enum` as
 * text (or `null`), `number` as a number, `table` as the list of rows (only the `repeat` node
 * reads it), `ref` resolved one level
 * (field → the simple value of the target field; free tuple → the `value`; table row → the
 * row's label). A target that is another `ref` is not followed (`reference through more than one
 * level: <field>`); a target in the annotation itself is a cycle (`reference cycle: <field>`); a
 * target that does not exist becomes `null` (`broken reference: <field>`). The same holds for the
 * cell of a table `ref` column, with the field written `table[2].column`. The values are the resolved ones (a linked field
 * stored empty follows the annotation's style, `resolvedValues`), and an annotation with a style also carries the
 * reserved `$style.name` and `$sibling.*`. `people` (stage #4149, decision 13) gives the names: a `person` field draws them and a `mentions`
 * field draws each mention as `@Name`; the other fields are unchanged, and without it the emails show.
 */
export function drawingValues(
  p: Project,
  annotation: Annotation,
  type: SpecAnnotationType,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
  people?: PeopleLookup,
  options: DrawingValuesOptions = {},
): DrawingValues {
  // What the annotation means: a linked field it stores empty follows its style (an annotation with none reads its own).
  const raw: Record<string, JsonValue | undefined> =
    annotation.style === undefined
      ? (annotation.values ?? {})
      : resolvedPlain(p, annotation, type);
  const values: Record<string, FieldValue> = {};
  const warnings: ModelMessage[] = [];
  for (const field of type.fields) {
    Object.assign(
      values,
      fieldValues(p, annotation, field, raw[field.key], warnings, texts, people),
    );
  }
  // The style's name, a reserved field like `$container.*` that the measure, the arrange and the drawing all read.
  const style = styleOf(p, annotation);
  if (style !== undefined) values[STYLE_NAME_FIELD] = style.name;
  // The position among the siblings (`$sibling.*`, A4 of #5491): a root has none, so the four stay absent.
  addSiblingValues(p, annotation, values, options.component);
  addSlotValues(values, options);
  // The mentions' stored text and faces, for the chip a `markdown` item draws (read by nobody yet).
  if (people !== undefined) Object.assign(values, mentionReserved(type, raw, people));
  addAuthorship(p, annotation, values, people);
  if (options.placeholders === true) addPlaceholders(type, values);
  return { values, warnings };
}

/** The position among the siblings (`$sibling.*`, A4 of #5491): a root has none, so the four stay absent. Only a component that cites `$sibling.*` receives it (one with no component given receives it, to be safe). */
function addSiblingValues(
  p: Project,
  annotation: Annotation,
  values: Record<string, FieldValue>,
  component: object | undefined,
): void {
  if (component !== undefined && !usesSibling(component)) return;
  Object.assign(values, siblingFieldValues(siblingPositionOf(p, annotation.markingId)));
}

/** What the nearest ancestor's slot offers (`$slot.*`, A2 of #5493): only the names the component reads. */
function addSlotValues(
  values: Record<string, FieldValue>,
  options: DrawingValuesOptions,
): void {
  if (options.component === undefined || options.slotOffers === undefined) return;
  Object.assign(
    values,
    slotFieldValues(options.component as ComponentFile, options.slotOffers),
  );
}

/** What `drawingValues` adds beyond the annotation's own values. */
export interface DrawingValuesOptions {
  /**
   * Deliver each field's `placeholder` for `$placeholder` (decision 7 of #5100). Only the editor's scene sets it
   * (`src/store/derived.ts`): every other drawing leaves it out, so `$placeholder` is `""` and no size depends on it.
   */
  readonly placeholders?: boolean;
  /** The component the values are for: without it the position among siblings is always delivered; with it, only if it cites `$sibling.*`. */
  readonly component?: object;
  /**
   * What the ancestor markings' slots offer (`slotOffersFor`): the child's `$slot.<name>` reads. Absent = nothing is
   * offered (the top level, a drawing proof, the Catalog), and every `$slot.*` takes its `default`.
   */
  readonly slotOffers?: ProvidedValues;
}

/**
 * The slot (`slotKey`) of the marking `childId` in its parent, which draws `parent` with `values`; `undefined` when
 * the drawing puts it in none. The drawing cache answers from the parent's drawing, the rest from the same assignment.
 */
export type SlotOfChild = (
  parent: MarkingComponent,
  values: FieldValues,
  childId: string,
) => string | undefined;

/** An ancestor that draws a component, and its direct child on the way down to the marking. */
interface Ancestor {
  readonly mc: MarkingComponent;
  readonly childId: string;
}

/** The components of the ancestor markings that draw one, from the top down (a cycle in the parents ends the walk). */
function ancestorComponents(
  p: Project,
  componentOf: (markingId: string) => MarkingComponent | null,
  markingId: string,
): Ancestor[] {
  const markings = projectIndex(p).markings;
  const chain: Ancestor[] = [];
  let childId = markingId;
  const seen = new Set<string>([markingId]);
  for (
    let id = markings.get(markingId)?.parentId ?? null;
    id !== null && !seen.has(id);
    id = markings.get(id)?.parentId ?? null
  ) {
    seen.add(id);
    const mc = componentOf(id);
    if (mc !== null) chain.unshift({ mc, childId });
    childId = id;
  }
  return chain;
}

/**
 * What the slots of the ancestor markings of `markingId` offer, by name: from the top down, each ancestor that
 * offers a name replaces what its own ancestors offered (the nearest wins), and one that offers nothing is
 * crossed. Each ancestor's `provide` is evaluated with its own values (its own `$slot.*` included). `NO_PROVIDED`
 * without a parent, and straight away when the component reads no `$slot.*` (the common case: no walk at all).
 */
export function slotOffersFor(
  p: Project,
  componentOf: (markingId: string) => MarkingComponent | null,
  markingId: string,
  component: ComponentFile,
  slotOfChild: SlotOfChild,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
  people?: PeopleLookup,
): ProvidedValues {
  if (slotReads(component).length === 0) return NO_PROVIDED;
  const chain = ancestorComponents(p, componentOf, markingId);
  let scope: ProvidedValues = NO_PROVIDED;
  for (const { mc: ancestor, childId } of chain) {
    const mc = { ...ancestor, component: tokenized(p, ancestor) };
    const { values } = drawingValues(p, mc.annotation, mc.type, texts, people, {
      component: mc.component,
      slotOffers: scope,
    });
    // `$size` in a `provide` is the ancestor's own size, in component units (what its drawing reads).
    const rect = projectIndex(p).markings.get(mc.annotation.markingId)?.rect;
    const density = effectiveDensity(
      p,
      projectIndex(p).markings.get(mc.annotation.markingId)?.containerId ?? null,
    );
    const sized =
      rect === undefined
        ? values
        : {
            ...values,
            [sizeKey('width')]: rect.width / density,
            [sizeKey('height')]: rect.height / density,
          };
    scope = extendProvided(scope, slotOffersOf(mc.component, sized));
    scope = extendProvided(scope, scopedOffers(mc, sized, childId, slotOfChild));
  }
  return scope;
}

/** The ancestor's component with the space's tokens in place, as its drawing reads it (a `$token` in `provide`). */
function tokenized(p: Project, mc: MarkingComponent): ComponentFile {
  const { containerId = null } =
    projectIndex(p).markings.get(mc.annotation.markingId) ?? {};
  const mode = effectiveDrawingMode(p, containerId);
  const tokens =
    (mode === undefined ? undefined : mc.component.tokenTables?.get(mode)) ??
    mc.component.resolvedTokens;
  return tokens === undefined ? mc.component : applyTokens(mc.component, tokens);
}

/** What the slot the child is in offers only to it (`provideTo`); nothing without such a slot. */
function scopedOffers(
  mc: MarkingComponent,
  values: FieldValues,
  childId: string,
  slotOfChild: SlotOfChild,
): ProvidedValues | undefined {
  if (scopedSlots(mc.component).length === 0) return undefined;
  const key = slotOfChild(mc, values, childId);
  return key === undefined ? undefined : scopedOffersOf(mc.component, values, key);
}

/** The `placeholder` of each field that declares one, under the reserved key `$placeholder` reads. */
function addPlaceholders(
  type: SpecAnnotationType,
  values: Record<string, FieldValue>,
): void {
  for (const field of type.fields)
    if (field.type === 'string' && field.placeholder !== undefined)
      values[placeholderKey(field.key)] = field.placeholder;
}

/**
 * The anchor of a marking in the form the instance reads (`InstantiateOptions.anchor`, the
 * `$anchor.*` pseudo-fields): the anchor's center and size in component UNITS (pixels ÷ `density`),
 * the center relative to the corner of the marking's box (it can be negative or go past the box).
 * The `side` is the LOGICAL one declared on the marking (`top`, `bottom`, `start`, `end`) or, with
 * no `side` declared, the component's default (`componentAnchorDefaults`): it is not resolved to a
 * physical one, since the template chooses by the logical side and the direction already mirrors
 * whatever is `start`/`end`.
 */
export function anchorValues(input: {
  /** The marking's `rect` (pixels of its own space). */
  readonly rect: Rect;
  /** The `rect` of the anchor marking, in the same space. */
  readonly anchorRect: Rect;
  /** O `side` declarado em `marking.anchor`, se houver. */
  readonly side: AnchorSide | undefined;
  /** The component's default, when the marking does not declare the side. */
  readonly defaults: { readonly side: AnchorSide };
  /** The density of the marking's space (`effectiveDensity`). */
  readonly density: number;
}): InstanceAnchor {
  const { rect, anchorRect, density } = input;
  return {
    side: input.side ?? input.defaults.side,
    centerX: (anchorRect.x + anchorRect.width / 2 - rect.x) / density,
    centerY: (anchorRect.y + anchorRect.height / 2 - rect.y) / density,
    width: anchorRect.width / density,
    height: anchorRect.height / density,
  };
}

/**
 * The container a marking is in, in the form the instance reads (`InstantiateOptions.container`, the
 * `$container.*` pseudo-fields, decision 17 of #1901): its width and height in component UNITS (pixels ÷
 * the effective density) and its classes in the sets of the component's own specialization
 * (`specContainerClasses`: computed by the size in units, chosen by the container). `undefined` for a canvas marking (`null`) and for an unknown id: the
 * fields stay empty there. One object per call: whoever caches compares it by value (`sameContainer`).
 */
export function containerValues(
  p: Project,
  containerId: string | null,
  specId: string,
): InstanceContainer | undefined {
  if (containerId === null) return undefined;
  const container = projectIndex(p).containers.get(containerId);
  if (container === undefined) return undefined;
  const density = effectiveDensity(p, containerId);
  return {
    width: unitsOf(container.width, density),
    height: unitsOf(container.height, density),
    classes: specContainerClasses(p, containerId, specId),
  };
}

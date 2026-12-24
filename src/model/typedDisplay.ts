import { findPlatform } from './codeLocations';
import { resolveCode } from './codeVariants';
import {
  DEFAULT_LABEL_TEXTS,
  instanceLabel,
  isRecord,
  parseRefValue,
  refLabel,
  resolveRef,
  tableRows,
  type LabelTexts,
} from './refs';
import type {
  SpecAnnotationType,
  SpecColumn,
  SpecField,
  SpecObjectField,
  SpecSimpleColumn,
} from './spec';
import { fieldShows, shownAt } from './specFieldDisplay';
import { tagSetText } from './tags';
import { findSpecType, getSpec, ownerTypeIds, typeOfAnnotation } from './specLookup';
import { resolvedPlain, styleOf } from './styleResolve';
import { checkSimpleValue, isEmptyValue, valueText } from './typed';
import { isSectionRow, SECTION_KEY, tableColumnsOf } from './tableColumns';
import type {
  Annotation,
  AnnotationTypeRef,
  JsonValue,
  Project,
  TableRow,
} from './types';

// How a typed annotation appears in the panel, in the list and in the semantic zoom
// (docs/ARCHITECTURE.md, "Specializations in the project and typed annotations"). Pure functions: the interface passes the translated texts.

export interface DisplayTexts extends LabelTexts {
  /** Empty required field, e.g. `id: —`. */
  readonly empty: string;
  /** Summary of a table in the semantic zoom, e.g. "3 rows". */
  readonly rows: (count: number) => string;
  /** A boolean cell of a `customColumns` table, in words. */
  readonly yesNo: (value: boolean) => string;
}

export const DEFAULT_DISPLAY_TEXTS: DisplayTexts = {
  ...DEFAULT_LABEL_TEXTS,
  empty: '—',
  rows: (count) => (count === 1 ? '1 row' : `${count} rows`),
  yesNo: (value) => (value ? 'yes' : 'no'),
};

/** Label of a field or column: `label`, otherwise `key`. */
export function fieldLabel(field: Pick<SpecField, 'key' | 'label'>): string {
  return field.label ?? field.key;
}

/** Name of the typed annotation's type (the `typeId` if the type no longer exists); `null` on a free one. */
export function typeName(p: Project, a: Annotation): string | null {
  if (!a.type) return null;
  return typeOfAnnotation(p, a)?.type.name ?? a.type.typeId;
}

/**
 * Title of the typed annotation: type name + instance label, e.g.:
 * "Button · Buy", "Class · Contact"; without a label, just "Button". On a free one, the `name`.
 */
export function annotationTitle(p: Project, a: Annotation): string | null {
  const type = typeName(p, a);
  if (type === null) return a.name;
  const label = instanceLabel(p, a);
  return label ? `${type} · ${label}` : type;
}

/**
 * Short label of whoever makes a reference (backlinks and source lists), e.g.:
 * "Input input_name": type name + instance label; without a label, the first
 * filled-in text field (usually the `id`). On a free one, the `name` or `texts.untitled`.
 */
export function annotationShortLabel(
  p: Project,
  a: Annotation,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
): string {
  const type = typeName(p, a);
  if (type === null) return a.name ?? texts.untitled;
  const label = instanceLabel(p, a);
  if (label) return `${type} ${label}`;
  const found = typeOfAnnotation(p, a);
  const fields = found?.type.fields ?? [];
  const resolved = found ? resolvedPlain(p, a, found.type) : undefined;
  for (const f of fields) {
    const value = resolved?.[f.key];
    if (f.type === 'string' && typeof value === 'string' && value !== '') {
      return `${type} ${value}`;
    }
  }
  return type;
}

function cellText(value: JsonValue | undefined): string {
  return value === undefined || value === null ? '' : valueText(value);
}

export interface DisplayValueLine {
  readonly kind: 'value';
  readonly key: string;
  readonly label: string;
  readonly text: string;
  /** In the alert color: empty required field, invalid value or broken reference. */
  readonly alert: boolean;
}

export interface DisplayTableRow {
  readonly id: string;
  /** One per column; none on a section row. */
  readonly cells: readonly string[];
  /** The title of a section row. */
  readonly section?: string;
}

export interface DisplayTableLine {
  readonly kind: 'table';
  readonly key: string;
  readonly label: string;
  readonly columns: readonly { readonly key: string; readonly label: string }[];
  readonly rows: readonly DisplayTableRow[];
  readonly alert: boolean;
}

export type DisplayLine = DisplayValueLine | DisplayTableLine;

export interface DisplayOptions {
  /** `summary` (semantic zoom): `attributes: 3 rows`; `full` (panel and list): the table. */
  readonly tables: 'summary' | 'full';
  readonly texts?: DisplayTexts;
}

function simpleAlert(field: SpecSimpleColumn, value: JsonValue): boolean {
  return checkSimpleValue(field, value) !== null;
}

/** Text of a cell: `→ User.name` in the `ref` column (broken: `→ (broken reference)`). */
function cellDisplay(
  p: Project,
  column: SpecColumn,
  value: JsonValue | undefined,
  texts: DisplayTexts,
): string {
  // A nested table (`formatVersion` 34) is its row count; a cell with no list shows nothing.
  if (column.type === 'table') {
    return Array.isArray(value) ? texts.rows(tableRows(value).length) : '';
  }
  if (column.type === 'object') return objectSummary(p, column, value, texts, true).text;
  if (column.type !== 'ref' || value === undefined || isEmptyValue(value)) {
    return cellText(value);
  }
  const ref = parseRefValue(value);
  return `→ ${ref && resolveRef(p, ref) ? refLabel(p, ref, texts) : texts.broken}`;
}

/** Alert of a filled-in `ref` cell: invalid format or a target that no longer exists. */
function refCellAlert(p: Project, value: JsonValue): boolean {
  const ref = parseRefValue(value);
  return !ref || !resolveRef(p, ref);
}

/** Alert of a cell of a nested `table` column: empty and required, not a list, or with a row that has an alert. */
function nestedAlert(
  p: Project,
  column: Extract<SpecColumn, { type: 'table' }>,
  cell: JsonValue | undefined,
): boolean {
  if (cell === undefined || cell === null || (Array.isArray(cell) && cell.length === 0)) {
    return column.required === true;
  }
  return !Array.isArray(cell) || tableAlert(p, column.columns, cell);
}

/** `true` if some row, at any level of the tree, has an empty required column or an invalid value. */
function tableAlert(
  p: Project,
  columns: readonly SpecColumn[],
  value: JsonValue | undefined,
): boolean {
  const rows = Array.isArray(value) ? value : [];
  if (tableRows(value).length !== rows.length) return true;
  return tableRows(value).some((row) =>
    columns.some((c) => {
      const cell = row[c.key];
      if (c.type === 'table') return nestedAlert(p, c, cell);
      if (c.type === 'object') {
        return objectSummary(p, c, cell, DEFAULT_DISPLAY_TEXTS, true).alert;
      }
      if (cell === undefined || isEmptyValue(cell)) return c.required === true;
      return c.type === 'ref' ? refCellAlert(p, cell) : simpleAlert(c, cell);
    }),
  );
}

/** What an object shows in one line (decision 14 of #4557) and whether it is in the alert color. */
interface ObjectSummary {
  readonly text: string;
  readonly alert: boolean;
}

/** One subfield's part of a summary: its text (`null` = nothing to show) and whether it is an alert. */
interface SummaryPart {
  readonly text: string | null;
  readonly alert: boolean;
}

function labelled(field: Pick<SpecField, 'key' | 'label'>, text: string): string {
  return `${fieldLabel(field)}: ${text}`;
}

/** The part of a table inside an object: the row count, or `—` while required, shown and empty. */
function tablePart(
  p: Project,
  inner: Extract<SpecField, { type: 'table' }>,
  value: JsonValue | undefined,
  texts: DisplayTexts,
  shown: boolean,
): SummaryPart {
  const rows = tableRows(value);
  if (
    value === undefined ||
    value === null ||
    (Array.isArray(value) && value.length === 0)
  ) {
    return inner.required && shown
      ? { text: labelled(inner, texts.empty), alert: true }
      : { text: null, alert: false };
  }
  const invalid = !Array.isArray(value) || rows.length !== value.length;
  const alert = invalid || (shown && tableAlert(p, inner.columns, value));
  return { text: labelled(inner, texts.rows(rows.length)), alert };
}

/** The part of one subfield of an object, by its type. */
function summaryPart(
  p: Project,
  inner: SpecField,
  value: JsonValue | undefined,
  texts: DisplayTexts,
  shown: boolean,
): SummaryPart {
  if (inner.type === 'object') {
    const sub = objectSummary(p, inner, value, texts, shown);
    return {
      text: sub.text === '' ? null : labelled(inner, `(${sub.text})`),
      alert: sub.alert,
    };
  }
  if (inner.type === 'table') return tablePart(p, inner, value, texts, shown);
  if (value === undefined || isEmptyValue(value)) {
    return inner.required && shown
      ? { text: labelled(inner, texts.empty), alert: true }
      : { text: null, alert: false };
  }
  if (inner.type === 'ref') return refPart(p, inner, value, texts);
  return { text: labelled(inner, cellText(value)), alert: simpleAlert(inner, value) };
}

/** The part of a filled `ref` subfield: `→ label`, or `→ (broken reference)` in the alert color. */
function refPart(
  p: Project,
  inner: SpecField,
  value: JsonValue,
  texts: DisplayTexts,
): SummaryPart {
  const ref = parseRefValue(value);
  const target = ref ? resolveRef(p, ref) : null;
  const text = `→ ${ref && target ? refLabel(p, ref, texts) : texts.broken}`;
  return { text: labelled(inner, text), alert: !target };
}

/**
 * The one-line summary of an object value, `<label>: <value> · …` (a nested object in parentheses, a table inside as
 * its row count, a `ref` as `→ label`): an empty optional subfield and a hidden one (its own `visibleWhen`, or the
 * object's, did not hold) are left out; an empty required one, while shown, is `—` in the alert color, and so is a
 * wrong value, even a hidden one. `shown` says whether the object itself shows.
 */
function objectSummary(
  p: Project,
  field: SpecObjectField,
  value: JsonValue | undefined,
  texts: DisplayTexts,
  shown: boolean,
): ObjectSummary {
  if (value !== undefined && value !== null && !isRecord(value)) {
    return { text: cellText(value), alert: true };
  }
  const record = isRecord(value) ? value : {};
  const parts: string[] = [];
  let alert = false;
  for (const inner of field.fields) {
    const innerShown = shown && fieldShows(inner, record, field.fields);
    const part = summaryPart(p, inner, record[inner.key], texts, innerShown);
    alert = alert || part.alert;
    if (innerShown && part.text !== null) parts.push(part.text);
  }
  return { text: parts.join(' · '), alert };
}

/**
 * The one-line summary of an object cell of a table row (decision 28 of #4557): the same text as the object's display
 * (decision 14), the cell's own `visibleWhen` having been settled by the table (the cell is always shown) and whether
 * the cell is in the alert color.
 */
export function objectCellSummary(
  p: Project,
  field: SpecObjectField,
  value: JsonValue | undefined,
  texts: DisplayTexts,
): { readonly text: string; readonly alert: boolean } {
  return objectSummary(p, field, value, texts, true);
}

/** The columns of a full table: a `customColumns` one shows the annotation's (or its style's) own. */
function shownColumns(
  p: Project,
  a: Annotation,
  field: Extract<SpecField, { type: 'table' }>,
): readonly {
  key: string;
  label: string;
  declared: SpecColumn | undefined;
  /** A column the user made yes/no: its booleans are written in words. */
  yesNo?: boolean;
}[] {
  if (field.customColumns !== true) {
    return field.columns.map((c) => ({ key: c.key, label: fieldLabel(c), declared: c }));
  }
  return tableColumnsOf(p, a, field.key).columns.map((c) => ({
    key: c.id,
    label: c.name,
    declared: field.columns.find((d) => d.key === c.id),
    yesNo: c.type === 'boolean',
  }));
}

/** One cell of a full table. */
function tableCell(
  p: Project,
  column: ReturnType<typeof shownColumns>[number],
  value: JsonValue | undefined,
  texts: DisplayTexts,
): string {
  if (column.yesNo && typeof value === 'boolean') return texts.yesNo(value);
  return column.declared
    ? cellDisplay(p, column.declared, value, texts)
    : cellText(value);
}

/** A row of the full table; a section row is its title, with no cells. */
function tableRowLine(
  p: Project,
  columns: ReturnType<typeof shownColumns>,
  row: TableRow,
  texts: DisplayTexts,
): DisplayTableRow {
  const title = row[SECTION_KEY];
  if (typeof title === 'string') return { id: row._id, cells: [], section: title };
  return {
    id: row._id,
    cells: columns.map((c) => tableCell(p, c, row[c.key], texts)),
  };
}

/** The line of a `table` field, or `null` when there is nothing to show. */
function tableLine(
  p: Project,
  a: Annotation,
  field: Extract<SpecField, { type: 'table' }>,
  value: JsonValue | undefined,
  tables: DisplayOptions['tables'],
  texts: DisplayTexts,
): DisplayLine | null {
  const { key } = field;
  const label = fieldLabel(field);
  const rows = tableRows(value);
  // A section row has no cells: its required columns are not missing.
  const data = Array.isArray(value) ? value.filter((r) => !isSectionRow(r)) : value;
  const alert = tableAlert(p, field.columns, data);
  if (rows.length === 0) {
    if (field.required) {
      return { kind: 'value', key, label, text: texts.empty, alert: true };
    }
    return alert ? { kind: 'value', key, label, text: texts.rows(0), alert } : null;
  }
  if (tables === 'summary') {
    return { kind: 'value', key, label, text: texts.rows(rows.length), alert };
  }
  const columns = shownColumns(p, a, field);
  return {
    kind: 'table',
    key,
    label,
    columns: columns.map((c) => ({ key: c.key, label: c.label })),
    rows: rows.map((row) => tableRowLine(p, columns, row, texts)),
    alert,
  };
}

/**
 * Values of the typed annotation in the order of the fields, with the `label`: empty
 * optional ones omitted; empty required ones as `id: —` (alert); `ref` as
 * `data: → User.name` (broken: `→ (broken reference)`, alert). Empty on a
 * free annotation or one of a nonexistent type.
 */
export function typedDisplayLines(
  p: Project,
  a: Annotation,
  options: DisplayOptions,
): DisplayLine[] {
  const texts = options.texts ?? DEFAULT_DISPLAY_TEXTS;
  const resolved = typeOfAnnotation(p, a);
  const type = resolved?.type;
  if (!resolved || !type || !a.values) return [];
  const values = resolvedPlain(p, a, type);
  const lines: DisplayLine[] = [];
  for (const field of type.fields) {
    const { key } = field;
    const label = fieldLabel(field);
    const value = values[key];
    if (field.type === 'table') {
      const line = tableLine(p, a, field, value, options.tables, texts);
      if (line) lines.push(line);
      continue;
    }
    if (field.type === 'object') {
      const summary = objectSummary(
        p,
        field,
        value,
        texts,
        shownAt(type, [key], values, styleOf(p, a) !== undefined),
      );
      if (summary.text !== '' || summary.alert) {
        lines.push({
          kind: 'value',
          key,
          label,
          text: summary.text,
          alert: summary.alert,
        });
      }
      continue;
    }
    if (value === undefined || isEmptyValue(value, field)) {
      if (field.required) {
        lines.push({ kind: 'value', key, label, text: texts.empty, alert: true });
      }
      continue;
    }
    if (field.type === 'ref') {
      const ref = parseRefValue(value);
      const target = ref ? resolveRef(p, ref) : null;
      lines.push({
        kind: 'value',
        key,
        label,
        text: `→ ${ref && target ? refLabel(p, ref, texts) : texts.broken}`,
        alert: !target,
      });
      continue;
    }
    lines.push({
      kind: 'value',
      key,
      label,
      // A tag set shows the tag names, as the chips and the readers do (the stored value holds ids).
      text: field.type === 'tagSet' ? tagSetText(p, field.set, value) : cellText(value),
      alert: simpleAlert(field, value),
    });
  }
  return lines;
}

/** File name: the last segment of the path. */
function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** "Definition" of a type on a platform: the file that defines the `code` symbol. */
export interface CodeDefinition {
  /** Specialization that owns the type: its `repo` gives the file link (`codeLink`). */
  readonly specId: string;
  /** Platform id. */
  readonly platform: string;
  /** Platform name declared by the specialization (the id if nobody declares it). */
  readonly platformName: string;
  /** `code.<platform>.path`, relative to the repository root. */
  readonly path: string;
  /** Last segment of the path (the file name). */
  readonly fileName: string;
  /** `code.<platform>.symbol`. */
  readonly symbol: string;
}

/**
 * "Definition" of a type: one entry per platform whose `code` has `path` (the file that
 * defines the symbol), in `code` order. `specId` is the specialization that owns the type. With
 * `values` (the annotation's), the `path` and `symbol` are those of the `variants` case that they
 * choose (`resolveCode`); without `values`, the field's `default` or the base apply.
 */
export function typeCodeDefinitions(
  p: Project,
  specId: string,
  type: Pick<SpecAnnotationType, 'code'> & Partial<Pick<SpecAnnotationType, 'fields'>>,
  values?: Readonly<Record<string, JsonValue>> | null,
): CodeDefinition[] {
  return Object.entries(type.code ?? {}).flatMap(([platform, own]) => {
    const code = resolveCode(own, values, type.fields ?? []);
    return code.path === undefined
      ? []
      : [
          {
            specId,
            platform,
            platformName: findPlatform(p, platform)?.name ?? platform,
            path: code.path,
            fileName: fileNameOf(code.path),
            symbol: code.symbol,
          },
        ];
  });
}

/** Raw values of an annotation of a nonexistent type (read-only). */
export function rawValueLines(a: Annotation): { key: string; text: string }[] {
  if (!a.values) return [];
  return Object.entries(a.values)
    .filter(([, value]) => !isEmptyValue(value))
    .map(([key, value]) => ({
      key,
      text:
        isRecord(value) || Array.isArray(value) ? JSON.stringify(value) : cellText(value),
    }));
}

/**
 * Types of the same specialization that accept `child` in `allowedChildren` (by id or by
 * clause; to explain what to create before a type with `requiresOwner`, e.g. Button or Image).
 */
export function ownerTypesOf(p: Project, child: AnnotationTypeRef): SpecAnnotationType[] {
  const spec = getSpec(p, child.specId);
  if (!spec) return [];
  const owners: SpecAnnotationType[] = [];
  for (const typeId of ownerTypeIds(spec, child.typeId)) {
    const owner = findSpecType(p, { specId: child.specId, typeId });
    if (owner) owners.push(owner.type);
  }
  return owners;
}

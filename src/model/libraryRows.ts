import { isRowsNode, isRunsKey, rowScopeKeys } from './components/componentFormat';
import { fieldRoot, isReservedFieldName } from './components/expressions';
import { isRecord } from './isRecord';
import type { ModelMessageTemplateCode } from './messages';
import type { SpecAnnotationType, SpecColumn, SpecField } from './spec';

// The library validator's checks of the nodes that read the rows of a `table`: `repeat`, `polyline`, `$join`, the
// runs table, `$rows` and the `src` of an `image` inside a row. A `repeat` may sit inside a `repeat` (stage #4119,
// decision 23), so every check walks the template with the chain of the row scopes around the node: the innermost
// table first, then the enclosing ones, then the type's own fields. Pure: no DOM, no Node APIs.

type Params = Readonly<Record<string, string | number>>;

/** Where the checks put their findings (the validator's `Collector`). */
export interface RowIssueSink {
  error(
    file: string,
    path: string,
    code: ModelMessageTemplateCode,
    params?: Params,
  ): void;
  warning(
    file: string,
    path: string,
    code: ModelMessageTemplateCode,
    params?: Params,
  ): void;
}

/**
 * The table a rows node reads, as the checks know it: its dotted path (`variations.options`) and its columns
 * (`undefined` when the node reads no known table: a `count` repeat or a field that is not a table).
 */
interface RowScope {
  readonly path: string;
  readonly columns: ReadonlyMap<string, SpecColumn> | undefined;
}

type Resolved =
  | { readonly kind: 'table'; readonly scope: RowScope; readonly topLevel: string | null }
  | { readonly kind: 'other'; readonly fieldType: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'none' };

const NO_SCOPE: RowScope = { path: '', columns: undefined };

const columnMap = (columns: readonly SpecColumn[]): Map<string, SpecColumn> =>
  new Map(columns.map((c) => [c.key, c]));

/**
 * What a rows node's `field` names: a `table` column of the nearest enclosing row that has a column of that
 * name, else a field of the type (`topLevel` is its key). A column that is not a table shadows a top-level table of
 * the same name, like the engine's row scope does.
 */
function resolveField(
  key: unknown,
  scopes: readonly RowScope[],
  fields: ReadonlyMap<string, SpecField>,
): Resolved {
  if (typeof key !== 'string') return { kind: 'none' };
  const [root = '', ...rest] = key.split('.');
  for (const scope of scopes) {
    const column = scope.columns?.get(root);
    if (column === undefined) continue;
    return memberResolved(memberAt(column, rest), `${scope.path}.${key}`, null);
  }
  const field = fields.get(root);
  return field === undefined
    ? { kind: 'missing' }
    : memberResolved(memberAt(field, rest), key, root);
}

/** What a member (a column or a field, at the end of a path) is to a rows node: a table with its columns, or another kind. */
function memberResolved(
  member: SpecColumn | undefined,
  path: string,
  topLevel: string | null,
): Resolved {
  if (member === undefined) return { kind: 'missing' };
  return member.type === 'table'
    ? { kind: 'table', scope: { path, columns: columnMap(member.columns) }, topLevel }
    : { kind: 'other', fieldType: member.type };
}

function reachedMember(
  root: SpecColumn | undefined,
  rest: readonly string[],
): SpecColumn | undefined {
  return root === undefined ? undefined : memberAt(root, rest);
}

/** The member a dotted path reaches from `root`: each part after the first is an inner field of an `object`. */
export function memberAt(
  root: SpecColumn,
  rest: readonly string[],
): SpecColumn | undefined {
  let member: SpecColumn | undefined = root;
  for (const part of rest) {
    member =
      member?.type === 'object' ? member.fields.find((f) => f.key === part) : undefined;
  }
  return member;
}

const scopeOf = (resolved: Resolved): RowScope =>
  resolved.kind === 'table' ? resolved.scope : NO_SCOPE;

/** The field an expression key cites: `$field`, `$has`, `$switch`, `$rows` (a text) or the first item of `$eq`. */
function citedName(key: string, value: unknown): string | undefined {
  if (key === '$eq') {
    const first: unknown = Array.isArray(value) ? value[0] : undefined;
    return typeof first === 'string' ? first : undefined;
  }
  const cites =
    key === '$field' || key === '$has' || key === '$switch' || key === '$rows';
  return cites && typeof value === 'string' ? value : undefined;
}

/**
 * Notes a citation (first place of each name). `$index` is the row index of a `repeat`, `$anchor.*` come from the
 * anchor and `$container.*` from the container: they are not fields of the type (but `$rows` names a table).
 */
function note(out: Map<string, string>, key: string, name: string, at: string): void {
  if (key !== '$rows' && isReservedFieldName(name)) return;
  if (!out.has(name)) out.set(name, key === '$eq' ? `${at}[0]` : at);
}

/**
 * Where each field key is cited in the template's JSON (first place of each), with the path
 * inside the file. Mirrors `referencedFields` (`$field`, `$has`, `$switch` and the first item of
 * `$eq`), which only returns the keys. `inRow`: the scan of a row's own expressions, where a nested rows node's
 * `field` is not a citation (the walk of `rowNodes` checks it against the row scopes).
 */
export function fieldReferences(
  node: unknown,
  path: string,
  out: Map<string, string> = new Map(),
  runsItem = false,
  inRow = false,
): Map<string, string> {
  if (Array.isArray(node)) {
    node.forEach((item, i) =>
      fieldReferences(item, `${path}[${i}]`, out, runsItem, inRow),
    );
  } else if (isRecord(node)) {
    const rows = isRowsNode(node, runsItem);
    // `repeat` and `polyline`: the `template` (or the `x` and `y`) reads columns of the row (see `repeatChecks`), not fields of the type.
    const skipped = rows ? rowScopeKeys(node) : [];
    for (const [key, value] of Object.entries(node)) {
      if (!skipped.includes(key))
        scanEntry(node, key, value, `${path}.${key}`, out, rows, inRow);
    }
  }
  return out;
}

/** One entry of an object: a citation, the `field` of a rows node, or a value to look into. */
function scanEntry(
  node: Record<string, unknown>,
  key: string,
  value: unknown,
  at: string,
  out: Map<string, string>,
  rows: boolean,
  inRow: boolean,
): void {
  const source = rows && (key === 'field' || key === 'columns');
  const isField = source && typeof value === 'string';
  const name = source ? undefined : citedName(key, value);
  if (name !== undefined) note(out, key, name, at);
  else if (!isField) fieldReferences(value, at, out, isRunsKey(node, key), inRow);
  else if (!inRow && !out.has(value)) out.set(value, at);
}

/** A node of the template and the row scopes around it (innermost first). */
type Visit = (
  node: Record<string, unknown>,
  path: string,
  scopes: readonly RowScope[],
  rows: boolean,
) => void;

/**
 * Walks the template's JSON calling `visit` on every object. A rows node (`repeat`, `polyline`, runs table, `$join`)
 * is visited with the scopes outside it, and only its row expressions (`template`, `x` and `y`) are entered, with
 * its own table in front of the chain.
 */
function walk(
  node: unknown,
  path: string,
  scopes: readonly RowScope[],
  fields: ReadonlyMap<string, SpecField>,
  visit: Visit,
  runsItem = false,
): void {
  if (Array.isArray(node)) {
    node.forEach((item, i) =>
      walk(item, `${path}[${i}]`, scopes, fields, visit, runsItem),
    );
    return;
  }
  if (!isRecord(node)) return;
  if (isRowsNode(node, runsItem)) {
    visit(node, path, scopes, true);
    // A `repeat` over `columns` reads one row per column: its row expressions name no column of the table.
    const own =
      typeof node.columns === 'string'
        ? NO_SCOPE
        : scopeOf(resolveField(node.field, scopes, fields));
    for (const key of rowScopeKeys(node))
      walk(node[key], `${path}.${key}`, [own, ...scopes], fields, visit);
    return;
  }
  visit(node, path, scopes, false);
  for (const [key, value] of Object.entries(node))
    walk(value, `${path}.${key}`, scopes, fields, visit, isRunsKey(node, key));
}

/** The error code of a rows node whose field is not a table: the `polyline`, a `$join` (its body is at `….$join`) or a `repeat`. */
function notTableCode(
  node: Record<string, unknown>,
  at: string,
):
  | 'library.polylineNotTable'
  | 'library.joinNotTable'
  | 'library.sumNotTable'
  | 'library.repeatNotTable' {
  if (node.type === 'polyline') return 'library.polylineNotTable';
  if (at.endsWith('.$sum')) return 'library.sumNotTable';
  return at.endsWith('.$join') ? 'library.joinNotTable' : 'library.repeatNotTable';
}

/** The row's own citations that name neither a column of an enclosing row nor a field of the type. */
function rowCitationIssues(
  node: Record<string, unknown>,
  at: string,
  chain: readonly RowScope[],
  fields: ReadonlyMap<string, SpecField>,
  type: SpecAnnotationType,
  report: (where: string, code: ModelMessageTemplateCode, params: Params) => void,
  used: Set<string>,
): void {
  const inner = new Map<string, string>();
  for (const rowKey of rowScopeKeys(node))
    fieldReferences(node[rowKey], `${at}.${rowKey}`, inner, false, true);
  const own = chain[0] as RowScope;
  for (const [name, where] of inner) {
    const root = fieldRoot(name);
    if (chain.some((scope) => scope.columns?.has(root) === true)) continue;
    if (fields.has(root)) {
      used.add(root);
    } else if (own.columns !== undefined) {
      report(where, 'library.repeatRowUnknownColumn', {
        name,
        key: own.path,
        typeId: type.id,
      });
    } else {
      report(where, 'library.repeatRowUnknown', { name, typeId: type.id });
    }
  }
}

/** Where a rows node names its table: its `columns` (a `repeat` over the columns) or its `field`. */
function sourcePath(node: Record<string, unknown>, at: string): string {
  return `${at}.${typeof node.columns === 'string' ? 'columns' : 'field'}`;
}

/** The key a rows node reads its table from: `columns` of a `repeat` over the columns, else `field`. */
function rowsSource(node: Record<string, unknown>): unknown {
  return typeof node.columns === 'string' ? node.columns : node.field;
}

/**
 * The drawing's `repeat`s, `polyline`s and `$join`s, at every level: the cited field is a `table` column of an
 * enclosing row or a `table` field of the type (error if it exists and is not; a nested one that exists nowhere is
 * `library.repeatNotTable` too, since nothing else points it out) and the row's expressions (the `template` of a
 * `repeat` or a `$join`, the `x` and `y` of a `polyline`) only read columns of that table, of an enclosing table or
 * fields of the type (error on the others). Returns the type's field keys (that are not columns) read in them, for
 * the unused-field warning.
 */
export function repeatChecks(
  type: SpecAnnotationType,
  path: string,
  rawTemplate: unknown,
  out: RowIssueSink,
): Set<string> {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  const used = new Set<string>();
  walk(rawTemplate, 'template', [], fields, (node, at, scopes, rows) => {
    if (!rows) return;
    const overColumns = typeof node.columns === 'string';
    const resolved = resolveField(rowsSource(node), scopes, fields);
    const source = rowsSource(node);
    const key = typeof source === 'string' ? source : '';
    if (resolved.kind === 'other' || (resolved.kind === 'missing' && scopes.length > 0)) {
      // A nonexistent top-level field was already pointed out ("the drawing uses the field ..., which the type does not declare").
      const fieldType = resolved.kind === 'other' ? resolved.fieldType : 'nonexistent';
      out.error(path, sourcePath(node, at), notTableCode(node, at), {
        key,
        fieldType,
        typeId: type.id,
      });
    }
    if (resolved.kind === 'table' && resolved.topLevel !== null)
      used.add(resolved.topLevel);
    rowCitationIssues(
      node,
      at,
      [overColumns ? NO_SCOPE : scopeOf(resolved), ...scopes],
      fields,
      type,
      (where, code, params) => out.error(path, where, code, params),
      used,
    );
  });
  return used;
}

/** Where a node's own `$rows` are cited, outside the row expressions of a rows node (`count`, …). */
function rowsOutsideRow(
  node: unknown,
  path: string,
  skip: readonly string[],
  out: { key: string; path: string }[] = [],
): { key: string; path: string }[] {
  if (Array.isArray(node)) {
    node.forEach((item, i) => rowsOutsideRow(item, `${path}[${i}]`, skip, out));
    return out;
  }
  if (!isRecord(node)) return out;
  for (const [key, value] of Object.entries(node)) {
    if (skip.includes(key)) continue;
    if (key === '$rows' && typeof value === 'string')
      out.push({ key: value, path: `${path}.${key}` });
    else rowsOutsideRow(value, `${path}.${key}`, [], out);
  }
  return out;
}

/**
 * `$rows` counts the rows of a `table`: the column of the innermost enclosing row that has that name (it shadows the
 * type's field) or, with none, a `table` field of the type; one of another kind is an error, a nonexistent one was
 * already pointed out.
 */
export function rowsChecks(
  type: SpecAnnotationType,
  path: string,
  rawTemplate: unknown,
  out: RowIssueSink,
): void {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  const check = (key: string, at: string, scopes: readonly RowScope[]): void => {
    // The innermost enclosing row that has a column of this name decides, whatever its type (as the engine reads it:
    // the column shadows the type's field); with none, the name reads the type's field.
    const [root = '', ...rest] = key.split('.');
    const column = scopes.map((s) => s.columns?.get(root)).find((c) => c !== undefined);
    const start = column ?? fields.get(root);
    const fieldType = start === undefined ? undefined : memberAt(start, rest)?.type;
    if (fieldType !== undefined && fieldType !== 'table')
      out.error(path, at, 'library.rowsNotTable', { key, fieldType, typeId: type.id });
  };
  walk(rawTemplate, 'template', [], fields, (node, at, scopes, rows) => {
    if (rows) {
      for (const ref of rowsOutsideRow(node, at, rowScopeKeys(node)))
        check(ref.key, ref.path, scopes);
    } else if (typeof node.$rows === 'string') {
      check(node.$rows, `${at}.$rows`, scopes);
    }
  });
}

/**
 * The `src` of an `image` node bound to a field (`{ "$field": k }`) reads a text: outside a
 * `repeat`, `k` is a `string` field of the type; inside, it is a `string` column of the nearest enclosing row that
 * has it (which shadows the type's field) or, if not a column, a `string` field of the type. A
 * nonexistent key is already pointed out by the other checks; no origin is declared.
 */
export function imageChecks(
  type: SpecAnnotationType,
  path: string,
  rawTemplate: unknown,
  out: RowIssueSink,
): void {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  walk(rawTemplate, 'template', [], fields, (node, at, scopes, rows) => {
    const src = rows || node.type !== 'image' ? undefined : node.src;
    if (isRecord(src) && typeof src.$field === 'string')
      imageSrcIssue(type, path, `${at}.src.$field`, src.$field, scopes, fields, out);
  });
}

/** One `image` `src` bound to the field `key`: a column of the nearest row that has it, else a field of the type. */
function imageSrcIssue(
  type: SpecAnnotationType,
  path: string,
  at: string,
  key: string,
  scopes: readonly RowScope[],
  fields: ReadonlyMap<string, SpecField>,
  out: RowIssueSink,
): void {
  const [root = '', ...rest] = key.split('.');
  const scope = scopes.find((s) => s.columns?.has(root) === true);
  const rootColumn = scope?.columns?.get(root);
  // A path that leads nowhere is the library's "unknown path" warning, not a kind error.
  const reached = reachedMember(rootColumn ?? fields.get(root), rest);
  if (reached === undefined || reached.type === 'string') return;
  if (rootColumn !== undefined)
    out.error(path, at, 'library.imageColumnNotString', {
      key,
      table: scope?.path ?? '',
      typeId: type.id,
      fieldType: reached.type,
    });
  else
    out.error(path, at, 'library.imageFieldNotString', {
      key,
      fieldType: reached.type,
      typeId: type.id,
    });
}

/**
 * A dotted path the drawing reads (`variant.label`) that the type's `object` fields do not have: a warning at the node
 * that reads it, naming the path. The root that is not a field of the type is `library.fieldUndeclared`, not this.
 * `where` is `fieldReferences` of the template: each name with the path of its first citation.
 */
export function unknownPathChecks(
  type: SpecAnnotationType,
  path: string,
  where: ReadonlyMap<string, string>,
  out: RowIssueSink,
): void {
  for (const [name, at] of where) {
    if (!name.includes('.')) continue;
    const [root = '', ...rest] = name.split('.');
    const start = type.fields.find((f) => f.key === root);
    if (start !== undefined && memberAt(start, rest) === undefined)
      out.warning(path, at, 'library.fieldPathUnknown', { path: name, typeId: type.id });
  }
}

/**
 * The `preview` of a `table` field is a list of rows, and the rows' columns exist, at every level of the nested
 * tables (a nested table's cell is a list of rows too). The path of a finding is the whole one:
 * `preview.variations[0].options[1].state`.
 */
export function previewRows(
  type: SpecAnnotationType,
  field: Extract<SpecField, { type: 'table' }>,
  key: string,
  value: unknown,
  path: string,
  out: RowIssueSink,
): void {
  previewTable(type, field.columns, key, value, `preview.${key}`, path, out);
}

function previewTable(
  type: SpecAnnotationType,
  columns: readonly SpecColumn[],
  tableKey: string,
  value: unknown,
  at: string,
  path: string,
  out: RowIssueSink,
): void {
  if (value === null) return;
  if (!Array.isArray(value)) {
    out.warning(path, at, 'library.previewTableNotList', {
      key: tableKey,
      typeId: type.id,
    });
    return;
  }
  const byKey = columnMap(columns);
  value.forEach((row: unknown, i) => {
    if (!isRecord(row)) return;
    for (const [name, cell] of Object.entries(row)) {
      if (name === '_id') continue;
      const cellAt = `${at}[${i}].${name}`;
      previewCell(type, byKey.get(name), name, tableKey, cell, cellAt, path, out);
    }
  });
}

/** One cell of a `preview` row: an unknown column, or the member the column describes. */
function previewCell(
  type: SpecAnnotationType,
  column: SpecColumn | undefined,
  name: string,
  tableKey: string,
  cell: unknown,
  at: string,
  path: string,
  out: RowIssueSink,
): void {
  if (column === undefined) {
    out.warning(path, at, 'library.previewColumnUnknown', {
      column: name,
      key: tableKey,
      typeId: type.id,
    });
    return;
  }
  previewMember(type, column, `${tableKey}.${name}`, cell, at, path, out);
}

/** The value of a member of a table row or an object: a nested table's rows, an object, or a simple value (never a list). */
function previewMember(
  type: SpecAnnotationType,
  member: SpecColumn,
  key: string,
  value: unknown,
  at: string,
  path: string,
  out: RowIssueSink,
): void {
  if (member.type === 'table') {
    previewTable(type, member.columns, key, value, at, path, out);
  } else if (member.type === 'object') {
    previewObject(type, member, key, value, at, path, out);
  } else if (Array.isArray(value)) {
    out.warning(path, at, 'library.previewNotTable', { key, typeId: type.id });
  }
}

/**
 * The `preview` of an `object` field is an object whose keys are inner fields of it, at every level (an inner table's
 * rows and an inner object are checked the same way). The path of a finding is the whole one: `preview.variant.chips[0].name`.
 */
export function previewObject(
  type: SpecAnnotationType,
  field: Extract<SpecColumn, { type: 'object' }>,
  key: string,
  value: unknown,
  at: string,
  path: string,
  out: RowIssueSink,
): void {
  if (value === null) return;
  if (!isRecord(value)) {
    out.warning(path, at, 'library.previewObjectNotObject', { key, typeId: type.id });
    return;
  }
  const byKey = columnMap(field.fields);
  for (const [name, inner] of Object.entries(value)) {
    const member = byKey.get(name);
    if (member === undefined)
      out.warning(path, `${at}.${name}`, 'library.previewObjectKeyUnknown', {
        name,
        key,
        typeId: type.id,
      });
    else previewMember(type, member, `${key}.${name}`, inner, `${at}.${name}`, path, out);
  }
}

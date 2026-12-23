/**
 * Component engine (ME4): expansion of the `repeat` node (the drawn table, `formatVersion` 2).
 *
 * `expandRepeats` runs before the engine (`instantiate` and `measureComponent`): it replaces
 * each `repeat` with a frame holding one copy of the `template` per row of the `table` field,
 * and delivers the column values as extra fields with a name of their own for each row
 * (`$r0_1:key`). In the copies, the expressions that cite a column (`$field`, `$has`, `$eq`,
 * `$switch`) come to cite that extra field, which makes the column **shadow** the type's field
 * of the same name without the engine knowing about scope. Pure function: the result only has
 * nodes the engine already knows.
 *
 * Size on the rows axis (`height` in `column`, `width` in `row`):
 * - without `distribute` (or `"none"`): the generated frame is `hug` on that axis and so is each
 *   row, except for what the `repeat` and the `template` say; a `fill` in the `template` counts
 *   as 0 (engine warning);
 * - `layout` (formatVersion 4) in place of `direction` + `gap`: the generated frame takes this
 *   `layout` (`row`, `column` or `grid`) as is. `row`/`column` follow the `direction` rule; the
 *   grid hugs on both axes (the `repeat`'s `width`/`height` rules if present) and each cell is
 *   `fill` in the cell;
 * - `distribute: "fill"` (formatVersion 4): the generated frame is `fill` on that axis (it takes
 *   the parent's) and each row is `fill`, so the rows split the axis equally minus the `gap`s.
 *   An explicit value (px, `hug`, `%`, or `fill` itself) in the `repeat`/`template` counts as
 *   written.
 *
 * A `text` node's `runs` item `{ "field", "template" }` (`formatVersion` 4) is expanded the same
 * way: one scoped copy of its `template` (a run) per row, in place of the item, with the same
 * `$r<n>_<i>:` scope, so that the engine only sees literal runs. A `markdown` item
 * (`{ "markdown": <text> }`) is expanded in the same place, into the runs of its text, and so is a `markup` item
 * (`{ "markup": <text>, "format": "<id>" }`), through the inline format the component carries: each tag occurrence
 * reads its attributes through a `$m<n>_<i>:` scope, copied like a row's.
 */
import type {
  ComponentFile,
  Condition,
  Expr,
  FieldRow,
  FieldValue,
  FieldValues,
  FrameTemplate,
  LayoutSpec,
  RepeatTemplate,
  MarkdownRunTemplate,
  MarkupRunTemplate,
  PolylineTemplate,
  RunsTableTemplate,
  TemplateNode,
  TextRunItem,
  TextRunTemplate,
} from './componentFormat';
import {
  isBranchingTemplate,
  isMarkdownItem,
  isMarkupItem,
  isRunsTable,
} from './componentFormat';
import {
  MARKUP_OPEN_TAG_LIMIT,
  MARKUP_PIECE_LIMIT,
  markupRuns,
  type TagParts,
} from './markupRuns';
import { markdownRuns, type MentionFaces } from './markdownRuns';
import { MENTION_FACES_FIELD, MENTION_TEXT_PREFIX } from '../mentionGrammar';
import type { MentionFace } from '../mentions';
import { normalizeEmail } from '../threadUsers';
import { defaultMonoFamily, type ResolvedTokens } from './tokens';
import { templateMessage } from '../messages';
import { textsOf } from '../messages/collector';
import type { ModelMessage } from '../modelMessage';
import {
  dataRangeOf,
  polylinePointsOf,
  type PolylineBounds,
  type PolylinePoint,
} from './polyline';
import {
  INDEX_FIELD,
  COLUMN_FIELD_PREFIX,
  COLUMN_PARTS,
  TAG_FIELD_PREFIX,
  TAG_PARTS,
  tagsKey,
  columnsKey,
  desugarRowPseudo,
  columnsOf,
  evaluate,
  evaluateCondition,
  evaluateText,
  linesCitations,
  linesNodeName,
  fieldRoot,
  readPath,
  referencedFields,
  repeatInnerFields,
  rowsOf,
  toNumber,
} from './expressions';

// The rows of a `table` field live with the expressions (`$join` reads them); the engine files import them from here.
export { columnsOf, rowsOf };

/** Ceiling on the rows of a `repeat` by `count`. */
export const REPEAT_COUNT_LIMIT = 1000;

/**
 * Ceiling on the template instances of a whole drawing: the rows of every `repeat` at every level, summed
 * (decision 22 of #4119). The rows past it are not drawn and the drawing warns once.
 */
export const REPEAT_TOTAL_LIMIT = 2000;

const INHERITED_KEYS = [
  'visible',
  'opacity',
  'rotation',
  'scale',
  'filter',
  'blendMode',
  'overlay',
  'anchors',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'span',
  'weight',
  'weightFill',
  'position',
  'ignorePadding',
] as const;

/** What the generated frame inherits from the `repeat` (only the keys present). */
function inheritedKeys(node: RepeatTemplate): Partial<FrameTemplate> {
  const out: Record<string, unknown> = {};
  for (const key of INHERITED_KEYS) if (node[key] !== undefined) out[key] = node[key];
  return out;
}

/** The `repeat`'s line wrapping (v4), which the generated frame carries in its `layout` (only the keys present). */
function wrapKeys(node: RepeatTemplate): Partial<LayoutSpec> {
  const out: Record<string, unknown> = {};
  for (const key of ['wrap', 'lineGap', 'maxPerLine', 'maxLines'] as const)
    if (node[key] !== undefined) out[key] = node[key];
  return out;
}

/** The layout of the `repeat`'s rows: that of `layout` (v4, literal; by expression it counts as `column`) or that of `direction`. */
function layoutKind(node: RepeatTemplate): 'row' | 'column' | 'grid' {
  const type = node.layout === undefined ? node.direction : node.layout.type;
  return type === 'row' || type === 'grid' ? type : 'column';
}

/** Does the `repeat` wrap? With `wrap` the rows axis needs a limit to wrap against: it takes the parent's, as with `distribute`. */
function wraps(node: RepeatTemplate): boolean {
  const { wrap } = node.layout ?? node;
  return wrap !== undefined && wrap !== 'none';
}

/** Sizes of the generated frame: the `repeat`'s `width`/`height`, or the axis default (see the top). */
function wrapperSize(
  node: RepeatTemplate,
  kind: 'row' | 'column' | 'grid',
): Pick<FrameTemplate, 'width' | 'height'> {
  // The grid hugs on both axes (the `repeat`'s own `width`/`height` rules if present).
  if (kind === 'grid')
    return { width: node.width ?? 'hug', height: node.height ?? 'hug' };
  const column = kind === 'column';
  const rowsAxis = node.distribute === 'fill' || wraps(node) ? 'fill' : 'hug';
  return {
    width: node.width ?? (column ? 'fill' : rowsAxis),
    height: node.height ?? (column ? rowsAxis : 'fill'),
  };
}

/**
 * Size of a row on the rows axis: the `template`'s, or `hug` (`fill` with `distribute`).
 * In the grid the cell is `fill` in the cell (the frame's default): nothing to add.
 */
function rowSize(
  copy: FrameTemplate,
  kind: 'row' | 'column' | 'grid',
  distribute: boolean,
): Pick<FrameTemplate, 'width' | 'height'> {
  if (kind === 'grid') return {};
  const column = kind === 'column';
  const fallback = distribute ? 'fill' : 'hug';
  return column ? { height: copy.height ?? fallback } : { width: copy.width ?? fallback };
}

/** A `runs` item that `expandRepeats` replaces with runs: a runs table, a `markdown` item or a `markup` item. */
function isExpandedRunsItem(item: unknown): boolean {
  return isRunsTable(item) || isMarkdownItem(item) || isMarkupItem(item);
}

/** Does the template have any `repeat` node? */
export function hasRepeat(node: TemplateNode): boolean {
  if (node.type === 'repeat') return true;
  if (node.type === 'text') return (node.runs ?? []).some(isExpandedRunsItem);
  return node.type === 'frame' && (node.children ?? []).some(hasRepeat);
}

/** The names of the `template`'s text nodes that a `$lines` of the same `template` cites (the node on the same row). */
function linesNames(template: unknown): ReadonlySet<string> {
  const cited = new Set([...linesCitations(template)].map(linesNodeName));
  const names = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== 'object' || node === null) return;
    const record = node as Record<string, unknown>;
    if (
      record.type === 'text' &&
      typeof record.name === 'string' &&
      cited.has(record.name)
    )
      names.add(record.name);
    Object.values(record).forEach(walk);
  };
  walk(template);
  return names;
}

/** Replaces the field key that is a column with the row's extra field (`$field`, `$has`, `$switch`, `$eq`). */
function scopedFieldEntry(
  key: string,
  item: unknown,
  columns: ReadonlySet<string>,
  scope: string,
): unknown {
  // A dotted name (`price.amount`) is the row's column `price` walked: the scoped extra field keeps the whole path.
  const rename = (name: string): string =>
    columns.has(fieldRoot(name)) ? `${scope}:${name}` : name;
  if (
    (key === '$field' || key === '$has' || key === '$switch' || key === '$rows') &&
    typeof item === 'string'
  )
    return rename(item);
  if (key === '$eq' && Array.isArray(item) && typeof item[0] === 'string')
    return [rename(item[0]), ...item.slice(1)];
  return undefined;
}

/** The columns of the `table` named `field` (a type field or a scoped row field), or none while the name is unknown. */
type TableColumns = (field: string) => ReadonlySet<string> | undefined;

/** A node's `field` that names a column of the row: the row's extra field. */
function renamedField(
  field: unknown,
  columns: ReadonlySet<string>,
  scope: string,
): unknown {
  return typeof field === 'string' && columns.has(fieldRoot(field))
    ? `${scope}:${field}`
    : field;
}

/**
 * The body of a `$join` in the row's scope (stage #4134): its `field` follows the row's column, and its `template`
 * is scoped except for the names the joined table's own columns and `$index` stand for (the innermost row first).
 */
function scopedJoin(
  body: Record<string, unknown>,
  columns: ReadonlySet<string>,
  scope: string,
  lines: ReadonlySet<string>,
  tables: TableColumns | undefined,
): Record<string, unknown> {
  const field = renamedField(body.field, columns, scope);
  const own = typeof field === 'string' ? tables?.(field) : undefined;
  const outer = new Set([...columns].filter((c) => c !== INDEX_FIELD && !own?.has(c)));
  return Object.fromEntries(
    Object.entries(body).map(([key, item]) => [
      key,
      key === 'field'
        ? field
        : scoped(item, key === 'template' ? outer : columns, scope, lines, tables),
    ]),
  );
}

/**
 * A running `$sum` (`range` `before` or `through`) of a `repeat` over `field`, in the row copy: the body gets `at`, the
 * scoped `$index` of the row (`indexKey`), which the engine reads. A nested `repeat` over the same `field` binds its own.
 */
function bindRunningSums(node: unknown, field: string, indexKey: string): unknown {
  if (Array.isArray(node))
    return node.map((item) => bindRunningSums(item, field, indexKey));
  if (typeof node !== 'object' || node === null) return node;
  const record = node as Record<string, unknown>;
  if (record.type === 'repeat' && record.field === field) return node;
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key,
      key === '$sum'
        ? boundSum(item, field, indexKey)
        : bindRunningSums(item, field, indexKey),
    ]),
  );
}

/** The body of a `$sum`: bound to the row when it is a running sum over `field`; its `template` is searched too. */
function boundSum(body: unknown, field: string, indexKey: string): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return body;
  const spec = body as Record<string, unknown>;
  const running = spec.range === 'before' || spec.range === 'through';
  return running && spec.field === field && spec.at === undefined
    ? { ...spec, at: indexKey }
    : spec;
}

/** A `runs` list in the row's scope: a runs table keeps its `template` (it scopes when it expands) and follows the column in its `field`. */
function scopedRuns(
  runs: readonly unknown[],
  columns: ReadonlySet<string>,
  scope: string,
  lines: ReadonlySet<string>,
  tables: TableColumns | undefined,
): unknown[] {
  return runs.map((item) =>
    isRunsTable(item)
      ? { ...item, field: renamedField(item.field, columns, scope) }
      : scoped(item, columns, scope, lines, tables),
  );
}

/** The keys of a `polyline` that read one row of its own table: its own columns and `$index` stay unscoped there. */
const POLYLINE_ROW_KEYS: ReadonlySet<string> = new Set(['x', 'y']);

/**
 * A `polyline` in the row's scope (stage #4134): its `field` follows the row's column, and the `x` and `y` it reads per
 * point are scoped except for the names the table's own columns and `$index` stand for (the innermost row first). The
 * bounds are read in the instance's scope, so they follow the row like any other key.
 */
function scopedPolyline(
  body: Record<string, unknown>,
  columns: ReadonlySet<string>,
  scope: string,
  lines: ReadonlySet<string>,
  tables: TableColumns | undefined,
): Record<string, unknown> {
  const field = renamedField(body.field, columns, scope);
  const own = typeof field === 'string' ? tables?.(field) : undefined;
  const outer = new Set([...columns].filter((c) => c !== INDEX_FIELD && !own?.has(c)));
  return Object.fromEntries(
    Object.entries(body).map(([key, item]) => [
      key,
      key === 'field'
        ? field
        : scoped(
            item,
            POLYLINE_ROW_KEYS.has(key) ? outer : columns,
            scope,
            lines,
            tables,
          ),
    ]),
  );
}

/** The entries that hold rows of a table in the row's scope: the body of a `$join` or a `$sum` and a `runs` list (none for any other key). */
function scopedRowsEntry(
  key: string,
  item: unknown,
  columns: ReadonlySet<string>,
  scope: string,
  lines: ReadonlySet<string>,
  tables: TableColumns | undefined,
): unknown {
  if (key === 'runs' && Array.isArray(item))
    return scopedRuns(item, columns, scope, lines, tables);
  if (
    (key !== '$join' && key !== '$sum') ||
    typeof item !== 'object' ||
    item === null ||
    Array.isArray(item)
  )
    return undefined;
  return scopedJoin(item as Record<string, unknown>, columns, scope, lines, tables);
}

/** An entry of the JSON in the row's scope: replaces the field key that is a column with the extra field. */
function scopedEntry(
  key: string,
  item: unknown,
  columns: ReadonlySet<string>,
  scope: string,
  lines: ReadonlySet<string>,
  tables?: TableColumns,
): unknown {
  const field = scopedFieldEntry(key, item, columns, scope);
  if (field !== undefined) return field;
  // A `$lines` of a node on the same row comes to cite its count, with the row's scope.
  if (key === '$lines' && typeof item === 'string' && lines.has(linesNodeName(item)))
    return `${scope}:${linesNodeName(item)}`;
  const rows = scopedRowsEntry(key, item, columns, scope, lines, tables);
  if (rows !== undefined) return rows;
  return scoped(item, columns, scope, lines, tables);
}

/** What a `repeat` keeps of its own in the row's scope: its `template` as it is, its `field` renamed. */
function scopedRepeatEntry(
  key: string,
  item: unknown,
  columns: ReadonlySet<string>,
  scope: string,
): unknown {
  if (key === 'template') return item;
  return key === 'field' ? renamedField(item, columns, scope) : undefined;
}

/**
 * Copies the JSON replacing the field keys that are columns with the row's extra field. A nested `repeat`'s
 * `field` is renamed too (a `table` column of this row is read from the row's extra field), but its `template` is
 * left as it is: it is scoped when the inner `repeat` expands, innermost row first (decision 20 of #4119), so an
 * inner column shadows an outer one of the same name. A `$join`, a runs table and a `polyline` in the row read their
 * `table` the same way (decisions 3 and 4 of #4134).
 */
function scoped(
  value: unknown,
  columns: ReadonlySet<string>,
  scope: string,
  lines: ReadonlySet<string>,
  tables?: TableColumns,
): unknown {
  if (Array.isArray(value))
    return value.map((item) => scoped(item, columns, scope, lines, tables));
  if (typeof value !== 'object' || value === null) return value;
  const record = value as { type?: unknown; name?: unknown };
  if (record.type === 'polyline')
    return scopedPolyline(
      value as Record<string, unknown>,
      columns,
      scope,
      lines,
      tables,
    );
  const isRepeat = record.type === 'repeat';
  const copy = Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      (isRepeat ? scopedRepeatEntry(key, item, columns, scope) : undefined) ??
        scopedEntry(key, item, columns, scope, lines, tables),
    ]),
  );
  const cited =
    record.type === 'text' && typeof record.name === 'string' && lines.has(record.name);
  return cited ? { ...copy, linesScope: scope } : copy;
}

/** The `polyline`s with `range: "shared"` of a row, at their position in it (the same node of every row has the same path). */
function mapSharedLines(
  node: TemplateNode,
  path: string,
  fn: (line: PolylineTemplate, path: string) => PolylineTemplate,
): TemplateNode {
  if (node.type === 'polyline') return node.range === 'shared' ? fn(node, path) : node;
  if (node.type !== 'frame' || node.children === undefined) return node;
  return {
    ...node,
    children: node.children.map((child, i) =>
      mapSharedLines(child, `${path}/${i}`, fn),
    ) as FrameTemplate['children'],
  };
}

/** Whether a row template holds a `polyline` with `range: "shared"` of its own (a nested `repeat` settles its own). */
function hasSharedLine(node: TemplateNode): boolean {
  if (node.type === 'polyline') return node.range === 'shared';
  if (node.type !== 'frame' || node.children === undefined) return false;
  return node.children.some(hasSharedLine);
}

/** A shared polyline with every bound it does not declare taken from the shared range. */
function withSharedBounds(
  line: PolylineTemplate,
  range: Required<PolylineBounds> | undefined,
): PolylineTemplate {
  // The polyline is settled by its own `repeat`: an enclosing one never reads it again.
  if (range === undefined) return { ...line, range: 'own' };
  return {
    ...line,
    range: 'own',
    xMin: line.xMin ?? range.xMin,
    xMax: line.xMax ?? range.xMax,
    yMin: line.yMin ?? range.yMin,
    yMax: line.yMax ?? range.yMax,
  };
}

/** One row being expanded: its scope prefix (`$r0_1`), the columns it carries and the `$lines` names of its `template`. */
interface RowScope {
  /** The `table` field a `repeat` over `field` reads (a `columns` repeat inside it reads the row's cell). */
  readonly field?: string;
  readonly scope: string;
  readonly columns: ReadonlySet<string>;
  readonly lines: ReadonlySet<string>;
}

/** The scope of one row of a `repeat`; a `repeat` by `field` also names its table (a `columns` repeat inside reads the cell). */
function rowScopeOf(
  node: RepeatTemplate,
  scope: string,
  columns: ReadonlySet<string>,
  lines: ReadonlySet<string>,
): RowScope {
  return node.field === undefined
    ? { scope, columns, lines }
    : { field: node.field, scope, columns, lines };
}

export interface ExpandedComponent {
  readonly component: ComponentFile;
  readonly values: FieldValues;
  /** Warnings from the expansion (the `repeat`'s `table` field was not provided). */
  readonly warnings: readonly string[];
  /** The same warnings with code and parameters (`warnings` = the texts of these). */
  readonly messages: readonly ModelMessage[];
}

/**
 * The stored text and the faces of a mention chip (stage #4537, decisions 1 and 4): only a `markdown` item whose
 * text is exactly `{ "$field": <key> }`, or an `$if` whose taken branch is, and a scope that holds
 * `$mentionText.<key>` reads them; any other expression around the field draws the `@Name` text, as before.
 */
function mentionSource(
  expr: unknown,
  scope: Readonly<Record<string, FieldValue>>,
  row: Readonly<Record<string, FieldValue>>,
): { text: string; faces: MentionFaces } | undefined {
  const key = onlyFieldKey(takenBranch(expr, scope));
  // A repeat row's column of the same name shadows the top-level field: it holds no mentions.
  const text =
    key === undefined || key in row ? undefined : scope[`${MENTION_TEXT_PREFIX}${key}`];
  if (typeof text !== 'string') return undefined;
  const faces = new Map<string, MentionFace>();
  const rows = scope[MENTION_FACES_FIELD];
  for (const row of Array.isArray(rows) ? rows : []) {
    const face = row as unknown as MentionFace;
    if (typeof face?.email === 'string') faces.set(normalizeEmail(face.email), face);
  }
  return { text, faces };
}

/** `expr` itself or, through `$if`, the branch the scope takes (the note's text behind its placeholder). */
function takenBranch(
  expr: unknown,
  scope: Readonly<Record<string, FieldValue>>,
): unknown {
  if (typeof expr !== 'object' || expr === null || !('$if' in expr)) return expr;
  const branches = expr as { $if: Condition; then: unknown; else?: unknown };
  const taken = evaluateCondition(branches.$if, scope) ? branches.then : branches.else;
  return takenBranch(taken, scope);
}

/** The key of `{ "$field": <key> }` with nothing else in the object. */
function onlyFieldKey(expr: unknown): string | undefined {
  if (typeof expr !== 'object' || expr === null || Array.isArray(expr)) return undefined;
  const key = (expr as Record<string, unknown>)['$field'];
  return Object.keys(expr).length === 1 && typeof key === 'string' ? key : undefined;
}

/**
 * The component without `repeat` and the values with the rows' extra fields. Without a `repeat`
 * in the template it returns the same objects. Each row's `template` is `hug` on the rows axis
 * unless it says otherwise; the node becomes a frame that is `hug` on that axis and `fill` on
 * the other.
 */
export function expandRepeats(
  component: ComponentFile,
  values: FieldValues,
  tokens?: ResolvedTokens,
): ExpandedComponent {
  if (!hasRepeat(component.template))
    return { component, values, warnings: [], messages: [] };
  component = { ...component, template: desugarRowPseudo(component.template) };

  const extra: Record<string, FieldValue> = {};
  const messages: ModelMessage[] = [];
  let counter = 0;
  /** The rows being expanded, outermost first: each one's scope, columns and `$lines` names (decision 20 of #4119). */
  const chain: RowScope[] = [];
  /** The template instances drawn so far, over every `repeat` at every level, and whether the cap already warned. */
  let drawn = 0;
  let totalWarned = false;

  /** The rows of a `repeat` by `count`: one per index, empty, up to the ceiling. */
  const countRows = (node: RepeatTemplate): FieldRow[] => {
    const expr = node.count as Expr<number>;
    const wanted =
      typeof expr === 'number'
        ? expr
        : toNumber(evaluate<unknown>(expr, { ...values, ...extra }, undefined));
    const count = Math.max(0, Math.floor(wanted ?? 0));
    if (count > REPEAT_COUNT_LIMIT)
      messages.push(
        templateMessage('engine.repeatLimited', {
          limit: REPEAT_COUNT_LIMIT,
          name: node.name ?? 'repeat',
        }),
      );
    return Array.from(
      { length: Math.min(count, REPEAT_COUNT_LIMIT) },
      (): FieldRow => ({}),
    );
  };

  /**
   * The columns of the `table` a scoped `$join`, runs table or `polyline` names (its own columns shadow the enclosing
   * rows'). A name that is a column of an enclosing row is read from that row's extra field (innermost first).
   */
  const tableColumnsOf: TableColumns = (field) => {
    const root = fieldRoot(field);
    const owner = [...chain].reverse().find((outer) => outer.columns.has(root));
    const key = owner === undefined ? field : `${owner.scope}:${field}`;
    if (owner === undefined && !(root in extra) && !(root in values)) return undefined;
    const source = owner !== undefined || root in extra ? extra : values;
    return new Set(columnsOf(rowsOf(readPath(source, key))));
  };

  /**
   * The rows of a `table` field (a `repeat` or a runs table) and their columns. The field is a type field or, in
   * a nested `repeat`, the scoped name of a `table` column of an enclosing row (an extra field).
   */
  const tableRows = (
    field: string,
    template: unknown,
  ): { rows: readonly FieldRow[]; columns: Set<string> } => {
    const root = fieldRoot(field);
    const known = root in extra || root in values;
    if (!known) messages.push(templateMessage('engine.fieldMissing', { key: field }));
    // A dotted `field` names a `table` inside an `object` (`filters.chips`), of the type or of an enclosing row.
    const rows = rowsOf(root in extra ? readPath(extra, field) : readPath(values, field));
    // A column that the `template` cites, is not a field of the type and no row carries (a row
    // saved before the column existed) is also a column: it stays empty, instead of becoming
    // "field not provided". A nested `repeat`'s own citations count for this row too.
    const columns = new Set(columnsOf(rows));
    if (rows.length > 0) {
      const cited = new Set([
        ...referencedFields(template),
        ...repeatInnerFields(template),
      ]);
      // A name an enclosing row carries is that row's, not an empty column of this one (innermost first).
      for (const key of cited)
        if (!(key in values) && !chain.some((outer) => outer.columns.has(key)))
          columns.add(key);
    }
    return { rows, columns };
  };

  /** The `repeat`'s rows: the list of a `table` field or, by `count`, one per index. */
  const rowsFor = (
    node: RepeatTemplate,
  ): { rows: readonly FieldRow[]; columns: Set<string> } => {
    if (node.columns !== undefined) return columnRows(node.columns);
    if (node.tags !== undefined) return tagRows(node.tags);
    return node.count !== undefined
      ? { rows: countRows(node), columns: new Set() }
      : tableRows(node.field ?? '', node.template);
  };

  /**
   * The rows of a `repeat` over `tags` (decision 32 of #5100): one per tag of the `tagSet` field, in value order, with
   * its name, color, icon (`""` when it has none) and index. The drawing already left out an id that is not a tag.
   */
  const tagRows = (
    field: string,
  ): { rows: readonly FieldRow[]; columns: Set<string> } => ({
    rows: rowsOf(values[tagsKey(field)]),
    columns: new Set(TAG_PARTS.map((part) => `${TAG_FIELD_PREFIX}${part}`)),
  });

  /**
   * The rows of a `repeat` over `columns` (decision 22 of #5100): one per resolved column of the table, with its name,
   * id, type and index and, inside a row copy of a `repeat` over the same table, the current row's cell as `value`
   * (text for a boolean, `null` where the cell is empty).
   */
  const columnRows = (
    field: string,
  ): { rows: readonly FieldRow[]; columns: Set<string> } => {
    const outer = chain[chain.length - 1];
    const cells = outer?.field === field ? outer : undefined;
    const rows = rowsOf(values[columnsKey(field)]).map((row): FieldRow => {
      const id = row[`${COLUMN_FIELD_PREFIX}id`];
      const cell =
        cells !== undefined && typeof id === 'string'
          ? extra[`${cells.scope}:${id}`]
          : undefined;
      return { ...row, [`${COLUMN_FIELD_PREFIX}value`]: cell ?? null };
    });
    return {
      rows,
      columns: new Set(COLUMN_PARTS.map((part) => `${COLUMN_FIELD_PREFIX}${part}`)),
    };
  };

  /**
   * A runs table item: one scoped copy of its `template` (a run) per row of the field. A `$switch`
   * or `$if` template picks the run of each row, with the row's columns and `$index` in scope; a
   * row that picks none gives no run.
   */
  const expandRunsTable = (
    item: RunsTableTemplate,
    name: string | undefined,
  ): TextRunTemplate[] => {
    const n = counter++;
    const { rows: all, columns } = tableRows(item.field, item.template);
    // The runs are template instances too: they count toward the total cap with the rows (decision 5 of #4134).
    const room = Math.max(0, REPEAT_TOTAL_LIMIT - drawn);
    if (all.length > room) warnTotalLimited(name, 'text');
    const rows = all.slice(0, room);
    drawn += rows.length;
    columns.add(INDEX_FIELD);
    const branching = isBranchingTemplate(item.template);
    // One merged object for the whole item: the scope names are unique per row, so a row's entries
    // are added once and the branch choice never copies the earlier rows' columns again.
    const merged: Record<string, FieldValue> = branching ? { ...values, ...extra } : {};
    return rows.flatMap((row, i): TextRunTemplate[] => {
      const scope = `$r${n}_${i}`;
      for (const name of columns) {
        const key = `${scope}:${name}`;
        extra[key] = name === INDEX_FIELD ? i : (row[name] ?? null);
        merged[key] = extra[key] ?? null;
      }
      // The row's own columns first, then each enclosing row's, innermost to outermost (like `scopedRow`).
      let copy = scoped(item.template, columns, scope, new Set(), tableColumnsOf);
      for (const outer of [...chain].reverse())
        copy = scoped(copy, outer.columns, outer.scope, outer.lines, tableColumnsOf);
      if (!branching) return [copy as TextRunTemplate];
      const run = evaluate<TextRunTemplate | undefined>(
        copy as Expr<TextRunTemplate | undefined>,
        merged,
        undefined,
      );
      return run === undefined ? [] : [run];
    });
  };

  /**
   * A `markdown` item: the runs of its text, read in the scope of the row it sits in (a `repeat`'s
   * columns are already the scoped extra fields). Its style objects are copied into the runs as they
   * are, so an expression in one is evaluated by the engine like in any run.
   */
  const expandMarkdown = (item: MarkdownRunTemplate): TextRunItem[] => {
    const scope = { ...values, ...extra };
    const mention = mentionSource(item.markdown, scope, extra);
    return markdownRuns(
      mention?.text ?? evaluateText(item.markdown, scope, ''),
      item,
      defaultMonoFamily(tokens),
      mention?.faces,
    );
  };

  /** The warnings of the `markup` items, each once per drawing (an unknown tag or format name, the limits). */
  const markupWarned = new Set<string>();
  const warnMarkupOnce = (key: string, message: ModelMessage): void => {
    if (markupWarned.has(key)) return;
    markupWarned.add(key);
    messages.push(message);
  };

  /**
   * A `markup` item: the runs of its text through the format the component carries, read in the scope of the row it
   * sits in. Each tag occurrence is its own attribute scope (`$m<n>_<i>:<attribute>`), copied like a runs-table row's,
   * so a tag's expressions read only its own attributes (one not carried is empty), never the type's fields.
   */
  const expandMarkup = (item: MarkupRunTemplate, nodeName: string): TextRunItem[] => {
    const text = evaluateText(item.markup, { ...values, ...extra }, '');
    if (text === '') return [];
    const format = component.resolvedInlineFormats?.find((f) => f.id === item.format);
    if (format === undefined) {
      warnMarkupOnce(
        `format:${item.format}`,
        templateMessage('engine.inlineFormatUnknown', { id: item.format }),
      );
      return [{ text }];
    }
    const n = counter++;
    let occurrence = 0;
    const result = markupRuns(text, format, (parts, attributes): TagParts => {
      const scope = `$m${n}_${occurrence++}`;
      const columns = referencedFields(parts);
      for (const name of columns)
        extra[`${scope}:${name}`] = attributes[name.toLowerCase()] ?? null;
      return scoped(parts, columns, scope, new Set()) as TagParts;
    });
    for (const name of result.unknownTags)
      warnMarkupOnce(`tag:${name}`, templateMessage('engine.inlineTagUnknown', { name }));
    if (result.limited)
      warnMarkupOnce(
        'limited',
        templateMessage('engine.markupLimited', {
          pieces: MARKUP_PIECE_LIMIT,
          depth: MARKUP_OPEN_TAG_LIMIT,
          name: nodeName,
        }),
      );
    return result.runs;
  };

  const expandRuns = (node: TemplateNode): TemplateNode => {
    if (node.type !== 'text' || !(node.runs ?? []).some(isExpandedRunsItem)) return node;
    const runs = (node.runs ?? []).flatMap(
      (item: TextRunItem): readonly TextRunItem[] => {
        if (isMarkdownItem(item)) return expandMarkdown(item);
        if (isMarkupItem(item)) return expandMarkup(item, node.name ?? 'text');
        return isRunsTable(item) ? expandRunsTable(item, node.name) : [item];
      },
    );
    return { ...node, runs };
  };

  /** The warning of the total cap, once: it names the first `repeat` that was cut. */
  const warnTotalLimited = (name: string | undefined, kind: string): void => {
    if (totalWarned) return;
    totalWarned = true;
    messages.push(
      templateMessage('engine.repeatTotalLimited', {
        limit: REPEAT_TOTAL_LIMIT,
        name: name ?? kind,
      }),
    );
  };

  /** A row's `template` in its scope: the row's own columns first, then each enclosing row's, innermost to outermost. */
  const scopedRow = (template: unknown, own: RowScope): TemplateNode => {
    let copy = scoped(template, own.columns, own.scope, own.lines, tableColumnsOf);
    for (const outer of [...chain].reverse())
      copy = scoped(copy, outer.columns, outer.scope, outer.lines, tableColumnsOf);
    return copy as TemplateNode;
  };

  /**
   * `range: "shared"` (decision 8 of #4134): each bound a shared polyline of the rows does not declare becomes the
   * minimum or maximum of that polyline's valid points over every row of this `repeat`, written as a literal into each
   * row's copy. A polyline sits at the same place in every row, so its path groups its points.
   */
  const shareRanges = (
    rows: readonly FrameTemplate[],
    template: TemplateNode,
  ): FrameTemplate[] => {
    if (!hasSharedLine(template)) return [...rows];
    const lists = new Map<string, (PolylinePoint | undefined)[][]>();
    const scope = { ...values, ...extra };
    for (const row of rows)
      mapSharedLines(row, '', (line, path) => {
        const points = polylinePointsOf(line, scope);
        lists.set(path, [...(lists.get(path) ?? []), points]);
        return line;
      });
    if (lists.size === 0) return [...rows];
    const ranges = new Map([...lists].map(([path, list]) => [path, dataRangeOf(list)]));
    return rows.map(
      (row) =>
        mapSharedLines(row, '', (line, path) =>
          withSharedBounds(line, ranges.get(path)),
        ) as FrameTemplate,
    );
  };

  /** A `repeat` row's `template` in its scope, with the running `$sum`s over the `repeat`'s table bound to the row. */
  const rowCopy = (node: RepeatTemplate, own: RowScope): TemplateNode => {
    const copy = scopedRow(node.template, own);
    if (node.field === undefined) return copy;
    return bindRunningSums(
      copy,
      node.field,
      `${own.scope}:${INDEX_FIELD}`,
    ) as TemplateNode;
  };

  const expandRepeat = (node: RepeatTemplate): FrameTemplate => {
    const n = counter++;
    const { rows, columns } = rowsFor(node);
    columns.add(INDEX_FIELD);
    const lines = linesNames(node.template);
    const kind = layoutKind(node);
    const children: FrameTemplate[] = [];
    for (const [i, row] of rows.entries()) {
      if (drawn >= REPEAT_TOTAL_LIMIT) {
        warnTotalLimited(node.name, 'repeat');
        break;
      }
      drawn += 1;
      const own = rowScopeOf(node, `$r${n}_${i}`, columns, lines);
      for (const name of columns)
        extra[`${own.scope}:${name}`] = name === INDEX_FIELD ? i : (row[name] ?? null);
      const copy = rowCopy(node, own);
      // A nested `repeat` in the copy expands with this row on the chain: its rows come from this row's columns.
      chain.push(own);
      const expanded = expand(copy) as FrameTemplate;
      chain.pop();
      children.push({
        ...expanded,
        ...rowSize(expanded, kind, node.distribute === 'fill'),
      });
    }
    return {
      type: 'frame',
      name: node.name ?? 'repeat',
      ...inheritedKeys(node),
      ...wrapperSize(node, kind),
      layout: node.layout ?? {
        type: node.direction ?? 'column',
        gap: node.gap ?? 0,
        ...wrapKeys(node),
      },
      children: shareRanges(children, node.template),
    };
  };

  function expand(node: TemplateNode): TemplateNode {
    if (node.type === 'repeat') return expandRepeat(node);
    if (node.type === 'text') return expandRuns(node);
    if (node.type !== 'frame' || node.children === undefined) return node;
    return { ...node, children: node.children.map(expand) };
  }

  const template = expand(component.template) as FrameTemplate;
  return {
    component: { ...component, template },
    values: { ...values, ...extra },
    warnings: textsOf(messages),
    messages,
  };
}

/**
 * Component engine (Library stage): evaluation of the template expressions against the values of the
 * annotation's fields (`componentFormat.ts`). Pure functions, no DOM.
 */
import {
  literalOfKind,
  type NamedPositionKind,
  type NamedTokenLookup,
  type TokenSelection,
} from './tokens';
import type {
  BoolExpr,
  Condition,
  Expr,
  FieldObject,
  FieldRow,
  FieldValue,
  FieldValues,
} from './componentFormat';
import { isRowsNode, isRunsKey, rowScopeKeys } from './componentFormat';
import { isLiveLink } from './nodeAction';
import { textUnits } from './textUnits';
import { inkOn } from '../inkOn';

/** Numeric operations (format 4): the key and the arity (list of `min` or more, or fixed). */
export const NUMERIC_OPS: Readonly<
  Record<string, { readonly min: number; readonly max: number | null }>
> = {
  $add: { min: 2, max: null },
  $mul: { min: 2, max: null },
  $min: { min: 2, max: null },
  $max: { min: 2, max: null },
  $sub: { min: 2, max: 2 },
  $div: { min: 2, max: 2 },
  $mod: { min: 2, max: 2 },
  $clamp: { min: 3, max: 3 },
  $round: { min: 1, max: 1 },
  $floor: { min: 1, max: 1 },
  $ceil: { min: 1, max: 1 },
  $abs: { min: 1, max: 1 },
  $sin: { min: 1, max: 1 },
  $cos: { min: 1, max: 1 },
  $ln: { min: 1, max: 1 },
  $log: { min: 2, max: 2 },
};
/** The key is a numeric operation (only its own: `constructor` and the like do not count). */
export function isNumericOp(key: string): boolean {
  return Object.hasOwn(NUMERIC_OPS, key);
}
/** The text operations (format 4, TX1 of #3288): `$length` gives a number, the other five give text. */
export const TEXT_OPS = [
  '$length',
  '$charAt',
  '$slice',
  '$upper',
  '$lower',
  '$trim',
] as const;
/** The key is a text operation (`$length`, `$charAt`…). */
export function isTextOp(key: string): boolean {
  return (TEXT_OPS as readonly string[]).includes(key);
}
/** The text conditions (format 4, RN2 of #4150): `$startsWith` and `$valueKind`. */
export const TEXT_CONDITION_OPS = ['$startsWith', '$valueKind'] as const;
/** The kinds `$valueKind` tells apart (decision 10 of #4150). */
export const VALUE_KINDS = [
  'quoted',
  'number',
  'boolean',
  'variable',
  'text',
  'link',
] as const;
/** Numeric comparisons: `[a, b]`. */
export const COMPARISON_OPS = ['$gt', '$gte', '$lt', '$lte'] as const;

const FALSY_TEXT = new Set(['', 'não', 'nao', 'false', '0', 'off', 'no']);

/** An `object` field's value: a plain object (not a list, not `null`). */
function isObjectValue(value: unknown): value is FieldObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Empty: `null`, `undefined`, text with only spaces, a table with no rows, or an object whose inner values are all empty. */
export function isEmpty(value: FieldValue): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (isObjectValue(value)) return Object.values(value).every(isEmpty);
  return value === null || value === undefined || String(value).trim() === '';
}

/** "True" for boolean fields stored as enum (`sim`/`não`) or text. */
export function truthy(value: FieldValue): boolean {
  if (isEmpty(value)) return false;
  if (Array.isArray(value) || isObjectValue(value)) return true;
  if (typeof value === 'number') return value !== 0;
  return !FALSY_TEXT.has(String(value).trim().toLowerCase());
}

/** The number of an evaluated operand, or none: empty, non-numeric text (a comma does not count) and non-finite. */
export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const n = Number(value.trim());
  return Number.isFinite(n) ? n : undefined;
}

/** Rounds off the floating-point noise of trigonometry (`cos(90°)` is 0, not 6e-17). */
function snap(n: number): number {
  return Math.round(n * 1e12) / 1e12 + 0;
}

const RAD = Math.PI / 180;

/** The values field where the engine delivers the instance's size (`$size`). */
export function sizeKey(axis: 'width' | 'height'): string {
  return `$size:${axis}`;
}

/** The values field where the engine delivers the number of measured lines of the text node `name` (`$lines`). */
export function linesKey(name: string): string {
  return `$lines:${name}`;
}

const LINES_SCOPE = /^\$r\d+_\d+:/;

/** The name of the text node of a `$lines` key (without the row scope of a `repeat`, `$r0_1:`). */
export function linesNodeName(key: string): string {
  return key.replace(LINES_SCOPE, '');
}

/** The names that the `$lines` expressions of the tree cite (at any depth). */
export function linesCitations(tree: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(tree)) {
    for (const item of tree) linesCitations(item, out);
    return out;
  }
  if (typeof tree !== 'object' || tree === null) return out;
  for (const [key, value] of Object.entries(tree)) {
    if (key === '$lines' && typeof value === 'string') out.add(value);
    else linesCitations(value, out);
  }
  return out;
}

/** The values field where the drawing delivers the placeholder of the field `key` (`$placeholder`; the editor canvas only). */
export function placeholderKey(key: string): string {
  return `$placeholder:${key}`;
}

/** Values offered by the ancestors' slots (inherited color, v4), by name, already resolved. */
export type ProvidedValues = Readonly<Record<string, string | number>>;

/** The values field where the engine delivers the inherited value `name` (`$provided`). */
export function providedKey(name: string): string {
  return `$provided:${name}`;
}

/** The field name of a `repeat` row's index (`{ "$field": "$index" }`). */
export const INDEX_FIELD = '$index';

/** The row field that holds a section row's title (`{ "$section": true }`); a data row does not carry it. */
export const SECTION_FIELD = '$section';

/** The row fields a `repeat` over `columns` delivers: `$column_name`, `$column_id`, `$column_type`, `$column_index`, `$column_value`. */
export const COLUMN_FIELD_PREFIX = '$column_';

/** What `{ "$column": … }` reads of a column in a `repeat` over `columns`. */
export const COLUMN_PARTS = ['name', 'id', 'type', 'index', 'value'] as const;

/** The row fields a `repeat` over `tags` delivers: `$tag_name`, `$tag_color`, `$tag_icon`, `$tag_index`. */
export const TAG_FIELD_PREFIX = '$tag_';

/** What `{ "$tag": … }` reads of a tag in a `repeat` over `tags`. */
export const TAG_PARTS = ['name', 'color', 'icon', 'index'] as const;

/** The values key where the drawing delivers the tags of the `tagSet` field `field` (`$tags:<field>`: one row per known tag, in value order). */
export const TAGS_KEY_PREFIX = '$tags:';
export function tagsKey(field: string): string {
  return `${TAGS_KEY_PREFIX}${field}`;
}

/** The values key where the drawing delivers the resolved columns of the table `field` (`$columns:<field>`: one row per column). */
export const COLUMNS_KEY_PREFIX = '$columns:';
export function columnsKey(field: string): string {
  return `${COLUMNS_KEY_PREFIX}${field}`;
}

/**
 * `{ "$column": "name" }`, `{ "$tag": "name" }` and `{ "$section": true }` read a row field of the `repeat` they sit in: the same as
 * `{ "$field": "$column_name" }` and `{ "$field": "$section" }`, which is the form the engine scopes per row. Returns
 * the same object when nothing in it is one of the three.
 */
export function desugarRowPseudo<T>(value: T): T {
  if (Array.isArray(value)) return desugarList(value) as T;
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  const field = pseudoField(record);
  return (field === undefined ? desugarEntries(record) : { $field: field }) as T;
}

/** The row field `{ "$column": … }` or `{ "$section": true }` stands for; `undefined` for any other object. */
function pseudoField(record: Record<string, unknown>): string | undefined {
  const keys = Object.keys(record);
  if (keys.length !== 1) return undefined;
  if (keys[0] === '$column' && typeof record.$column === 'string')
    return `${COLUMN_FIELD_PREFIX}${record.$column}`;
  if (keys[0] === '$tag' && typeof record.$tag === 'string')
    return `${TAG_FIELD_PREFIX}${record.$tag}`;
  return keys[0] === '$section' && record.$section === true ? SECTION_FIELD : undefined;
}

function desugarList(list: readonly unknown[]): readonly unknown[] {
  const next = list.map((item) => desugarRowPseudo(item));
  return next.some((item, i) => item !== list[i]) ? next : list;
}

function desugarEntries(record: Record<string, unknown>): Record<string, unknown> {
  const entries = Object.entries(record).map(([key, item]) => [
    key,
    desugarRowPseudo(item),
  ]);
  return entries.some(([, item], i) => item !== Object.values(record)[i])
    ? Object.fromEntries(entries)
    : record;
}

/** The values field where the engine delivers the instance's direction (`{ "$direction": … }` outside a node). */
export const DIRECTION_FIELD = '$direction';

/** The prefix of the anchor pseudo-fields (`$anchor.side`, `$anchor.x`…; v4). */
export const ANCHOR_PREFIX = '$anchor.';

/** The anchor pseudo-fields that the engine delivers (the rest of `$anchor.*` does not exist). */
export const ANCHOR_FIELDS = [
  '$anchor.side',
  '$anchor.x',
  '$anchor.y',
  '$anchor.width',
  '$anchor.height',
] as const;

/** Is the name that of an anchor pseudo-field (valid or not: the prefix is enough)? */
export function isAnchorFieldName(name: string): boolean {
  return name.startsWith(ANCHOR_PREFIX);
}

/** The prefix of the container pseudo-fields (`$container.width`, `$container.window`…; v4, stage #1901). */
export const CONTAINER_PREFIX = '$container.';

/** The container's size in units, the two pseudo-fields that exist whatever the specializations declare. */
export const CONTAINER_SIZE_FIELDS = ['$container.width', '$container.height'] as const;

/** Is the name that of a container pseudo-field (valid or not: the prefix is enough)? */
export function isContainerFieldName(name: string): boolean {
  return name.startsWith(CONTAINER_PREFIX);
}

/**
 * Can the name be a container pseudo-field: `$container.width`, `$container.height` or `$container.<set>` with a
 * set id (`[a-z0-9-]+`)? Which sets exist is for the library validator (the specialization declares them).
 */
export function isContainerFieldShape(name: string): boolean {
  return /^[a-z0-9-]+$/.test(name.slice(CONTAINER_PREFIX.length));
}

/** The prefix of the style pseudo-fields (`$style.name`; v4, stage #4147). */
export const STYLE_PREFIX = '$style.';

/** The one style pseudo-field: the name of the annotation's style (empty without one). */
export const STYLE_NAME_FIELD = '$style.name';

/** Is the name that of a style pseudo-field (valid or not: the prefix is enough)? */
export function isStyleFieldName(name: string): boolean {
  return name.startsWith(STYLE_PREFIX);
}

/** The prefix of the sibling pseudo-fields (`$sibling.index`, `$sibling.last`…; v5, stage #5491). */
export const SIBLING_PREFIX = '$sibling.';

/** The sibling pseudo-fields the engine delivers (the rest of `$sibling.*` does not exist). */
export const SIBLING_FIELDS = [
  '$sibling.index',
  '$sibling.count',
  '$sibling.first',
  '$sibling.last',
] as const;

/** Is the name that of a sibling pseudo-field (valid or not: the prefix is enough)? */
export function isSiblingFieldName(name: string): boolean {
  return name.startsWith(SIBLING_PREFIX);
}

/** The prefix of the slot pseudo-fields (`$slot.<name>`, what the nearest ancestor marking's slot offers; v6, stage #5493). */
export const SLOT_PREFIX = '$slot.';

/** Is the name that of a slot pseudo-field (valid or not: the prefix is enough)? */
export function isSlotFieldName(name: string): boolean {
  return name.startsWith(SLOT_PREFIX);
}

/** Can the name be a slot pseudo-field: `$slot.` and then a `provide` name (letters, digits, `_` and `-`)? */
export function isSlotFieldShape(name: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(name.slice(SLOT_PREFIX.length));
}

/** The reserved key under which the engine delivers what an ancestor's slot offers by `name`. */
export function slotKey(name: string): string {
  return `${SLOT_PREFIX}${name}`;
}

export const AUTHOR_PREFIX = '$author.';
export const EDITOR_PREFIX = '$editor.';

/** The six names the engine delivers (`photo` is not one: the chip draws the face). */
export const AUTHORSHIP_FIELDS: readonly string[] = [
  '$author.name',
  '$author.mention',
  '$author.date',
  '$editor.name',
  '$editor.mention',
  '$editor.date',
];

/** Is the name in the `$author.*` or `$editor.*` family (valid or not: the prefix is enough)? */
export function isAuthorshipFieldName(name: string): boolean {
  return name.startsWith(AUTHOR_PREFIX) || name.startsWith(EDITOR_PREFIX);
}

const RESERVED_PREFIXES: readonly string[] = [
  COLUMN_FIELD_PREFIX,
  COLUMNS_KEY_PREFIX,
  TAG_FIELD_PREFIX,
  TAGS_KEY_PREFIX,
];
const RESERVED_NAME_TESTS: readonly ((name: string) => boolean)[] = [
  isAnchorFieldName,
  isContainerFieldName,
  isStyleFieldName,
  isSiblingFieldName,
  isSlotFieldName,
  isAuthorshipFieldName,
];

/** A name that is not a type field: the `repeat` index or a pseudo-field the engine delivers (`$anchor.*`, `$container.*`, `$style.name`, `$sibling.*`, `$slot.*`, `$author.*`, `$editor.*`). */
export function isReservedFieldName(name: string): boolean {
  return (
    name === INDEX_FIELD ||
    name === SECTION_FIELD ||
    RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
    RESERVED_NAME_TESTS.some((test) => test(name))
  );
}

/** The field a (possibly dotted) name starts at: `variant.label` → `variant`; a name with no dot is itself. */
export function fieldRoot(name: string): string {
  const dot = name.indexOf('.');
  return dot < 0 ? name : name.slice(0, dot);
}

/** The key's own value: an inherited member (`constructor`, `toString`, `__proto__`) reads as absent. */
function ownValue(holder: Readonly<Record<string, FieldValue>>, key: string): FieldValue {
  return Object.hasOwn(holder, key) ? holder[key] : undefined;
}

/**
 * The value a field name reads (decision 23 of #4557): a key of `values` as today (the reserved pseudo-fields
 * `$anchor.width` and the like are keys with a dot), else a dotted path: the first part resolves as the key (inside a
 * `repeat`, the row's column shadows the type's field) and the rest walks the `object` value. A part that is absent,
 * or that sits on something that is not an object, reads as absent.
 */
export function readPath(values: FieldValues, name: string): FieldValue {
  const direct = ownValue(values, name);
  if (direct !== undefined || !name.includes('.')) return direct;
  const [first, ...rest] = name.split('.');
  let current: FieldValue = ownValue(values, first as string);
  for (const part of rest) {
    if (!isObjectValue(current)) return undefined;
    current = ownValue(current, part);
  }
  return current;
}

/** The rows of the `table` field as the engine receives them (non-object items are left out). */
export function rowsOf(value: FieldValue): readonly FieldRow[] {
  if (!Array.isArray(value)) return [];
  return (value as readonly unknown[]).filter(
    (row): row is FieldRow =>
      typeof row === 'object' && row !== null && !Array.isArray(row),
  );
}

/** Columns seen in the rows (the union of the keys, without `_id`), in the order they appear. */
export function columnsOf(rows: readonly FieldRow[]): string[] {
  const columns = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) if (key !== '_id') columns.add(key);
  }
  return [...columns];
}

/**
 * Fills `scope` (a copy of the instance's values, made once per table) with what one row reads (decision 8 of #3436):
 * the row's columns (which shadow a type field of the same name; a column the row lacks is empty) and `$index`, the
 * row's position from 0. Every row sets every column, so the same object serves all rows; nothing keeps it after the
 * evaluation.
 */
export function fillRowScope(
  scope: Record<string, FieldValue>,
  row: FieldRow,
  index: number,
  columns: readonly string[],
): FieldValues {
  for (const column of columns) scope[column] = row[column] ?? null;
  scope[INDEX_FIELD] = index;
  return scope;
}

/** The rows of a `table` field (a value that is not a list counts 0). */
function rowCount(value: FieldValue): number {
  return Array.isArray(value) ? value.length : 0;
}

/** `$rows`, `$columns`, `$sections`, `$tags`, `$lines` and `$size`: the number the expression produces, or none. */
function evaluateCount(
  expr: Record<string, unknown>,
  values: FieldValues,
): number | undefined {
  if ('$rows' in expr) return rowCount(readPath(values, expr.$rows as string));
  if ('$columns' in expr) return rowCount(values[columnsKey(expr.$columns as string)]);
  if ('$sections' in expr) {
    const rows = readPath(values, expr.$sections as string);
    return Array.isArray(rows)
      ? rows.filter((row) => SECTION_FIELD in (row as object)).length
      : 0;
  }
  if ('$tags' in expr) return rowCount(values[tagsKey(expr.$tags as string)]);
  if ('$lines' in expr) return toNumber(values[linesKey(expr.$lines as string)]);
  return toNumber(values[sizeKey(expr.$size === 'height' ? 'height' : 'width')]);
}

type NumericFn = (n: readonly number[]) => number | undefined;

export const NUMERIC_FNS: Readonly<Record<string, NumericFn>> = {
  $add: (n) => n.reduce((x, y) => x + y, 0),
  $mul: (n) => n.reduce((x, y) => x * y, 1),
  $min: (n) => Math.min(...n),
  $max: (n) => Math.max(...n),
  $sub: ([a, b]) => (a as number) - (b as number),
  $div: ([a, b]) => (b === 0 ? undefined : (a as number) / (b as number)),
  $mod: ([a, b]) =>
    b === 0
      ? undefined
      : (((a as number) % (b as number)) + (b as number)) % (b as number),
  $clamp: ([a, b, c]) => Math.min(Math.max(a as number, b as number), c as number),
  $round: ([a]) => Math.round(a as number),
  $floor: ([a]) => Math.floor(a as number),
  $ceil: ([a]) => Math.ceil(a as number),
  $abs: ([a]) => Math.abs(a as number),
  $sin: ([a]) => snap(Math.sin((a as number) * RAD)),
  $cos: ([a]) => snap(Math.cos((a as number) * RAD)),
  // Natural logarithm (Kotlin's `ln`): no value for `a ≤ 0`.
  $ln: ([a]) => ((a as number) > 0 ? snap(Math.log(a as number)) : undefined),
  // Logarithm in a base (Kotlin's `log(x, base)`): no value for `a ≤ 0`, `base ≤ 0` or `base = 1`.
  $log: ([a, base]) =>
    (a as number) > 0 && (base as number) > 0 && base !== 1
      ? snap(Math.log(a as number) / Math.log(base as number))
      : undefined,
};

function applyNumeric(op: string, n: readonly number[]): number | undefined {
  return NUMERIC_FNS[op]?.(n);
}

/** Evaluates a numeric operation (`$add`…): the number, or none if some operand has no value. */
function evaluateNumeric(
  op: string,
  operand: unknown,
  values: FieldValues,
): number | undefined {
  const list = Array.isArray(operand) ? (operand as unknown[]) : [operand];
  const numbers: number[] = [];
  for (const item of list) {
    const n = toNumber(evaluate<unknown>(item as Expr<unknown>, values, undefined));
    if (n === undefined) return undefined;
    numbers.push(n);
  }
  const result = applyNumeric(op, numbers);
  return result !== undefined && Number.isFinite(result) ? result : undefined;
}

function compare(op: string, operand: unknown, values: FieldValues): boolean {
  if (!Array.isArray(operand)) return false;
  const [a, b] = operand.map((item) =>
    toNumber(evaluate<unknown>(item as Expr<unknown>, values, undefined)),
  );
  if (a === undefined || b === undefined) return false;
  if (op === '$gt') return a > b;
  if (op === '$gte') return a >= b;
  return op === '$lt' ? a < b : a <= b;
}

/** Text of a number: an integer as is; a non-integer with up to 6 decimals, no trailing zeros. */
export function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}

function partText(value: unknown): string {
  if (isObjectValue(value)) return ''; // an object has no text (never "[object Object]")
  return typeof value === 'number' ? formatNumber(value) : String(value);
}

/**
 * The leaf conditions, in the order in which `evaluateCondition` consults them: comparison, `$field`,
 * `$eq` and `$has`. `undefined` when the condition is none of them (the combining ones and `$direction`
 * stay in `evaluateCondition`, which keeps the previous order).
 */
function evaluateLeaf(condition: Condition, values: FieldValues): boolean | undefined {
  for (const op of COMPARISON_OPS)
    if (op in condition)
      return compare(op, (condition as Record<string, unknown>)[op], values);
  if ('$field' in condition) return truthy(readPath(values, condition.$field));
  if ('$eq' in condition) {
    const [field, expected] = condition.$eq;
    const actual = readPath(values, field);
    return isEmpty(actual) ? false : String(actual) === String(expected);
  }
  if ('$has' in condition) return !isEmpty(readPath(values, condition.$has));
  return undefined;
}

const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const VARIABLE_TEXT = /^(\{\{[^{}]*\}\}|\{[\w.$-]+\})$/;

/** The kind of a text, trimmed first; an empty text has none. */
function valueKindOf(text: string): (typeof VALUE_KINDS)[number] | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"'))
    return 'quoted';
  if (NUMBER_TEXT.test(trimmed)) return 'number';
  if (trimmed === 'true' || trimmed === 'false') return 'boolean';
  if (VARIABLE_TEXT.test(trimmed)) return 'variable';
  return 'text';
}

/** `$startsWith` and `$valueKind`: `undefined` when the condition is neither. */
function evaluateTextCondition(
  condition: Condition,
  values: FieldValues,
): boolean | undefined {
  if ('$startsWith' in condition) {
    const text = textOperand(condition.$startsWith[0], values);
    const prefix = textOperand(condition.$startsWith[1], values);
    return text !== '' && prefix !== '' && text.startsWith(prefix);
  }
  if ('$valueKind' in condition) {
    const [operand, kind] = condition.$valueKind;
    const text = textOperand(operand, values);
    // `link` is not exclusive (a link is still `text`): it is tested on its own (decision 10 of #4134).
    return kind === 'link' ? isLiveLink(text.trim()) : valueKindOf(text) === kind;
  }
  return undefined;
}

export function evaluateCondition(condition: Condition, values: FieldValues): boolean {
  const leaf =
    evaluateLeaf(condition, values) ?? evaluateTextCondition(condition, values);
  if (leaf !== undefined) return leaf;
  if ('$not' in condition) return !evaluateCondition(condition.$not, values);
  if ('$direction' in condition)
    return (values[DIRECTION_FIELD] ?? 'ltr') === condition.$direction;
  if ('$and' in condition)
    return condition.$and.every((c) => evaluateCondition(c, values));
  if ('$or' in condition) return condition.$or.some((c) => evaluateCondition(c, values));
  return false;
}

/** Keys that mark an object as an expression (the numeric operations apart, in `NUMERIC_OPS`). */
const EXPR_KEYS = [
  '$field',
  '$if',
  '$switch',
  '$concat',
  '$join',
  '$sum',
  '$rows',
  '$columns',
  '$sections',
  '$tags',
  '$size',
  '$lines',
  '$provided',
  '$tokenNamed',
  '$placeholder',
  '$inkOn',
  ...TEXT_OPS,
];

function isExprObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return EXPR_KEYS.some((key) => key in value) || Object.keys(value).some(isNumericOp);
}

/**
 * Evaluates an expression. `fallback` is used when the expression produces no value (empty field
 * without `default`, `$if` without `else`, `$switch` with no case and no `default`). The result type is not
 * checked here: the literals come from the file validated by `parseComponent`.
 */
export function evaluate<T>(
  expr: Expr<T>,
  values: FieldValues,
  fallback: T,
  ctx?: EvalContext,
): T {
  if (!isExprObject(expr)) return expr as T;
  if ('$field' in expr) {
    const value = readPath(values, expr.$field as string);
    if (isEmpty(value)) {
      const fallbackExpr = 'default' in expr ? (expr.default as Expr<T>) : undefined;
      // The default is an expression too: a `$tokenNamed` in it needs the context (`$token` was applied before).
      return fallbackExpr === undefined
        ? fallback
        : (evaluate(fallbackExpr, values, fallback, ctx) ?? fallback);
    }
    return value as unknown as T;
  }
  if ('$if' in expr) {
    const e = expr as { $if: Condition; then: Expr<T>; else?: Expr<T> };
    if (evaluateCondition(e.$if, values)) return evaluate(e.then, values, fallback, ctx);
    return e.else === undefined ? fallback : evaluate(e.else, values, fallback, ctx);
  }
  if ('$switch' in expr) {
    const e = expr as {
      $switch: string;
      cases: Record<string, Expr<T>>;
      default?: Expr<T>;
    };
    const key = readPath(values, e.$switch);
    const name = String(key);
    const chosen =
      !isEmpty(key) && Object.hasOwn(e.cases, name) ? e.cases[name] : undefined;
    if (chosen !== undefined) return evaluate(chosen, values, fallback, ctx);
    return e.default === undefined
      ? fallback
      : evaluate(e.default, values, fallback, ctx);
  }
  if ('$provided' in expr) {
    const e = expr as { $provided: string; default?: Expr<T> };
    const value = values[providedKey(e.$provided)];
    if (!isEmpty(value)) return value as unknown as T;
    return e.default === undefined
      ? fallback
      : evaluate(e.default, values, fallback, ctx);
  }
  if ('$tokenNamed' in expr) return evaluateTokenNamed<T>(expr, values, fallback, ctx);
  // `$placeholder`: the field's placeholder where the drawing carries it (the editor canvas), else "" (no size reads it).
  if ('$placeholder' in expr) {
    const text = values[placeholderKey(expr.$placeholder as string)];
    return (typeof text === 'string' ? text : '') as T;
  }
  // `$inkOn`: the readable text color over the color the inner expression gives (`$token` was applied before).
  if ('$inkOn' in expr) {
    return inkOn(evaluate<unknown>(expr.$inkOn as Expr<unknown>, values, '', ctx)) as T;
  }
  return evaluateComputed(expr, values, fallback);
}

/** What `evaluate` needs beyond the field values: the position's kind and where a named token is looked up. */
export interface EvalContext {
  /** The kind of the position being evaluated (a color by default). */
  readonly kind?: NamedPositionKind;
  /** The tokens `$tokenNamed` reads; without it only a literal of the kind or the `default` applies. */
  readonly tokenNamed?: NamedTokenLookup;
  /**
   * The drawing mode a frame pins around a `$tokenNamed` expression (stage #3438), by the expression itself:
   * it goes on top of the selection each library is read in. Absent = nothing pinned there.
   */
  readonly pinOf?: (expr: object) => TokenSelection | undefined;
}

/**
 * `{ "$tokenNamed": <name>, "default": … }`: the token the name points to, else the name itself when it is a
 * literal of the position's kind, else the `default` (an expression), else the place's `fallback`.
 */
function evaluateTokenNamed<T>(
  expr: object,
  values: FieldValues,
  fallback: T,
  ctx: EvalContext | undefined,
): T {
  const e = expr as { $tokenNamed: Expr<string>; default?: Expr<T> };
  const found = namedTokenValue(
    evaluate<unknown>(e.$tokenNamed as Expr<unknown>, values, ''),
    ctx,
    ctx?.pinOf?.(expr),
  );
  if (found !== undefined) return found as unknown as T;
  return e.default === undefined ? fallback : evaluate(e.default, values, fallback, ctx);
}

/** The token a name points to, else the name itself when it is a literal of the position's kind; none otherwise. */
function namedTokenValue(
  raw: unknown,
  ctx: EvalContext | undefined,
  pin: TokenSelection | undefined,
): string | undefined {
  const name = raw === null || raw === undefined ? '' : String(raw).trim();
  if (name === '') return undefined;
  const kind = ctx?.kind ?? 'color';
  return ctx?.tokenNamed?.(name, kind, pin) ?? literalOfKind(name, kind);
}

const COUNT_KEYS = ['$rows', '$columns', '$sections', '$tags', '$size', '$lines'];

/** `$rows`, `$size`, `$lines`, the numeric and text operations and `$concat`: what needs no context. */
function evaluateComputed<T>(expr: object, values: FieldValues, fallback: T): T {
  if (COUNT_KEYS.some((key) => key in expr)) {
    const n = evaluateCount(expr as Record<string, unknown>, values);
    return (n === undefined ? fallback : n) as T;
  }
  const textOp = TEXT_OPS.find((op) => op in expr);
  if (textOp !== undefined)
    return evaluateTextOp(
      textOp,
      (expr as Record<string, unknown>)[textOp],
      values,
      fallback,
    );
  const numericOp = Object.keys(expr).find(isNumericOp);
  if (numericOp !== undefined) {
    const n = evaluateNumeric(
      numericOp,
      (expr as Record<string, unknown>)[numericOp],
      values,
    );
    return (n === undefined ? fallback : n) as T;
  }
  if ('$join' in expr) {
    const joined = evaluateJoin((expr as { $join: JoinSpec }).$join, values);
    return (joined === undefined ? fallback : joined) as T;
  }
  if ('$sum' in expr) return evaluateSum((expr as { $sum: SumSpec }).$sum, values) as T;
  const parts = (expr as { $concat: Expr<string | number>[] }).$concat;
  return parts
    .map((part) => partText(evaluate<string | number>(part, values, '')))
    .join('') as T;
}

/** The body of a `$join` (`componentFormat.ts`). */
type JoinSpec = Extract<Expr<string>, { $join: unknown }>['$join'];

/**
 * `$join` (v4): the `template` of each row of the `table` field, read as a `$concat` part with the row scope
 * (`fillRowScope`), joined by `separator` in the table's order. An empty table or an empty result is no value.
 */
function evaluateJoin(spec: JoinSpec, values: FieldValues): string | undefined {
  const rows = rowsOf(readPath(values, spec.field));
  if (rows.length === 0) return undefined;
  const columns = new Set(columnsOf(rows));
  for (const key of referencedFields(spec.template))
    if (!(key in values)) columns.add(key);
  const scope: Record<string, FieldValue> = { ...values };
  const names = [...columns];
  const joined = rows
    .map((row, i) => textOperand(spec.template, fillRowScope(scope, row, i, names)))
    .join(spec.separator ?? '');
  return joined === '' ? undefined : joined;
}

/** The body of a `$sum` (`componentFormat.ts`). */
type SumSpec = Extract<Expr<number>, { $sum: unknown }>['$sum'];

/**
 * `$sum` (v4, decision 25 of #5128): the `template` of each row of the `table` field, read as a number with the row
 * scope (`fillRowScope`), added up. A value that is not a finite number adds 0 and an empty table gives 0. `range`
 * `before` and `through` read the rows below or up to the row `at` points to (the enclosing `repeat`'s `$index`).
 */
function evaluateSum(spec: SumSpec, values: FieldValues): number {
  const rows = rowsOf(readPath(values, spec.field));
  const used = sumRows(rows, spec, values);
  if (used.length === 0) return 0;
  const columns = new Set(columnsOf(rows));
  for (const key of referencedFields(spec.template))
    if (!(key in values)) columns.add(key);
  const scope: Record<string, FieldValue> = { ...values };
  const names = [...columns];
  let total = 0;
  for (const [i, row] of used) {
    const n = toNumber(
      evaluate<unknown>(
        spec.template as Expr<unknown>,
        fillRowScope(scope, row, i, names),
        undefined,
      ),
    );
    if (n !== undefined) total += n;
  }
  return total;
}

/** The rows a `$sum` adds, with their indexes: all, or those below (`before`) or up to (`through`) the row `at` names. */
function sumRows(
  rows: readonly FieldRow[],
  spec: SumSpec,
  values: FieldValues,
): [number, FieldRow][] {
  const all = rows.map((row, i): [number, FieldRow] => [i, row]);
  if (spec.range !== 'before' && spec.range !== 'through') return all;
  const at = toNumber(spec.at === undefined ? undefined : values[spec.at]);
  if (at === undefined) return [];
  return all.slice(0, Math.max(0, Math.trunc(at) + (spec.range === 'through' ? 1 : 0)));
}

/**
 * The text of an operand, read as a `$concat` part: a number becomes its text; an empty field (and a table value)
 * is empty text.
 */
function textOperand(expr: unknown, values: FieldValues): string {
  const value = evaluate<unknown>(expr as Expr<unknown>, values, undefined);
  if (value === undefined || value === null || Array.isArray(value)) return '';
  return partText(value);
}

/** An index operand: its integer part, or none (empty, non-numeric text, an operation with no value). */
function indexOperand(expr: unknown, values: FieldValues): number | undefined {
  const n = toNumber(evaluate<unknown>(expr as Expr<unknown>, values, undefined));
  return n === undefined ? undefined : Math.trunc(n);
}

/** `$charAt`: the unit at the index (negative from the end), none out of range. */
function charAtOp(list: readonly unknown[], values: FieldValues): string | undefined {
  const index = indexOperand(list[1], values);
  if (index === undefined) return undefined;
  return textUnits(textOperand(list[0], values)).at(index);
}

/** `$slice`: JS `slice` over the units; an end operand with no value gives none. */
function sliceOp(list: readonly unknown[], values: FieldValues): string | undefined {
  const start = indexOperand(list[1], values);
  if (start === undefined) return undefined;
  const end = list.length > 2 ? indexOperand(list[2], values) : undefined;
  if (list.length > 2 && end === undefined) return undefined;
  return textUnits(textOperand(list[0], values)).slice(start, end).join('');
}

type TextFn = (operand: unknown, values: FieldValues) => string | undefined;

const asList = (operand: unknown): readonly unknown[] =>
  Array.isArray(operand) ? (operand as unknown[]) : [operand];

const TEXT_FNS: Readonly<Record<string, TextFn>> = {
  $charAt: (operand, values) => charAtOp(asList(operand), values),
  $slice: (operand, values) => sliceOp(asList(operand), values),
  $upper: (operand, values) => textOperand(operand, values).toUpperCase(),
  $lower: (operand, values) => textOperand(operand, values).toLowerCase(),
  $trim: (operand, values) => textOperand(operand, values).trim(),
};

/**
 * A text operation (`$length`, `$charAt`, `$slice`, `$upper`, `$lower`, `$trim`). `$length` is always a number
 * (empty text is 0); the others give text, and an empty result is no value (the place's `fallback`).
 */
function evaluateTextOp<T>(
  op: (typeof TEXT_OPS)[number],
  operand: unknown,
  values: FieldValues,
  fallback: T,
): T {
  if (op === '$length') return textUnits(textOperand(operand, values)).length as T;
  const result = (TEXT_FNS[op] as TextFn)(operand, values);
  return (result === undefined || result === '' ? fallback : result) as T;
}

const CONDITION_KEYS = [
  '$eq',
  '$has',
  '$not',
  '$and',
  '$or',
  '$direction',
  ...TEXT_CONDITION_OPS,
  ...COMPARISON_OPS,
];

function isCondition(value: unknown): value is Condition {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    CONDITION_KEYS.some((key) => key in value)
  );
}

/** Boolean `$field`: an empty field takes the `default` (if any; otherwise false); a filled one, its truthiness. */
function fieldBoolean(expr: Record<string, unknown>, values: FieldValues): boolean {
  const value = readPath(values, expr.$field as string);
  if (!isEmpty(value) || !('default' in expr)) return truthy(value);
  const fallbackValue = expr.default;
  if (typeof fallbackValue === 'boolean') return fallbackValue;
  return (
    (typeof fallbackValue === 'string' || typeof fallbackValue === 'number') &&
    truthy(fallbackValue)
  );
}

/**
 * Evaluates a boolean expression (`visible`, `italic`): direct condition, `$field` by
 * truthiness (`"sim"`/`"não"`), `$if`/`$switch` with boolean branches or the literal.
 */
export function evaluateBoolean(
  expr: BoolExpr,
  values: FieldValues,
  fallback: boolean,
): boolean {
  if (typeof expr === 'boolean') return expr;
  if (isCondition(expr)) return evaluateCondition(expr, values);
  if (isExprObject(expr) && '$field' in expr) return fieldBoolean(expr, values);
  const value: unknown = evaluate<unknown>(expr as Expr<unknown>, values, fallback);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string' || typeof value === 'number') return truthy(value);
  return fallback;
}

/** Text to display: numbers become text; empty becomes `fallback`. */
export function evaluateText(
  expr: Expr<string | number>,
  values: FieldValues,
  fallback = '',
): string {
  const value = evaluate<string | number>(expr, values, fallback);
  return isEmpty(value) ? fallback : partText(value);
}

/**
 * Keys cited inside the `template` of the `repeat` nodes (row columns or type fields),
 * sorted in order of appearance, without repetition. `referencedFields` does not include them.
 */
export function repeatInnerFields(
  node: unknown,
  out: Set<string> = new Set(),
  runsItem = false,
): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) repeatInnerFields(item, out, runsItem);
    return out;
  }
  if (typeof node !== 'object' || node === null) return out;
  const record = node as Record<string, unknown>;
  if (isRowsNode(record, runsItem)) {
    // A `repeat` inside the `template` has its own inner fields: they count too (the nesting depth).
    for (const key of rowScopeKeys(record)) {
      referencedFields(record[key], out);
      repeatInnerFields(record[key], out);
    }
    return out;
  }
  for (const [key, value] of Object.entries(record))
    repeatInnerFields(value, out, isRunsKey(record, key));
  return out;
}

/**
 * Fields cited by the expression or condition (to know what redraws what). A dotted path names the field it starts at
 * (`variant.label` → `variant`): the type's field, an `object`; `referencedPaths` keeps the whole path.
 */
export function referencedFields(
  expr: unknown,
  out: Set<string> = new Set(),
  runsItem = false,
): Set<string> {
  return collectCitations(expr, out, runsItem, false);
}

/** The paths cited by the expression or condition, as written (`variant.label`): what the library checks look up. */
export function referencedPaths(
  expr: unknown,
  out: Set<string> = new Set(),
  runsItem = false,
): Set<string> {
  return collectCitations(expr, out, runsItem, true);
}

function collectCitations(
  expr: unknown,
  out: Set<string>,
  runsItem: boolean,
  whole: boolean,
): Set<string> {
  const add = (name: string): void => {
    out.add(whole ? name : fieldRoot(name));
  };
  if (Array.isArray(expr)) {
    for (const item of expr) collectCitations(item, out, runsItem, whole);
    return out;
  }
  if (typeof expr !== 'object' || expr === null) return out;
  const record = expr as Record<string, unknown>;
  // A runs table item (`{ field, template }`, only as an item of a text node's `runs`) reads its
  // `table` field and its `template` like a `repeat`.
  const isRepeat = isRowsNode(record, runsItem);
  const rowKeys = isRepeat ? rowScopeKeys(record) : [];
  for (const [key, value] of Object.entries(record)) {
    // `repeat` and `polyline`: count the `table` field and the expressions of the node itself; the `template` (or the
    // `x` and `y`) reads the columns of the row (`repeatInnerFields`), not the type's fields.
    if (rowKeys.includes(key)) continue;
    if (
      isRepeat &&
      (key === 'field' || key === 'columns' || key === 'tags') &&
      typeof value === 'string'
    ) {
      add(value);
    } else if (
      (key === '$field' ||
        key === '$has' ||
        key === '$switch' ||
        key === '$rows' ||
        key === '$columns' ||
        key === '$sections' ||
        key === '$tags' ||
        key === '$placeholder') &&
      typeof value === 'string'
    ) {
      // `$index` is a `repeat` row's index, `$anchor.*` come from the anchor and `$container.*` from the
      // container: they are not type fields.
      if (
        key === '$rows' ||
        key === '$columns' ||
        key === '$sections' ||
        key === '$tags' ||
        !isReservedFieldName(value)
      )
        add(value);
    } else if (key === '$eq' && Array.isArray(value) && typeof value[0] === 'string') {
      if (!isReservedFieldName(value[0])) add(value[0]);
    } else {
      collectCitations(value, out, isRunsKey(record, key), whole);
    }
  }
  return out;
}

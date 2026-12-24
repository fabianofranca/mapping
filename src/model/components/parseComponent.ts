/**
 * Component engine (Library stage): validation of the `mapping-component` file (`componentFormat.ts`).
 *
 * Hand-written narrowing over `unknown` (no zod). The format is strict: an unknown key
 * in a node or expression is a problem, so that typos show up. Each problem is
 * `"<path>: <message>"`, with the JSON path (`template.children[1].text`); problems at the
 * root use the key's name (`format`).
 */
import {
  BLEND_MODES,
  IGNORED_SIDES,
  COMPONENT_FORMAT,
  COMPONENT_FORMAT_VERSIONS,
  COMPONENT_FORMAT_VERSION_FIDELITY,
  COMPONENT_FORMAT_VERSION_LAYOUT,
  COMPONENT_FORMAT_VERSION_SCROLL_CONDITION,
  COMPONENT_FORMAT_VERSION_SLOT_VALUES,
  COMPONENT_FORMAT_VERSION_WEIGHT_FILL,
  DIRECTIONS,
  IMAGE_FITS_V4,
  SCREEN_ANCHORS,
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  STROKE_SIDES,
  isRowsNode,
  isRunsKey,
  rowScopeKeys,
  isBranchingTemplate,
  isMarkdownItem,
  isMarkupItem,
  isRunsTable,
  MARKDOWN_STYLE_KEYS,
  runItemRuns,
  type ComponentFile,
} from './componentFormat';
import { checkRemoteImageUrl } from '../remoteImages';
import { MAX_TRACKS, parseTrack } from './gridLayout';
import { isPackageImagePath } from './imagePath';
import { isValidFontFamily } from './fontFamily';
import { isFormatColor } from './tokens';
import { isLiveLink } from './nodeAction';
import {
  ANCHOR_FIELDS,
  COMPARISON_OPS,
  NUMERIC_OPS,
  TEXT_CONDITION_OPS,
  VALUE_KINDS,
  isAnchorFieldName,
  isContainerFieldName,
  isStyleFieldName,
  isSiblingFieldName,
  isSlotFieldName,
  isSlotFieldShape,
  SIBLING_FIELDS,
  AUTHORSHIP_FIELDS,
  isAuthorshipFieldName,
  STYLE_NAME_FIELD,
  isContainerFieldShape,
  isNumericOp,
  isTextOp,
  referencedFields,
  COLUMN_PARTS,
  TAG_PARTS,
} from './expressions';
import {
  LAYOUT_JUSTIFIES,
  LAYOUT_WRAPS,
  NONE_ALIGNS,
  NONE_JUSTIFIES,
  isIntrinsicSize,
} from './layoutValues';
import {
  TOKEN_NAME_PATTERN,
  TOKEN_REFERENCE_PATTERN,
  isLiteralColor,
  type TokenKind,
  type WholeObject,
} from './tokens';
import { isRecord } from '../isRecord';
import { NESTING_MAX_DEPTH } from '../nestingDepth';
import { expandVariables, variableSyntaxPaths } from './variables';
import type { ModelMessageTemplateCode } from '../messages';
import { componentCodeForText } from '../messages/textLookup';
import { keyUses, valueUse, type KeyPlace, type ValuePlace } from './keyEquivalents';

/**
 * A problem in the file: JSON path (empty = whole file) and message (default text). `code` and
 * `params` are those of the catalog (`src/model/messages/`): the interface translates through them.
 */
export type ComponentIssue = {
  path: string;
  message: string;
  code?: ModelMessageTemplateCode;
  params?: Readonly<Record<string, string | number>>;
};

export type ComponentParseResult =
  | {
      ok: true;
      component: ComponentFile;
      warnings: ComponentIssue[];
      /** Each `$token` in the file, for the library to check against the specialization's `tokens`. */
      tokenRefs: TokenRef[];
      /**
       * Maps a path of the component as read (with the `$var`s substituted) to that of the written
       * file, with the `$var(<name>)` of the place of use; the identity when the file has no variables.
       */
      rewrite: (path: string) => string;
    }
  | { ok: false; issues: ComponentIssue[]; errors: string[] };

/** A `{ "$token": … }` in the file: where it is, the name and the kind of value the position expects. */
export type TokenRef = {
  path: string;
  name: string;
  kind: TokenKind;
  /** The position accepts a token of any kind (a `component` node's `values`): only the name is checked. */
  anyKind?: true;
  /**
   * The reference is the whole composite that a `font` or a `shadow` reads (`"font": { "$token": "title" }`):
   * `kind` is unused, and the library checks that the token is a composite with fields valid for that object.
   */
  whole?: WholeObject;
};

type Rec = Record<string, unknown>;

/** The context of a validation: the problems and, when requested, where `$token` collects the references. */
type Ctx = {
  readonly issues: ComponentIssue[];
  readonly refs: TokenRef[] | null;
};

type LiteralCheck = (value: unknown, path: string, out: Ctx) => void;

/**
 * Checks a literal (a value that is not an expression) and appends the problems to `out`.
 * `tokenKind` is the explicit discriminant of the kind of `$token` the position accepts; without
 * it, the position does not accept a token.
 */
type Check = LiteralCheck & {
  readonly tokenKind?: TokenKind;
  /** A `$token` of any kind is valid (the position's type is only known to the library). */
  readonly anyTokenKind?: true;
};

/** Marks the `check` as accepting a `$token` of kind `kind`. */
function tokenCheck(kind: TokenKind, check: LiteralCheck): Check {
  return Object.assign((v: unknown, p: string, out: Ctx) => check(v, p, out), {
    tokenKind: kind,
  });
}

const NODE_TYPES = [
  'frame',
  'rect',
  'ellipse',
  'text',
  'path',
  'polyline',
  'slot',
  'repeat',
  'image',
  'icon',
  'component',
] as const;
const NUMERIC_OP_NAMES = Object.keys(NUMERIC_OPS);
const EXPR_OPS: readonly string[] = [
  '$field',
  '$if',
  '$switch',
  '$concat',
  '$join',
  '$sum',
  '$token',
  '$rows',
  '$columns',
  '$sections',
  '$column',
  '$section',
  '$tags',
  '$tag',
  '$size',
  '$lines',
  '$provided',
  '$tokenNamed',
  '$placeholder',
  '$inkOn',
  '$length',
  '$charAt',
  '$slice',
  '$upper',
  '$lower',
  '$trim',
  ...NUMERIC_OP_NAMES,
];
const CONDITION_OPS: readonly string[] = [
  '$field',
  '$eq',
  '$has',
  '$not',
  '$and',
  '$or',
  '$direction',
  '$startsWith',
  '$valueKind',
  ...COMPARISON_OPS,
];
/** Operators that only exist in a condition (`$field` is ambiguous and stays an expression). */
const DIRECT_CONDITION_OPS: readonly string[] = [
  '$eq',
  '$has',
  '$not',
  '$and',
  '$or',
  '$direction',
  '$startsWith',
  '$valueKind',
  ...COMPARISON_OPS,
];
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;
/** The id of a slot (v4): camelCase allowed, so it can equal the platform's parameter (`floatingActionButton`). */
const SLOT_ID_PATTERN = /^[a-z][a-zA-Z0-9_-]*$/;
const PERCENT_PATTERN = /^\d+(\.\d+)?%$/;

/** Maximum number of shadows per node (`shadow` as a list, v4). */
const MAX_SHADOWS = 4;

/** Style keys the `repeat` does not have: the drawing belongs to each row's `template`. */
const REPEAT_REJECTED_KEYS = ['fill', 'stroke', 'shadow', 'cornerRadius'];

const BASE_KEYS = [
  'type',
  'name',
  'visible',
  'opacity',
  'rotation',
  'scale',
  'filter',
  'blendMode',
  'overlay',
  'action',
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'anchors',
  'fill',
  'stroke',
  'shadow',
  'cornerRadius',
  'span',
  'weight',
  'weightFill',
  'direction',
  'overflow',
  'position',
  'ignorePadding',
];

/** The only value of `overflow` and `childOverflow` (v4): the overflow is meant (decisions 3 and 4 of #2913). */
const INTENDED_VALUES = ['intended'] as const;

/** The only value of `position` (v4): the node leaves the flow of a `row`, `column` or `grid` (decision 6 of #2913). */
const POSITION_VALUES = ['absolute'] as const;

/** Base keys a `repeat` does not have: the drawing belongs to each row's `template`. */
const REPEAT_REJECTED_BASE_KEYS = ['overflow', 'action'];

/** Base keys a `polyline` does not have: it has no corners. */
const POLYLINE_REJECTED_BASE_KEYS = ['cornerRadius'];

/** An object with some `$…` operator: an expression, not a literal. */
function isExprObject(value: unknown): value is Rec {
  return isRecord(value) && Object.keys(value).some((k) => k.startsWith('$'));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function join(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

/** The problem with the code and parameters that the catalog finds by the text. */
function issueOf(path: string, message: string): ComponentIssue {
  const hit = componentCodeForText(message);
  if (hit === undefined) return { path, message };
  return hit.params === undefined
    ? { path, message, code: hit.code }
    : { path, message, code: hit.code, params: hit.params };
}

function addIssue(list: ComponentIssue[], path: string, message: string): void {
  list.push(issueOf(path, message));
}

function add(out: Ctx, path: string, message: string): void {
  addIssue(out.issues, path, message);
}

/**
 * "Unknown key" at `path`; with the `place` of the object that holds it, a key another vocabulary
 * writes by habit also says what this format uses (`; this format uses layout.justify`).
 */
function addUnknownKey(
  out: Ctx,
  path: string,
  key: string,
  place?: KeyPlace,
  nodeType?: string,
  accepts?: readonly string[],
): void {
  const uses = place === undefined ? [] : keyUses(place, key, nodeType, accepts);
  const [use, other] = uses;
  const at = join(path, key);
  if (use === undefined) add(out, at, `unknown key: ${key}`);
  else if (other === undefined)
    add(out, at, `unknown key: ${key}; this format uses ${use}`);
  else add(out, at, `unknown key: ${key}; this format uses ${use} or ${other}`);
}

/** Adds "unknown key" for each key outside `allowed`. */
function checkKeys(
  value: Rec,
  allowed: readonly string[],
  path: string,
  out: Ctx,
  place?: KeyPlace,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) addUnknownKey(out, path, key, place, undefined, allowed);
  }
}

/** The code of each check's message once it carries the hint, in the catalog (`component.<check>Use`). */
const FOREIGN_VALUE_CODES: Readonly<
  Record<string, ModelMessageTemplateCode | undefined>
> = {
  'component.expectedOneOf': 'component.expectedOneOfUse',
  'component.expectedLayoutFlow': 'component.expectedLayoutFlowUse',
  'component.expectedSize': 'component.expectedSizeUse',
  'component.expectedSizing': 'component.expectedSizingUse',
};

/**
 * Runs `check` on a text that sits at one of the places of `VALUE_EQUIVALENTS`: the problem it adds
 * at `path` keeps its message and, when the text is another vocabulary's value, gains what this
 * format writes in its place (the check's code with its `Use` variant, the check's parameters plus
 * `value` and `use`). An expression is not hinted (it is only known when drawn).
 */
function withValueHint(
  out: Ctx,
  place: ValuePlace,
  value: unknown,
  path: string,
  check: () => void,
): void {
  const before = out.issues.length;
  check();
  if (typeof value !== 'string') return;
  const use = valueUse(place, value);
  const index = out.issues.findIndex((issue, i) => i >= before && issue.path === path);
  const issue = out.issues[index];
  const code = issue?.code === undefined ? undefined : FOREIGN_VALUE_CODES[issue.code];
  if (use === undefined || issue === undefined || code === undefined) return;
  out.issues[index] = {
    path,
    message: `${issue.message}; this format writes "${value}" as ${use}`,
    code,
    params: { ...issue.params, value, use },
  };
}

/** A literal `direction` (`ltr`/`rtl` on a node, `row`/`column` on a `repeat`), with the hint on a foreign value. */
function checkDirection(
  value: Rec,
  path: string,
  place: 'direction' | 'repeat.direction',
  options: readonly string[],
  out: Ctx,
): void {
  const at = join(path, 'direction');
  withValueHint(out, place, value.direction, at, () =>
    oneOf(options)(value.direction, at, out),
  );
}

/** `layout.align` and `layout.justify`: one of `options`, with the hint on a foreign value. */
function checkLayoutChoice(
  value: Rec,
  key: 'align' | 'justify' | 'alignLines' | 'justifyTracks',
  options: readonly string[],
  path: string,
  out: Ctx,
): void {
  if (!(key in value)) return;
  const at = join(path, key);
  const place: ValuePlace = key === 'align' ? 'layout.align' : 'layout.justify';
  withValueHint(out, place, value[key], at, () =>
    checkExpr(value[key], at, oneOf(options), out),
  );
}

// ---------------------------------------------------------------------------------------
// Literals
// ---------------------------------------------------------------------------------------

const checkBoolean: Check = (v, p, out) => {
  if (typeof v !== 'boolean') add(out, p, 'expected a boolean');
};

const checkNumber = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v)) add(out, p, 'expected a number');
});

const checkNonNegative = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v) || v < 0)
    add(out, p, 'expected a number greater than or equal to 0');
});

/**
 * The `gap` of a `row`/`column` layout and of a `repeat` (v4): any finite number; a negative one overlaps the
 * children. A negative literal in a version before 4 is flagged by `negativeGapVersionIssues`, and the grid's
 * `gap` and the `lineGap` keep `checkNonNegative`.
 */
const checkFlowGap = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v)) add(out, p, 'expected a number');
});

const checkUnit = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v) || v < 0 || v > 1)
    add(out, p, 'expected a number between 0 and 1');
});

const checkWeight = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v) || v < 100 || v > 900)
    add(out, p, 'expected a weight between 100 and 900');
});

const checkString: Check = (v, p, out) => {
  if (typeof v !== 'string') add(out, p, 'expected text');
};

/** `font.family` (and a run's `family`): text; accepts a family `$token`. */
const checkFamily = tokenCheck('family', (v, p, out) => checkString(v, p, out));

const checkTextOrNumber: Check = (v, p, out) => {
  if (typeof v !== 'string' && !isFiniteNumber(v))
    add(out, p, 'expected text or a number');
};

const checkColor = tokenCheck('color', (v, p, out) => {
  if (typeof v !== 'string' || v.trim() === '')
    add(out, p, 'expected a color (non-empty text)');
});

function oneOf(options: readonly string[]): Check {
  return (v, p, out) => {
    if (typeof v !== 'string' || !options.includes(v))
      add(out, p, `expected one of: ${options.join(', ')}`);
  };
}

/** A bare `{ "$token": … }` (with no other expression): for the positions that only accepted a literal. */
function isTokenObject(value: unknown): value is Rec {
  return isRecord(value) && '$token' in value;
}

/** Checks a literal that in v4 also accepts `$token` (and only `$token`: no other expression). */
function checkLiteralOrToken(value: unknown, path: string, check: Check, out: Ctx): void {
  if (isTokenObject(value)) checkTokenExpr(value, path, check, out);
  else check(value, path, out);
}

/** An item of the `cornerRadius` list: a number ≥ 0 or (v4) a `$token` or an expression that gives one. */
const isRadiusItem = (n: unknown): boolean =>
  (isFiniteNumber(n) && n >= 0) || isExprObject(n);

const checkCornerRadius = tokenCheck('number', (v, p, out) => {
  if (isFiniteNumber(v) && v >= 0) return;
  if (Array.isArray(v) && v.length === 4 && v.every(isRadiusItem)) {
    v.forEach((item: unknown, i) => {
      if (isExprObject(item)) checkExpr(item, `${p}[${i}]`, checkNonNegative, out);
    });
    return;
  }
  add(out, p, 'expected a number greater than or equal to 0 or a list of 4 numbers');
});

/** A gradient's `center`: two numbers from 0 to 1 (fractions of the box). */
function checkGradientCenter(value: unknown, path: string, out: Ctx): void {
  const ok =
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => isFiniteNumber(n) && n >= 0 && n <= 1);
  if (!ok) add(out, path, 'expected two numbers from 0 to 1');
}

/** The keys each gradient type accepts, besides `type` and `stops`. */
const GRADIENT_KEYS: Readonly<Record<string, readonly string[]>> = {
  linear: ['angle'],
  radial: ['center', 'radius'],
  angular: ['center', 'angle'],
};

/** The optional keys and `angle` of a gradient of the given type. */
function checkGradientKeys(type: string, v: Rec, p: string, out: Ctx): void {
  if (type === 'linear') {
    if (!isFiniteNumber(v.angle)) add(out, join(p, 'angle'), 'expected a number');
    return;
  }
  if ('center' in v) checkGradientCenter(v.center, join(p, 'center'), out);
  if (type === 'radial') {
    if ('radius' in v && !(isFiniteNumber(v.radius) && v.radius > 0))
      add(out, join(p, 'radius'), 'expected a number greater than 0');
  } else if ('angle' in v && !isFiniteNumber(v.angle)) {
    add(out, join(p, 'angle'), 'expected a number');
  }
}

const checkFill = tokenCheck('color', (v, p, out) => {
  if (typeof v === 'string') return checkColor(v, p, out);
  if (!isRecord(v)) return add(out, p, 'expected a color or gradient');
  const type =
    typeof v.type === 'string' && Object.hasOwn(GRADIENT_KEYS, v.type)
      ? v.type
      : undefined;
  checkKeys(v, ['type', 'stops', ...(GRADIENT_KEYS[type ?? 'linear'] ?? [])], p, out);
  if (type === undefined)
    add(out, join(p, 'type'), 'expected "linear", "radial" or "angular"');
  else checkGradientKeys(type, v, p, out);
  const stops = join(p, 'stops');
  if (!Array.isArray(v.stops)) return add(out, stops, 'expected a list of stops');
  if (v.stops.length < 2) add(out, stops, 'expected at least 2 stops');
  v.stops.forEach((stop: unknown, i) => {
    const sp = `${stops}[${i}]`;
    if (!isRecord(stop)) return add(out, sp, 'expected an object');
    checkKeys(stop, ['offset', 'color'], sp, out);
    checkUnit(stop.offset, join(sp, 'offset'), out);
    checkExpr(stop.color, join(sp, 'color'), checkColor, out);
  });
});

// ---------------------------------------------------------------------------------------
// Conditions and expressions
// ---------------------------------------------------------------------------------------

function checkCondition(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected a condition (object)');
  const ops = Object.keys(value).filter((k) => CONDITION_OPS.includes(k));
  if (ops.length !== 1) {
    if (ops.length === 0) {
      add(out, path, `condition without an operator (${CONDITION_OPS.join(', ')})`);
    } else {
      add(out, path, `condition with more than one operator: ${ops.join(', ')}`);
    }
    return;
  }
  const op = ops[0] as string;
  checkKeys(value, [op], path, out);
  const at = join(path, op);
  const operand = value[op];
  switch (op) {
    case '$field':
    case '$has':
      if (typeof operand !== 'string' || operand === '')
        add(out, at, 'expected a field key (non-empty text)');
      return;
    case '$eq':
      if (
        !Array.isArray(operand) ||
        operand.length !== 2 ||
        typeof operand[0] !== 'string' ||
        (typeof operand[1] !== 'string' && !isFiniteNumber(operand[1]))
      )
        add(
          out,
          at,
          'expected a list [field, value] with a text field and a text or number value',
        );
      return;
    case '$not':
      return checkCondition(operand, at, out);
    case '$direction':
      return oneOf(DIRECTIONS)(operand, at, out);
    case '$gt':
    case '$gte':
    case '$lt':
    case '$lte':
      return checkOperands(operand, at, { min: 2, max: 2 }, out);
    case '$startsWith':
    case '$valueKind':
      return checkTextConditionOperands(op, operand, at, out);
    case '$and':
    case '$or':
      if (!Array.isArray(operand)) return add(out, at, 'expected a list of conditions');
      operand.forEach((c: unknown, i) => checkCondition(c, `${at}[${i}]`, out));
  }
}

/** `$startsWith` (two text operands) and `$valueKind` (a text operand and a literal kind), v4, RN2 of #4150. */
function checkTextConditionOperands(
  op: '$startsWith' | '$valueKind',
  operand: unknown,
  at: string,
  out: Ctx,
): void {
  if (!Array.isArray(operand)) return add(out, at, 'expected a list of operands');
  if (operand.length !== 2) return add(out, at, 'needs 2 operands');
  checkExpr(operand[0], `${at}[0]`, checkTextOrNumber, out);
  if (op === '$startsWith')
    return checkExpr(operand[1], `${at}[1]`, checkTextOrNumber, out);
  oneOf(VALUE_KINDS)(operand[1], `${at}[1]`, out);
}

const checkOperand = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v)) add(out, p, 'must be a number');
});

/** The operands of a numeric operation or comparison: the arity and each `Expr<number>`. */
function checkOperands(
  operand: unknown,
  at: string,
  arity: { readonly min: number; readonly max: number | null },
  out: Ctx,
): void {
  if (arity.max === 1) {
    if (Array.isArray(operand)) return add(out, at, 'needs 1 operand');
    return checkExpr(operand, at, checkOperand, out);
  }
  if (!Array.isArray(operand)) return add(out, at, 'expected a list of operands');
  if (arity.max === arity.min && operand.length !== arity.min)
    return add(out, at, `needs ${arity.min} operands`);
  if (operand.length < arity.min)
    return add(out, at, `needs ${arity.min} or more operands`);
  operand.forEach((item: unknown, i) =>
    checkExpr(item, `${at}[${i}]`, checkOperand, out),
  );
}

/** `$add`, `$mul`, `$sin`…: only where a number is expected (or as part of a `$concat`). */
function checkNumericExpr(
  op: string,
  value: Rec,
  path: string,
  check: Check,
  out: Ctx,
): void {
  checkKeys(value, [op], path, out);
  if (check.tokenKind !== 'number' && !acceptsAnyValue(check))
    return add(out, path, `${op} is only valid where a number is expected`);
  checkOperands(value[op], join(path, op), NUMERIC_OPS[op] as never, out);
}

/** `$column` (v4, stage #5100): a text read of the column of a `repeat` over `columns`. */
function checkColumnExpr(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['$column'], path, out);
  if (!(COLUMN_PARTS as readonly unknown[]).includes(value.$column))
    add(out, join(path, '$column'), `expected one of ${COLUMN_PARTS.join(', ')}`);
}

/** `$tag` (v4, stage #5100): a text read of the tag of a `repeat` over `tags`. */
function checkTagExpr(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['$tag'], path, out);
  if (!(TAG_PARTS as readonly unknown[]).includes(value.$tag))
    add(out, join(path, '$tag'), `expected one of ${TAG_PARTS.join(', ')}`);
}

/** `$section` (v4, stage #5100): `true`, the title of the row of a `repeat` over a table (`""` on a data row). */
function checkSectionExpr(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['$section'], path, out);
  if (value.$section !== true) add(out, join(path, '$section'), 'expected true');
}

const TABLE_COUNT_OPS: readonly string[] = ['$rows', '$columns', '$sections', '$tags'];

/** `$rows`, `$size` and `$lines` (v4): numbers, so only where a number is expected (or as part of a `$concat`). */
function checkCountExpr(
  op: '$rows' | '$columns' | '$sections' | '$tags' | '$size' | '$lines',
  value: Rec,
  path: string,
  check: Check,
  out: Ctx,
): void {
  checkKeys(value, [op], path, out);
  if (check.tokenKind !== 'number' && !acceptsAnyValue(check))
    return add(out, path, `${op} is only valid where a number is expected`);
  const at = join(path, op);
  if (TABLE_COUNT_OPS.includes(op)) return checkFieldKey(value[op], at, out);
  if (op === '$lines') {
    if (typeof value.$lines !== 'string' || value.$lines.trim() === '')
      add(out, at, 'expected the name of a text node (non-empty text)');
    return;
  }
  if (value.$size !== 'width' && value.$size !== 'height')
    add(out, at, 'expected "width" or "height"');
}

/** The operand count of the two list operations: the text first, then the indexes (the other four take one operand, not a list). */
const TEXT_LIST_ARITY: Readonly<
  Record<'$charAt' | '$slice', { min: number; max: number }>
> = {
  $charAt: { min: 2, max: 2 },
  $slice: { min: 2, max: 3 },
};

/** `$charAt` and `$slice`: a list of 2 (or 2 to 3) operands, the text first and then the indexes. */
function checkTextListOperands(
  op: '$charAt' | '$slice',
  operand: unknown,
  at: string,
  out: Ctx,
): void {
  if (!Array.isArray(operand)) return add(out, at, 'expected a list of operands');
  const arity = TEXT_LIST_ARITY[op];
  if (operand.length < arity.min || operand.length > arity.max) {
    if (arity.min === arity.max) return add(out, at, `needs ${arity.min} operands`);
    return add(out, at, `needs ${arity.min} or ${arity.max} operands`);
  }
  operand.forEach((item: unknown, i) =>
    checkExpr(item, `${at}[${i}]`, i === 0 ? checkTextOrNumber : checkOperand, out),
  );
}

/**
 * The text operations (v4, TX1 of #3288). `$length` is a number, so it follows the position rule of `$rows`; the
 * other five give text and are valid wherever `$concat` is (the image `src` refuses them by its own rule).
 */
function checkTextExpr(
  op: string,
  value: Rec,
  path: string,
  check: Check,
  out: Ctx,
): void {
  checkKeys(value, [op], path, out);
  if (op === '$length' && check.tokenKind !== 'number' && !acceptsAnyValue(check))
    return add(out, path, `${op} is only valid where a number is expected`);
  const at = join(path, op);
  const operand = value[op];
  if (op === '$charAt' || op === '$slice')
    return checkTextListOperands(op, operand, at, out);
  if (Array.isArray(operand)) return add(out, at, 'needs 1 operand');
  checkExpr(operand, at, checkTextOrNumber, out);
}

/**
 * `$join` (v4): `{ field, template, separator? }`. `field` and `separator` are literal text; the `template` is a text
 * expression read per row (what it may cite is the library validator's). Where it may stand (not nested, not inside a
 * `repeat`) is `joinScopeIssues`; the image `src` refuses it by its own rule.
 */
function checkJoinExpr(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['$join'], path, out);
  const at = join(path, '$join');
  const body = value.$join;
  if (!isRecord(body)) return add(out, at, 'expected an object');
  checkKeys(body, ['field', 'template', 'separator'], at, out);
  if (!('field' in body)) add(out, join(at, 'field'), 'required field');
  else checkFieldKey(body.field, join(at, 'field'), out);
  if (!('template' in body)) add(out, join(at, 'template'), 'required field');
  else checkExpr(body.template, join(at, 'template'), checkTextOrNumber, out);
  if ('separator' in body) checkString(body.separator, join(at, 'separator'), out);
}

const SUM_RANGES: readonly string[] = ['all', 'before', 'through'];

/**
 * `$sum` (v4, decision 25 of #5128): `{ field, template, range? }`. `field` is literal text, `range` one of `all`,
 * `before` and `through`, literal; the `template` is a number expression read per row. Where it may stand (not
 * nested, a running range only in a `repeat` over the same `field`) is `sumScopeIssues`.
 */
function checkSumExpr(value: Rec, path: string, check: Check, out: Ctx): void {
  checkKeys(value, ['$sum'], path, out);
  if (check.tokenKind !== 'number' && !acceptsAnyValue(check))
    return add(out, path, '$sum is only valid where a number is expected');
  const at = join(path, '$sum');
  const body = value.$sum;
  if (!isRecord(body)) return add(out, at, 'expected an object');
  checkKeys(body, ['field', 'template', 'range'], at, out);
  if (!('field' in body)) add(out, join(at, 'field'), 'required field');
  else checkFieldKey(body.field, join(at, 'field'), out);
  if (!('template' in body)) add(out, join(at, 'template'), 'required field');
  else checkExpr(body.template, join(at, 'template'), checkTextOrNumber, out);
  if (
    'range' in body &&
    !(typeof body.range === 'string' && SUM_RANGES.includes(body.range))
  )
    add(out, join(at, 'range'), 'expected all, before or through');
}

function checkFieldKey(value: unknown, path: string, out: Ctx): void {
  if (typeof value !== 'string' || value === '')
    add(out, path, 'expected a field key (non-empty text)');
}

function checkTokenExpr(value: Rec, path: string, check: Check, out: Ctx): void {
  checkKeys(value, ['$token', 'alpha', 'over'], path, out);
  const at = join(path, '$token');
  const kind = check.tokenKind;
  if (kind === undefined)
    add(
      out,
      path,
      '$token is only valid where a color, a number or a font family is expected',
    );
  const name = value.$token;
  if (typeof name !== 'string' || !TOKEN_REFERENCE_PATTERN.test(name))
    add(out, at, 'expected a token name ([a-z0-9][a-z0-9-]*) or name.field');
  else if (kind !== undefined)
    out.refs?.push(
      check.anyTokenKind === true
        ? { path, name, kind, anyKind: true }
        : { path, name, kind },
    );
  if ('alpha' in value) checkTokenAlpha(value.alpha, path, kind, out);
  if ('over' in value) checkTokenOver(value.over, path, kind, out);
}

/**
 * `$tokenNamed` (v4): a token named by a field value. Only where a color or a font family `$token` is valid
 * (not in a `provide` or a `component` value, whose kind is only known to the library); the name is a text
 * expression and nothing is checked against the library (the name is data).
 */
function checkTokenNamedExpr(value: Rec, path: string, check: Check, out: Ctx): void {
  const kind = check.tokenKind;
  const kindOk =
    (kind === 'color' || kind === 'family') &&
    check.anyTokenKind !== true &&
    check !== checkProvided;
  if (!kindOk)
    return add(
      out,
      path,
      '$tokenNamed is only valid where a color or font family is expected',
    );
  checkKeys(value, ['$tokenNamed', 'default'], path, out);
  checkExpr(value.$tokenNamed, join(path, '$tokenNamed'), checkTextOrNumber, out);
  if ('default' in value) checkExpr(value.default, join(path, 'default'), check, out);
}

/**
 * `$placeholder` (v4, decision 7 of #5100): the field key of the type, where a text is expected. That the field exists
 * is the existence pass (`field does not exist`), like `$field`.
 */
function checkPlaceholderExpr(value: Rec, path: string, check: Check, out: Ctx): void {
  if (check !== checkString && check !== checkTextOrNumber)
    return add(out, path, '$placeholder is only valid where a text is expected');
  checkKeys(value, ['$placeholder'], path, out);
  checkFieldKey(value.$placeholder, join(path, '$placeholder'), out);
}

/**
 * `$inkOn` (v4, decision 8 of #5100): a color expression; only where a color is expected (not in a `provide` or a
 * `component` value, whose kind is only known to the library).
 */
function checkInkOnExpr(value: Rec, path: string, check: Check, out: Ctx): void {
  const kindOk =
    check.tokenKind === 'color' && check.anyTokenKind !== true && check !== checkProvided;
  if (!kindOk) return add(out, path, '$inkOn is only valid where a color is expected');
  checkKeys(value, ['$inkOn'], path, out);
  checkExpr(value.$inkOn, join(path, '$inkOn'), checkColor, out);
}

/**
 * `over` of a `$token` (v4): only in a color position; the name of a color token (collected as
 * a color reference, so the library rejects the unknown name) or a literal color.
 */
function checkTokenOver(
  over: unknown,
  path: string,
  kind: TokenKind | undefined,
  out: Ctx,
): void {
  if (kind === undefined) return;
  if (kind !== 'color')
    return add(out, join(path, '$token'), 'over is only valid in a color $token');
  const at = join(path, 'over');
  if (typeof over !== 'string') return add(out, at, 'expected a token name or a color');
  if (isLiteralColor(over)) return;
  if (!TOKEN_REFERENCE_PATTERN.test(over))
    return add(
      out,
      at,
      'expected a token name ([a-z0-9][a-z0-9-]*), name.field or a color',
    );
  out.refs?.push({ path: at, name: over, kind: 'color' });
}

/** `alpha` of a `$token`: only in a color position; a number from 0 to 1, literal or a number `$token`. */
function checkTokenAlpha(
  alpha: unknown,
  path: string,
  kind: TokenKind | undefined,
  out: Ctx,
): void {
  if (kind === undefined) return;
  if (kind !== 'color')
    return add(out, join(path, '$token'), 'alpha is only valid on a color $token');
  checkLiteralOrToken(alpha, join(path, 'alpha'), checkUnit, out);
}

/** A position that accepts text or a number (a node's text, a `provide`'s value): numeric operations are valid in it. */
function acceptsAnyValue(check: Check): boolean {
  return (
    check === checkTextOrNumber ||
    check === checkProvided ||
    check === checkComponentValue ||
    check === checkSizingAxis
  );
}

/** The value of a `provide`: text or a number, or an expression (a `$token` of any kind: the field type is only known to the library). */
const checkProvided: Check = Object.assign(
  (v: unknown, p: string, out: Ctx) => checkTextOrNumber(v, p, out),
  { tokenKind: 'color' as TokenKind },
);

/** A value of a `component` node's `values` (v4): text, a number, a boolean or `null`, or an expression (a `$token` of any kind: the field type is only known to the library). */
const checkComponentValue: Check = Object.assign(
  (v: unknown, p: string, out: Ctx) => {
    if (
      v !== null &&
      typeof v !== 'string' &&
      typeof v !== 'boolean' &&
      !isFiniteNumber(v)
    )
      add(out, p, 'expected text, a number, true/false or null');
  },
  { tokenKind: 'color' as TokenKind, anyTokenKind: true as const },
);

/**
 * The file's `inherit` (v4, decisions 1 and 3 of #3286): field key → the name of a provided value, both
 * non-empty text. Which fields exist and their kinds are the library's level 2 check.
 */
function checkInherit(value: unknown, version: unknown, out: Ctx): void {
  if (!isRecord(value)) return add(out, 'inherit', 'expected an object');
  if (typeof version === 'number' && version < COMPONENT_FORMAT_VERSION_FIDELITY)
    add(out, 'inherit', V4_ONLY_MESSAGE);
  for (const [key, name] of Object.entries(value)) {
    if (key.trim() === '') add(out, 'inherit', 'empty field key');
    else if (typeof name !== 'string' || name.trim() === '')
      add(
        out,
        join('inherit', key),
        'expected the name of a provided value (non-empty text)',
      );
  }
}

/** `provideTo` (format 7, D1 of #5608) on a slot: `"slot"`, only next to `provide`. */
function checkProvideTo(value: Rec, path: string, out: Ctx): void {
  if (!('provideTo' in value)) return;
  const at = join(path, 'provideTo');
  if (value.provideTo !== 'slot') return add(out, at, 'expected "slot"');
  if (!('provide' in value)) add(out, at, 'provideTo is only valid with provide');
}

/** The slot's `provide` (v4): name → value, the name non-empty. */
function checkProvide(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  for (const [name, expr] of Object.entries(value)) {
    if (name.trim() === '') add(out, path, 'empty name');
    else checkExpr(expr, join(path, name), checkProvided, out);
  }
}

/** Checks an expression: an operator (`$field`, `$if`…) or the literal checked by `check`. */
function checkExpr(value: unknown, path: string, check: Check, out: Ctx): void {
  if (!isExprObject(value)) return check(value, path, out);
  const ops = Object.keys(value).filter((k) =>
    (EXPR_OPS as readonly string[]).includes(k),
  );
  if (ops.length === 0) {
    checkKeys(value, [], path, out);
    return;
  }
  if (ops.length > 1) {
    add(out, path, `expression with more than one operator: ${ops.join(', ')}`);
    return;
  }
  const op = ops[0] as string;
  const at = join(path, op);
  if (isNumericOp(op)) return checkNumericExpr(op, value, path, check, out);
  if (
    op === '$rows' ||
    op === '$columns' ||
    op === '$sections' ||
    op === '$tags' ||
    op === '$size' ||
    op === '$lines'
  )
    return checkCountExpr(op, value, path, check, out);
  if (op === '$column') return checkColumnExpr(value, path, out);
  if (op === '$tag') return checkTagExpr(value, path, out);
  if (op === '$section') return checkSectionExpr(value, path, out);
  if (isTextOp(op)) return checkTextExpr(op, value, path, check, out);
  if (op === '$placeholder') return checkPlaceholderExpr(value, path, check, out);
  if (op === '$inkOn') return checkInkOnExpr(value, path, check, out);
  switch (op) {
    case '$field':
      checkKeys(value, ['$field', 'default'], path, out);
      checkFieldKey(value.$field, at, out);
      if ('default' in value) check(value.default, join(path, 'default'), out);
      return;
    case '$if':
      checkKeys(value, ['$if', 'then', 'else'], path, out);
      checkCondition(value.$if, at, out);
      if (!('then' in value)) add(out, join(path, 'then'), 'required field');
      else checkExpr(value.then, join(path, 'then'), check, out);
      if ('else' in value) checkExpr(value.else, join(path, 'else'), check, out);
      return;
    case '$switch': {
      checkKeys(value, ['$switch', 'cases', 'default'], path, out);
      checkFieldKey(value.$switch, at, out);
      const cases = join(path, 'cases');
      if (!isRecord(value.cases)) add(out, cases, 'expected an object of cases');
      else
        for (const [key, c] of Object.entries(value.cases))
          checkExpr(c, join(cases, key), check, out);
      if ('default' in value) checkExpr(value.default, join(path, 'default'), check, out);
      return;
    }
    case '$token':
      return checkTokenExpr(value, path, check, out);
    case '$provided':
      // Drawing only: what changes the geometry (size, spacing, text) is not inherited.
      if (check.tokenKind !== 'color')
        return add(out, path, '$provided is only valid where a color is expected');
      checkKeys(value, ['$provided', 'default'], path, out);
      if (typeof value.$provided !== 'string' || value.$provided.trim() === '')
        add(out, at, 'expected the name of the provided color (non-empty text)');
      if ('default' in value) checkExpr(value.default, join(path, 'default'), check, out);
      return;
    case '$tokenNamed':
      return checkTokenNamedExpr(value, path, check, out);
    case '$join':
      return checkJoinExpr(value, path, out);
    case '$sum':
      return checkSumExpr(value, path, check, out);
    case '$concat':
      checkKeys(value, ['$concat'], path, out);
      if (!Array.isArray(value.$concat)) return add(out, at, 'expected a list of parts');
      value.$concat.forEach((part: unknown, i) =>
        checkExpr(part, `${at}[${i}]`, checkTextOrNumber, out),
      );
  }
}

// ---------------------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------------------

/** `BoolExpr`: a direct condition (`$has`, `$not`…) or a boolean expression (`$field`, `$if`…). */
function checkBoolExpr(value: unknown, path: string, out: Ctx): void {
  if (isRecord(value) && Object.keys(value).some((k) => DIRECT_CONDITION_OPS.includes(k)))
    return checkCondition(value, path, out);
  checkExpr(value, path, checkBoolean, out);
}

/** `min-content`/`max-content` are valid values here; the version (only 4) is checked by `V4_LITERAL_VALUES`. */
const checkSize = tokenCheck('number', (value, path, out) => {
  if (isFiniteNumber(value) && value >= 0) return;
  if (
    value === 'fill' ||
    value === 'fill-max' ||
    value === 'hug' ||
    isIntrinsicSize(value)
  )
    return;
  if (typeof value === 'string' && PERCENT_PATTERN.test(value)) return;
  add(
    out,
    path,
    'expected a number greater than or equal to 0, "fill", "hug", "min-content", "max-content" or "<number>%"',
  );
});

/**
 * Like `checkSize`, but without `hug` or the intrinsic measure: the layout of the node does not
 * depend on what it draws. The two messages are literals, so the catalog test finds them.
 */
function sizeWithoutHug(noHug: string, noIntrinsic: string): Check {
  return tokenCheck('number', (v, p, out) => {
    if (v === 'hug') add(out, p, noHug);
    else if (isIntrinsicSize(v)) add(out, p, noIntrinsic);
    else checkSize(v, p, out);
  });
}

const checkSizeNoHug = sizeWithoutHug(
  'the image node does not accept hug: the layout does not depend on the downloaded image',
  'the image node does not accept min-content or max-content: the layout does not depend on the downloaded image',
);
const checkPolylineSize = sizeWithoutHug(
  'the polyline node does not accept hug: the layout does not depend on the data',
  'the polyline node does not accept min-content or max-content: the layout does not depend on the data',
);

/** The nodes whose layout does not depend on what they draw: no `hug`, no intrinsic measure. */
const SIZE_CHECKS: Readonly<Record<string, Check | undefined>> = {
  image: checkSizeNoHug,
  polyline: checkPolylineSize,
};

const SIZE_LIMIT_AXES = [
  ['minWidth', 'maxWidth'],
  ['minHeight', 'maxHeight'],
] as const;

/** `width`/`height` (literal or expression), `min*`/`max*` and the order between `min` and `max`. */
function checkNodeSizes(value: Rec, path: string, nodeType: string, out: Ctx): void {
  const check = SIZE_CHECKS[nodeType] ?? checkSize;
  for (const key of ['width', 'height'] as const) {
    if (!(key in value)) continue;
    const at = join(path, key);
    withValueHint(out, key, value[key], at, () => checkExpr(value[key], at, check, out));
  }
  for (const [min, max] of SIZE_LIMIT_AXES) {
    if (min in value) checkExpr(value[min], join(path, min), checkNonNegative, out);
    if (max in value) checkExpr(value[max], join(path, max), checkNonNegative, out);
    const lo = value[min];
    const hi = value[max];
    if (isFiniteNumber(lo) && isFiniteNumber(hi) && lo > hi)
      add(out, join(path, min), `cannot be greater than ${max}`);
  }
}

function checkAnchors(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(
    value,
    ['left', 'right', 'start', 'end', 'top', 'bottom', 'centerX', 'centerY'],
    path,
    out,
  );
  for (const key of ['left', 'right', 'start', 'end', 'top', 'bottom']) {
    if (key in value) checkExpr(value[key], join(path, key), checkNumber, out);
  }
  if ('start' in value && 'left' in value)
    add(out, join(path, 'start'), 'does not combine with left');
  if ('end' in value && 'right' in value)
    add(out, join(path, 'end'), 'does not combine with right');
  for (const key of ['centerX', 'centerY']) {
    if (key in value) checkBoolExpr(value[key], join(path, key), out);
  }
}

/** `stroke.sides`: a non-empty list of sides, without repetition. */
const checkSides: Check = (v, p, out) => {
  if (!Array.isArray(v)) return add(out, p, 'expected a list of sides');
  if (v.length === 0) return add(out, p, 'expected at least one side');
  const seen = new Set<unknown>();
  v.forEach((side: unknown, i) => {
    const at = `${p}[${i}]`;
    oneOf(STROKE_SIDES)(side, at, out);
    if (seen.has(side)) add(out, at, `repeated side: ${String(side)}`);
    seen.add(side);
  });
};

/** `stroke.dash`: a list of numbers ≥ 0, each item a literal or a number `$token`. */
const checkDash: Check = (v, p, out) => {
  if (!Array.isArray(v)) return add(out, p, 'expected a list of numbers');
  v.forEach((n: unknown, i) =>
    checkLiteralOrToken(n, `${p}[${i}]`, checkNonNegative, out),
  );
};

/** The v4 keys of the stroke (`cap`, `join`, `sides`, `offset`); `sides` only in `frame` and `rect`, `offset` also in `ellipse`. */
function checkStrokeV4(
  value: Rec,
  path: string,
  nodeType: string | undefined,
  out: Ctx,
): void {
  if ('cap' in value)
    checkExpr(value.cap, join(path, 'cap'), oneOf(['butt', 'round', 'square']), out);
  if ('join' in value)
    checkExpr(value.join, join(path, 'join'), oneOf(['miter', 'round', 'bevel']), out);
  if ('scale' in value) checkBoolean(value.scale, join(path, 'scale'), out);
  if ('offset' in value) checkOffset(value.offset, join(path, 'offset'), nodeType, out);
  if ('cornerRadius' in value) checkStrokeRadius(value, path, nodeType, out);
  if (!('sides' in value)) return;
  const at = join(path, 'sides');
  if (nodeType !== undefined && nodeType !== 'frame' && nodeType !== 'rect')
    add(out, at, `only valid in frame and rect (this is ${nodeType})`);
  else checkExpr(value.sides, at, checkSides, out);
}

/** `stroke.cornerRadius`: like the node's `cornerRadius`, only in `frame` and `rect`. */
function checkStrokeRadius(
  stroke: Rec,
  path: string,
  nodeType: string | undefined,
  out: Ctx,
): void {
  const at = join(path, 'cornerRadius');
  if (nodeType !== undefined && nodeType !== 'frame' && nodeType !== 'rect')
    add(out, at, `only valid in frame and rect (this is ${nodeType})`);
  else checkExpr(stroke.cornerRadius, at, checkCornerRadius, out);
}

/** `stroke.offset`: px ≥ 0 (literal or a number `$token`), only in `frame`, `rect` and `ellipse`. */
function checkOffset(
  value: unknown,
  path: string,
  nodeType: string | undefined,
  out: Ctx,
): void {
  if (nodeType !== undefined && !['frame', 'rect', 'ellipse'].includes(nodeType))
    add(out, path, `only valid in frame, rect and ellipse (this is ${nodeType})`);
  else checkLiteralOrToken(value, path, checkNonNegative, out);
}

function checkStroke(value: unknown, path: string, out: Ctx, nodeType?: string): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(
    value,
    [
      'color',
      'width',
      'align',
      'dash',
      'cap',
      'join',
      'sides',
      'scale',
      'offset',
      'gap',
      'cornerRadius',
    ],
    path,
    out,
    'stroke',
  );
  if (!('color' in value)) add(out, join(path, 'color'), 'required field');
  else checkExpr(value.color, join(path, 'color'), checkColor, out);
  if ('width' in value)
    checkExpr(value.width, join(path, 'width'), checkNonNegative, out);
  if ('align' in value)
    oneOf(['inside', 'center', 'outside'])(value.align, join(path, 'align'), out);
  if ('dash' in value) checkExpr(value.dash, join(path, 'dash'), checkDash, out);
  checkStrokeV4(value, path, nodeType, out);
  if ('gap' in value) checkGap(value, join(path, 'gap'), nodeType, out);
}

/** `stroke.gap`: `{ node, padding? }`, only in `frame` and `rect` and never together with `sides`. */
function checkGap(
  stroke: Rec,
  path: string,
  nodeType: string | undefined,
  out: Ctx,
): void {
  const value = stroke.gap;
  if (nodeType !== undefined && nodeType !== 'frame' && nodeType !== 'rect')
    return add(out, path, `only valid in frame and rect (this is ${nodeType})`);
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(value, ['node', 'padding'], path, out);
  if ('sides' in stroke) add(out, path, 'gap is not valid with sides');
  if (!('node' in value)) add(out, join(path, 'node'), 'required field');
  else checkString(value.node, join(path, 'node'), out);
  if ('padding' in value)
    checkExpr(value.padding, join(path, 'padding'), checkNumber, out);
}

/**
 * The `$token` of a `font` or of a shadow: the name of a composite whose fields give the keys the
 * object leaves out. Collected as a whole-composite reference, for the library to check.
 */
function checkWholeToken(value: Rec, path: string, whole: WholeObject, out: Ctx): void {
  const at = join(path, '$token');
  const name = value.$token;
  if (typeof name !== 'string' || !TOKEN_NAME_PATTERN.test(name))
    return add(out, at, 'expected a token name ([a-z0-9][a-z0-9-]*)');
  out.refs?.push({ path: at, name, kind: 'number', anyKind: true, whole });
}

/** A shadow (object): `color`, `x`, `y`, `blur` and `spread`; or `$token` (a composite) with the keys that win. */
function checkShadowItem(
  value: unknown,
  path: string,
  out: Ctx,
  nodeType?: string,
): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(
    value,
    ['$token', 'color', 'x', 'y', 'blur', 'spread', 'inner'],
    path,
    out,
    'shadow',
  );
  if ('$token' in value) checkWholeToken(value, path, 'shadow', out);
  else if (!('color' in value)) add(out, join(path, 'color'), 'required field');
  if ('color' in value) checkExpr(value.color, join(path, 'color'), checkColor, out);
  if ('x' in value) checkExpr(value.x, join(path, 'x'), checkNumber, out);
  if ('y' in value) checkExpr(value.y, join(path, 'y'), checkNumber, out);
  if ('blur' in value) checkExpr(value.blur, join(path, 'blur'), checkNonNegative, out);
  if ('spread' in value) checkExpr(value.spread, join(path, 'spread'), checkNumber, out);
  if ('inner' in value) checkInner(value.inner, join(path, 'inner'), nodeType, out);
}

/** `shadow.inner`: a literal boolean, `true` only on frame, rect, ellipse, path and icon (v4). */
function checkInner(
  value: unknown,
  path: string,
  nodeType: string | undefined,
  out: Ctx,
): void {
  if (typeof value !== 'boolean') return add(out, path, 'expected true or false');
  if (value && nodeType !== undefined && !INNER_SHADOW_TYPES.includes(nodeType))
    add(out, path, 'only valid on frame, rect, ellipse, path and icon');
}

const INNER_SHADOW_TYPES: readonly string[] = [
  'frame',
  'rect',
  'ellipse',
  'path',
  'icon',
];

/** `shadow`: one shadow or, in v4, a list of 1 to 4 (the version is checked separately). */
function checkShadow(value: unknown, path: string, out: Ctx, nodeType?: string): void {
  if (!Array.isArray(value)) return checkShadowItem(value, path, out, nodeType);
  if (value.length < 1 || value.length > MAX_SHADOWS)
    return add(out, path, `expected 1 to ${MAX_SHADOWS} shadows`);
  value.forEach((item: unknown, i) =>
    checkShadowItem(item, `${path}[${i}]`, out, nodeType),
  );
}

/** `font.maxLines`: an integer greater than or equal to 1. */
const checkPositiveInteger = tokenCheck('number', (v, p, out) => {
  if (!Number.isInteger(v) || (v as number) < 1)
    add(out, p, 'expected an integer greater than or equal to 1');
});

/** `font.letterSpacing`: px (a number) or a percentage of the size (`"2%"`, `"-1.5%"`, v4). */
const SIGNED_PERCENT_PATTERN = /^-?\d+(\.\d+)?%$/;
const checkLetterSpacing = tokenCheck('number', (v, p, out) => {
  if (isFiniteNumber(v)) return;
  if (typeof v === 'string' && SIGNED_PERCENT_PATTERN.test(v)) return;
  add(out, p, 'expected a number or a percentage ("2%")');
});

function checkFont(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  const specs: Record<string, Check> = {
    family: checkFamily,
    size: checkNumber,
    weight: checkWeight,
    italic: checkBoolean,
    lineHeight: checkNumber,
    letterSpacing: checkLetterSpacing,
    align: oneOf(['left', 'center', 'right', 'justify', 'start', 'end']),
    verticalAlign: oneOf(['top', 'middle', 'bottom', 'cap-middle']),
    decoration: oneOf(['none', 'underline', 'line-through']),
    decorationStyle: oneOf(['solid', 'dotted', 'dashed']),
    wrap: oneOf(['word', 'none']),
    ellipsis: checkBoolean,
    maxLines: checkPositiveInteger,
    fit: oneOf(['none', 'shrink']),
  };
  checkKeys(value, ['$token', 'fitSizes', ...Object.keys(specs)], path, out, 'font');
  if ('$token' in value) checkWholeToken(value, path, 'font', out);
  for (const [key, check] of Object.entries(specs)) {
    if (!(key in value)) continue;
    if (key === 'italic' || key === 'ellipsis')
      checkBoolExpr(value[key], join(path, key), out);
    else checkExpr(value[key], join(path, key), check, out);
  }
  checkFitSizes(value, path, out);
}

/** The most sizes `font.fitSizes` may list. */
const MAX_FIT_SIZES = 8;

/**
 * `font.fitSizes` (v4): a list of 1 to 8 sizes, each a number greater than 0 or a number
 * expression; the literal ones go from the largest to the smallest. A literal `fit: "shrink"`
 * requires the list.
 */
function checkFitSizes(font: Rec, path: string, out: Ctx): void {
  const at = join(path, 'fitSizes');
  if (!('fitSizes' in font)) {
    if (font.fit === 'shrink') add(out, at, 'required with fit "shrink"');
    return;
  }
  const list = font.fitSizes;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_FIT_SIZES)
    return add(out, at, `expected a list of 1 to ${MAX_FIT_SIZES} sizes`);
  list.forEach((item: unknown, i) =>
    checkExpr(item, `${at}[${i}]`, checkPositiveNumber, out),
  );
  const rises = list.some((size: unknown, i) => {
    const before: unknown = list[i - 1];
    return typeof size === 'number' && typeof before === 'number' && size >= before;
  });
  if (rises) add(out, at, 'expected sizes from the largest to the smallest');
  const size = font.size;
  const first: unknown = list[0];
  if (typeof size === 'number' && typeof first === 'number' && first >= size)
    add(out, at, `the first size must be smaller than font.size (${size})`);
}

/** A literal `font.fit: "shrink"` on a node with `runs`: the rich text keeps its size (v4). */
function checkFitWithRuns(node: Rec, path: string, out: Ctx): void {
  const font = node.font;
  if (isRecord(font) && font.fit === 'shrink')
    add(out, join(join(path, 'font'), 'fit'), 'does not combine with runs');
}

/**
 * The items of a `padding` list: a number ≥ 0 or (v4) a number expression. The literal items
 * are checked by the caller; an expression item is checked here, at the item's path.
 */
function checkPaddingItems(list: readonly unknown[], path: string, out: Ctx): boolean {
  const ok = (n: unknown): boolean => isFiniteNumber(n) && n >= 0;
  if (!list.every((n) => ok(n) || isExprObject(n))) return false;
  list.forEach((item, i) => {
    if (isExprObject(item)) checkExpr(item, `${path}[${i}]`, checkNonNegative, out);
  });
  return true;
}

const checkPadding = tokenCheck('number', (value, path, out) => {
  if (isFiniteNumber(value) && value >= 0) return;
  if (
    Array.isArray(value) &&
    (value.length === 2 || value.length === 4) &&
    checkPaddingItems(value, path, out)
  )
    return;
  add(
    out,
    path,
    'expected a number, a list of 2 or a list of 4 numbers (greater than or equal to 0)',
  );
});

const LAYOUT_TYPE_EXPECTED = 'expected "none", "row", "column" or "grid"';

const checkLayoutType: Check = (v, p, out) => {
  if (v !== 'none' && v !== 'row' && v !== 'column' && v !== 'grid')
    add(out, p, LAYOUT_TYPE_EXPECTED);
};

/** The four line-wrapping keys (v4), in the `layout` of a frame or slot and in the `repeat` itself. */
const WRAP_KEYS = ['wrap', 'lineGap', 'maxPerLine', 'maxLines'];

/** The four grid tracks (v4): exactly one is valid in a literal `grid` layout. */
const GRID_TRACK_KEYS = [
  'columns',
  'minColumnWidth',
  'columnWidth',
  'rows',
  'minRowHeight',
  'rowHeight',
];

/** The grid keys of `formatVersion` 5 that are not tracks (`justifyTracks`, `reverseLines`): `grid` only. */
const GRID_V5_KEYS = ['justifyTracks', 'reverseLines'];

/** Every layout key that only exists from `formatVersion` 5 (decision 23 of #5491). */
const LAYOUT_V5_KEYS = [
  'columnWidth',
  'rowHeight',
  'justifyTracks',
  'alignLines',
  'reverseLines',
];

/** What line wrapping has and the grid does not (`lineGap` is valid in the grid, without `wrap`). */
const GRID_REJECTED_WRAP_KEYS = WRAP_KEYS.filter((key) => key !== 'lineGap');

const GRID_TRACKS_MESSAGE =
  'layout: give exactly one of columns, minColumnWidth, columnWidth, rows, minRowHeight and rowHeight';

/** `minColumnWidth`/`minRowHeight`: a number greater than 0. */
const checkPositiveNumber = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v) || v <= 0) add(out, p, 'expected a number greater than 0');
});

/** `wrap` (`none`, `wrap` or `wrap-reverse`), `lineGap`, `maxPerLine` and `maxLines`; the last three are only valid with `wrap`. */
function checkWrapKeys(value: Rec, path: string, out: Ctx): void {
  if ('wrap' in value)
    checkExpr(value.wrap, join(path, 'wrap'), oneOf(LAYOUT_WRAPS), out);
  const wrapped = 'wrap' in value && value.wrap !== 'none';
  const checks: Record<string, Check> = {
    lineGap: checkNonNegative,
    maxPerLine: checkPositiveInteger,
    maxLines: checkPositiveInteger,
  };
  for (const [key, check] of Object.entries(checks)) {
    if (!(key in value)) continue;
    checkExpr(value[key], join(path, key), check, out);
    if (!wrapped) add(out, join(path, key), 'only valid with wrap');
  }
}

/** `itemSize`: `"fill"` or a number of px (≥ 0), literal or by expression. */
const checkItemSizeValue = tokenCheck('number', (v, p, out) => {
  if (v === 'fill') return;
  if (!isFiniteNumber(v) || v < 0)
    add(out, p, 'expected "fill" or a number greater than or equal to 0');
});

/** Whether the literal layout wraps its lines (`wrap` or `wrap-reverse`; an expression counts as possible). */
const wrapsLines = (value: Rec): boolean => 'wrap' in value && value.wrap !== 'none';

/**
 * `layout.itemSize` (v4, decision 26 of #5128): only on a `row`/`column` slot, and not with `wrap`; elsewhere it is
 * refused at its own path with the reason.
 */
function checkItemSize(value: Rec, path: string, out: Ctx, onSlot: boolean): void {
  if (!('itemSize' in value)) return;
  const at = join(path, 'itemSize');
  if (value.type === 'none' || value.type === 'grid')
    return add(out, at, 'itemSize needs a row or column layout');
  if (!onSlot) return add(out, at, 'itemSize is only valid on a slot');
  if (wrapsLines(value)) return add(out, at, 'itemSize is not allowed with wrap');
  checkExpr(value.itemSize, at, checkItemSizeValue, out);
}

/**
 * `layout.scroll` (v4, decision 23 of #5441): a literal boolean or a boolean expression (v8, checked by
 * `scrollConditionVersionIssues`), only on a `row`/`column`/`grid` slot; elsewhere it is refused at its own path with
 * the reason.
 */
function checkScroll(value: Rec, path: string, out: Ctx, onSlot: boolean): void {
  if (!('scroll' in value)) return;
  const at = join(path, 'scroll');
  if (!onSlot) return add(out, at, 'scroll is only valid on a slot');
  if (value.type === 'none')
    return value.scroll === false
      ? undefined
      : add(out, at, 'scroll needs a row, column or grid layout');
  if (isExprObject(value.scroll)) return checkBoolExpr(value.scroll, at, out);
  if (typeof value.scroll !== 'boolean') add(out, at, 'expected true or false');
}

/** The keys of a `row`/`column` layout (or of `type` by expression), in v4 also by expression. */
function checkLayoutFlow(value: Rec, path: string, out: Ctx): void {
  checkKeys(
    value,
    [
      'type',
      'gap',
      'padding',
      'align',
      'justify',
      'reverse',
      'itemSize',
      'scroll',
      'alignLines',
      ...WRAP_KEYS,
      ...GRID_TRACK_KEYS,
      ...GRID_V5_KEYS,
    ],
    path,
    out,
    'layout',
  );
  checkWrapKeys(value, path, out);
  checkAlignLines(value, path, out);
  if (isExprObject(value.type)) {
    checkTrackKeys(value, path, out);
    checkGridV5Keys(value, path, out);
  } else
    for (const key of [...GRID_TRACK_KEYS, ...GRID_V5_KEYS])
      if (key in value) add(out, join(path, key), 'only valid in a grid layout');
  if ('gap' in value) checkExpr(value.gap, join(path, 'gap'), checkFlowGap, out);
  if ('padding' in value)
    checkExpr(value.padding, join(path, 'padding'), checkPadding, out);
  checkLayoutChoice(
    value,
    'align',
    ['start', 'center', 'end', 'stretch', 'baseline'],
    path,
    out,
  );
  checkLayoutChoice(value, 'justify', LAYOUT_JUSTIFIES, path, out);
  if ('reverse' in value) checkBoolExpr(value.reverse, join(path, 'reverse'), out);
}

/** A `none` layout: only `type`, `align` and `justify` (start, center, end or stretch; v4). */
function checkNoneLayout(value: Rec, path: string, out: Ctx): void {
  checkKeys(
    value,
    ['type', 'align', 'justify', 'itemSize', 'scroll'],
    path,
    out,
    'layout',
  );
  checkItemSize(value, path, out, true);
  checkScroll(value, path, out, true);
  checkLayoutChoice(value, 'align', NONE_ALIGNS, path, out);
  checkLayoutChoice(value, 'justify', NONE_JUSTIFIES, path, out);
}

const TRACK_ITEM_EXPECTED = 'expected a number ≥ 0, "<n>fr" or "hug"';

/**
 * `columns`/`rows` (v4): an integer ≥ 1 or a list of 1 to 24 tracks (px, `"<n>fr"` or `"hug"`);
 * an item outside the set is an error at its own path. The checks of the tokens do not apply
 * (a `$token` still gives the integer).
 */
const checkTrackCount = tokenCheck('number', (v, p, out) => {
  if (!Array.isArray(v)) {
    if (!Number.isInteger(v) || (v as number) < 1)
      add(out, p, 'expected an integer greater than or equal to 1 or a list of tracks');
    return;
  }
  if (v.length < 1 || v.length > MAX_TRACKS) add(out, p, 'expected 1 to 24 tracks');
  v.forEach((item: unknown, i) => {
    if (parseTrack(item) === undefined) add(out, `${p}[${i}]`, TRACK_ITEM_EXPECTED);
  });
});

/** `alignLines` (v5): one of the six `justify` values, only with `wrap`. */
function checkAlignLines(value: Rec, path: string, out: Ctx): void {
  if (!('alignLines' in value)) return;
  checkLayoutChoice(value, 'alignLines', LAYOUT_JUSTIFIES, path, out);
  if (!('wrap' in value) || value.wrap === 'none')
    add(out, join(path, 'alignLines'), 'only valid with wrap');
}

/** `justifyTracks` (one of the six `justify` values) and `reverseLines` (boolean), of a grid layout (v5). */
function checkGridV5Keys(value: Rec, path: string, out: Ctx): void {
  checkLayoutChoice(value, 'justifyTracks', LAYOUT_JUSTIFIES, path, out);
  if ('reverseLines' in value)
    checkBoolExpr(value.reverseLines, join(path, 'reverseLines'), out);
}

/** The values of the track keys present: `columns`/`rows` integers or lists, `min*` numbers greater than 0. */
function checkTrackKeys(value: Rec, path: string, out: Ctx): void {
  for (const key of GRID_TRACK_KEYS) {
    if (!(key in value)) continue;
    const count = key === 'columns' || key === 'rows';
    checkExpr(
      value[key],
      join(path, key),
      count ? checkTrackCount : checkPositiveNumber,
      out,
    );
  }
}

/**
 * Exactly one track key; or several, when all are expressions and of the same orientation
 * (`columns` with `minColumnWidth`, or `rows` with `minRowHeight`): a field chooses which one has
 * a value, `columns` for the `Fixed` and `minColumnWidth` for the `Adaptive`.
 */
function trackKeysAreValid(value: Rec): boolean {
  const keys = GRID_TRACK_KEYS.filter((key) => key in value);
  if (keys.length === 1) return true;
  const sameOrientation =
    keys.every((key) => ['columns', 'minColumnWidth', 'columnWidth'].includes(key)) ||
    keys.every((key) => ['rows', 'minRowHeight', 'rowHeight'].includes(key));
  return keys.length > 1 && sameOrientation && keys.every((k) => isExprObject(value[k]));
}

/** A literal `grid` layout: one track, `gap`, `lineGap`, `padding`, `reverse` and `align`/`justify` in the cell. */
function checkGridLayout(value: Rec, path: string, out: Ctx, onSlot: boolean): void {
  checkKeys(
    value,
    [
      'type',
      'gap',
      'padding',
      'align',
      'justify',
      'reverse',
      'lineGap',
      'itemSize',
      'scroll',
      ...GRID_TRACK_KEYS,
      ...GRID_V5_KEYS,
      ...GRID_REJECTED_WRAP_KEYS,
    ],
    path,
    out,
    'layout',
  );
  checkItemSize(value, path, out, true);
  // A literal on a frame or `repeat` grid was accepted before SC1 (and is ignored); a condition never was.
  checkScroll(value, path, out, onSlot || !isExprObject(value.scroll));
  for (const key of GRID_REJECTED_WRAP_KEYS)
    if (key in value) add(out, join(path, key), 'not valid in a grid layout');
  if (!trackKeysAreValid(value)) add(out, path, GRID_TRACKS_MESSAGE);
  checkTrackKeys(value, path, out);
  checkGridV5Keys(value, path, out);
  for (const key of ['gap', 'lineGap'])
    if (key in value) checkExpr(value[key], join(path, key), checkNonNegative, out);
  if ('padding' in value)
    checkExpr(value.padding, join(path, 'padding'), checkPadding, out);
  checkLayoutChoice(value, 'align', NONE_ALIGNS, path, out);
  checkLayoutChoice(value, 'justify', NONE_JUSTIFIES, path, out);
  if ('reverse' in value) checkBoolExpr(value.reverse, join(path, 'reverse'), out);
}

function checkLayout(value: unknown, path: string, out: Ctx, onSlot = false): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  if (value.type === 'none') return checkNoneLayout(value, path, out);
  if (value.type === 'grid') return checkGridLayout(value, path, out, onSlot);
  if (value.type === 'column' && value.align === 'baseline')
    add(out, join(path, 'align'), 'baseline is only valid in row');
  const at = join(path, 'type');
  if (isExprObject(value.type)) checkExpr(value.type, at, checkLayoutType, out);
  else if (value.type !== 'row' && value.type !== 'column')
    return withValueHint(out, 'layout.type', value.type, at, () =>
      add(out, at, LAYOUT_TYPE_EXPECTED),
    );
  checkLayoutFlow(value, path, out);
  checkItemSize(value, path, out, onSlot);
  checkScroll(value, path, out, onSlot);
}

function checkViewBox(value: unknown, path: string, out: Ctx): void {
  const ok = (n: unknown): boolean => isFiniteNumber(n) && n > 0;
  if (!Array.isArray(value) || value.length !== 2 || !value.every(ok))
    add(out, path, 'expected [width, height] with positive numbers');
}

/** Keys of a frame's `clipPath`. */
const CLIP_PATH_KEYS = ['d', 'viewBox', 'fillRule', 'mirror'];

/** `clipPath` of a frame (v4): `d` and `viewBox` required, `fillRule` a literal, `mirror` a boolean or an expression. */
function checkClipPath(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  for (const key of Object.keys(value))
    if (!CLIP_PATH_KEYS.includes(key)) add(out, join(path, key), `unknown key: ${key}`);
  if (!('d' in value)) add(out, join(path, 'd'), 'required field');
  else checkExpr(value.d, join(path, 'd'), checkString, out);
  if (!('viewBox' in value)) add(out, join(path, 'viewBox'), 'required field');
  else checkViewBox(value.viewBox, join(path, 'viewBox'), out);
  if ('fillRule' in value)
    oneOf(['nonzero', 'evenodd'])(value.fillRule, join(path, 'fillRule'), out);
  if ('mirror' in value) checkBoolExpr(value.mirror, join(path, 'mirror'), out);
}

/** Keys of a rich-text run (`runs[i]`). */
const RUN_KEYS = [
  'text',
  'weight',
  'italic',
  'color',
  'decoration',
  'decorationStyle',
  'family',
  'size',
  'background',
  'radius',
  'padding',
  'baselineShift',
];

/** `runs[i].padding`: a number (both axes) or `[vertical, horizontal]`, non-negative. */
const checkRunPadding = tokenCheck('number', (v, p, out) => {
  if (isFiniteNumber(v) && v >= 0) return;
  if (Array.isArray(v) && v.length === 2 && checkPaddingItems(v, p, out)) return;
  add(
    out,
    p,
    'expected a number or a list [vertical, horizontal] of numbers (greater than or equal to 0)',
  );
});

/** `runs[i].baselineShift`: px (a number) or a signed percentage of the run's size (`"33%"`, v4). */
const checkBaselineShift = tokenCheck('number', (v, p, out) => {
  if (isFiniteNumber(v)) return;
  if (typeof v === 'string' && SIGNED_PERCENT_PATTERN.test(v)) return;
  add(out, p, 'expected a number or a percentage ("33%")');
});

/** Keys of an icon run (`runs[i]` with `icon`). */
const ICON_RUN_KEYS = ['icon', 'color', 'size', 'baselineShift'];

/** An icon run: `icon` (text or expression), `color`, `size` and `baselineShift`; no other run key. */
function checkIconRun(value: Rec, path: string, out: Ctx): void {
  if ('text' in value)
    return add(out, path, 'text and icon together: use one or the other');
  checkKeys(value, ICON_RUN_KEYS, path, out);
  const specs: Record<string, Check> = {
    icon: checkString,
    color: checkColor,
    size: checkNumber,
    baselineShift: checkBaselineShift,
  };
  for (const [key, check] of Object.entries(specs))
    if (key in value) checkExpr(value[key], join(path, key), check, out);
}

/** A `runs` run: `text` required and the style, each key with a literal or expression; or an icon run. */
function checkRun(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object (run)');
  if (isMarkupItem(value)) return add(out, path, MARKUP_NOT_A_RUN);
  if ('icon' in value) return checkIconRun(value, path, out);
  checkKeys(value, RUN_KEYS, path, out);
  if ('text' in value) checkExpr(value.text, join(path, 'text'), checkTextOrNumber, out);
  else add(out, join(path, 'text'), 'required field');
  checkRunStyleValues(value, path, out);
}

/** The style keys of a run (or of a `markdown` style object), each a literal or an expression. */
function checkRunStyleValues(value: Rec, path: string, out: Ctx): void {
  const specs: Record<string, Check> = {
    weight: checkWeight,
    color: checkColor,
    decoration: oneOf(['none', 'underline', 'line-through']),
    decorationStyle: oneOf(['solid', 'dotted', 'dashed']),
    family: checkFamily,
    size: checkNumber,
    background: checkColor,
    radius: checkNonNegative,
    padding: checkRunPadding,
    baselineShift: checkBaselineShift,
  };
  for (const [key, check] of Object.entries(specs))
    if (key in value) checkExpr(value[key], join(path, key), check, out);
  if ('italic' in value) checkBoolExpr(value.italic, join(path, 'italic'), out);
}

/** The keys of a style object of a `markdown` item: every text-run key but `text`. */
const MARKDOWN_STYLE_OBJECT_KEYS = RUN_KEYS.filter((key) => key !== 'text');

/** A style object of a `markdown` item (`strong`, `em`, `code`, `link`): text-run keys only, each a literal or an expression. */
function checkMarkdownStyle(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(value, MARKDOWN_STYLE_OBJECT_KEYS, path, out);
  checkRunStyleValues(value, path, out);
}

/**
 * The problems of an inline format tag's `style` (specialization root `inlineFormats`, delivery #4300 phase B1): the
 * same keys and value checks as a `markdown` style object, so no second copy of the run rules. Paths are relative to
 * `path`.
 */
export function inlineTagStyleIssues(value: unknown, path: string): ComponentIssue[] {
  const out: Ctx = { issues: [], refs: null };
  checkMarkdownStyle(value, path, out);
  return out.issues;
}

/** The problems of an inline format tag's `icon` (an icon run: `icon` required, `color`, `size`, `baselineShift`). */
export function inlineTagIconIssues(value: unknown, path: string): ComponentIssue[] {
  const out: Ctx = { issues: [], refs: null };
  if (!isRecord(value)) add(out, path, 'expected an object');
  else {
    checkIconRun(value, path, out);
    if (!('icon' in value)) add(out, join(path, 'icon'), 'required field');
  }
  return out.issues;
}

/** The problems of an inline format tag's `before` or `after`: a text expression (a number becomes text). */
export function inlineTagTextIssues(value: unknown, path: string): ComponentIssue[] {
  const out: Ctx = { issues: [], refs: null };
  checkExpr(value, path, checkTextOrNumber, out);
  return out.issues;
}

/** A `markdown` run item (v4): `markdown` (a text expression, required) and the four optional style objects. */
function checkMarkdownItem(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['markdown', ...MARKDOWN_STYLE_KEYS], path, out);
  checkExpr(value.markdown, join(path, 'markdown'), checkTextOrNumber, out);
  for (const key of MARKDOWN_STYLE_KEYS)
    if (key in value) checkMarkdownStyle(value[key], join(path, key), out);
}

const MARKUP_NOT_A_RUN = 'markup is not a run: use it in runs';

/** The id of an inline format: lowercase letters, digits and hyphens, as `inlineFormats[].id` declares it. */
const INLINE_FORMAT_ID = /^[a-z0-9][a-z0-9-]*$/;

/** A `markup` run item (v4): `markup` (a text expression) and `format` (a literal id of an inline format), both required. */
function checkMarkupItem(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['markup', 'format'], path, out);
  checkExpr(value.markup, join(path, 'markup'), checkTextOrNumber, out);
  const at = join(path, 'format');
  if (!('format' in value)) add(out, at, 'required field');
  else if (typeof value.format !== 'string' || !INLINE_FORMAT_ID.test(value.format))
    add(out, at, 'expected the literal id of an inline format');
}

/** A result of a branching runs table `template`: a run; a nested `$switch` or `$if` is not one. */
function checkRunsBranch(value: unknown, path: string, out: Ctx): void {
  if (isBranchingTemplate(value)) return add(out, path, 'expected an object (run)');
  checkRun(value, path, out);
}

/** A branching runs table `template` with `$switch`: the field key, the cases and the `default`, each result a run. */
function checkRunsSwitch(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['$switch', 'cases', 'default'], path, out);
  checkFieldKey(value.$switch, join(path, '$switch'), out);
  const cases = join(path, 'cases');
  if (!isRecord(value.cases)) add(out, cases, 'expected an object of cases');
  else
    for (const [key, run] of Object.entries(value.cases))
      checkRunsBranch(run, join(cases, key), out);
  if ('default' in value) checkRunsBranch(value.default, join(path, 'default'), out);
}

/** A branching runs table `template` with `$if`: the condition, `then` and `else`, each result a run. */
function checkRunsIf(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['$if', 'then', 'else'], path, out);
  checkCondition(value.$if, join(path, '$if'), out);
  if (!('then' in value)) add(out, join(path, 'then'), 'required field');
  else checkRunsBranch(value.then, join(path, 'then'), out);
  if ('else' in value) checkRunsBranch(value.else, join(path, 'else'), out);
}

/** The `template` of a runs table: ONE run, or a `$switch` / `$if` whose results are runs (one level). */
function checkRunsTemplate(value: unknown, path: string, out: Ctx): void {
  if (!isBranchingTemplate(value)) return checkRun(value, path, out);
  if ('$switch' in value && '$if' in value)
    return add(out, path, 'expression with more than one operator: $switch, $if');
  if ('$switch' in value) return checkRunsSwitch(value, path, out);
  checkRunsIf(value, path, out);
}

/** A runs table item (v4): `{ field, template }`, `field` the key of a `table` field and `template` ONE run, or a `$switch` / `$if` of runs. */
function checkRunsTable(value: Rec, path: string, out: Ctx): void {
  checkKeys(value, ['field', 'template'], path, out);
  if ('field' in value) checkString(value.field, join(path, 'field'), out);
  else add(out, join(path, 'field'), 'required field');
  if ('template' in value) checkRunsTemplate(value.template, join(path, 'template'), out);
  else add(out, join(path, 'template'), 'required field');
}

function checkRuns(value: unknown, path: string, out: Ctx): void {
  if (!Array.isArray(value) || value.length === 0)
    return add(out, path, 'expected a non-empty list of runs');
  value.forEach((item: unknown, i) => {
    const at = `${path}[${i}]`;
    if (isMarkdownItem(item)) checkMarkdownItem(item as unknown as Rec, at, out);
    else if (isMarkupItem(item)) checkMarkupItem(item as unknown as Rec, at, out);
    else if (isRunsTable(item)) checkRunsTable(item as unknown as Rec, at, out);
    else checkRun(item, at, out);
  });
}

/** `text` node: `text` or `runs` (one of the two), plus `font` and `color`. */
function checkTextNode(value: Rec, path: string, out: Ctx): void {
  const hasText = 'text' in value;
  const hasRuns = 'runs' in value;
  if (hasText && hasRuns) add(out, path, 'text and runs together: use one or the other');
  else if (!hasText && !hasRuns) add(out, join(path, 'text'), 'required field');
  if (hasText) checkExpr(value.text, join(path, 'text'), checkTextOrNumber, out);
  if (hasRuns) {
    checkRuns(value.runs, join(path, 'runs'), out);
    checkFitWithRuns(value, path, out);
  }
  if ('font' in value) checkFont(value.font, join(path, 'font'), out);
  if ('color' in value) checkExpr(value.color, join(path, 'color'), checkColor, out);
  if ('baselinePadding' in value)
    checkBaselinePadding(value, join(path, 'baselinePadding'), out);
}

/** `baselinePadding`: `top` and `bottom` in px ≥ 0; `top` does not combine with a literal `font.verticalAlign`. */
function checkBaselinePadding(node: Rec, path: string, out: Ctx): void {
  const value = node.baselinePadding;
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(value, ['top', 'bottom'], path, out);
  for (const key of ['top', 'bottom'])
    if (key in value) checkExpr(value[key], join(path, key), checkNonNegative, out);
  const align = isRecord(node.font) ? node.font.verticalAlign : undefined;
  if ('top' in value && typeof align === 'string')
    add(out, join(path, 'top'), 'does not combine with verticalAlign');
}

/** Which frame contains the node: decides where `span` and `weight` are valid. */
type ParentKind = 'none' | 'row' | 'column' | 'grid' | 'unknown';

/** The layout type of a frame as a parent: absent is `none`; an expression or invalid layout, `unknown`. */
function layoutParent(layout: unknown): ParentKind {
  if (layout === undefined) return 'none';
  const type = isRecord(layout) ? layout.type : undefined;
  if (type === 'none' || type === 'row' || type === 'column' || type === 'grid')
    return type;
  return 'unknown';
}

/** The parent of a `repeat`'s `template`: its `layout` or, without it, the `direction` (default column). */
function repeatParent(repeat: Rec): ParentKind {
  if ('layout' in repeat) return layoutParent(repeat.layout);
  return repeat.direction === 'row' ? 'row' : 'column';
}

/** Only the frame and the slot (and the `repeat`, in v4) carry `layout`. */
function acceptsLayout(type: string): boolean {
  return type === 'slot' || type === 'repeat';
}

const WEIGHT_MESSAGE =
  'weight: only valid on a fill child on the main axis of a row or column';

const WEIGHT_FILL_MESSAGE = 'weightFill: only valid next to weight';

/** The literal `weight` is valid: `row`/`column` parent (or uncertain) and a `fill` child on the main axis. */
function weightApplies(value: Rec, type: string, parent: ParentKind): boolean {
  if (parent === 'unknown') return true;
  if (parent !== 'row' && parent !== 'column') return false;
  const size = value[parent === 'row' ? 'width' : 'height'];
  if (size === undefined) return type !== 'text';
  return size === 'fill' || isExprObject(size);
}

/** `span` (integer >= 1) and `weight` (number > 0), literal or expression; the literal is only valid where it has an effect. */
function checkSpanWeight(
  value: Rec,
  path: string,
  type: string,
  parent: ParentKind,
  out: Ctx,
): void {
  if ('span' in value) {
    const at = join(path, 'span');
    checkExpr(value.span, at, checkPositiveInteger, out);
    if (!isExprObject(value.span) && parent !== 'grid' && parent !== 'unknown')
      add(out, at, 'span: only valid on a child of a grid layout');
  }
  if ('weight' in value) {
    const at = join(path, 'weight');
    checkExpr(value.weight, at, checkPositiveNumber, out);
    if (!isExprObject(value.weight) && !weightApplies(value, type, parent))
      add(out, at, WEIGHT_MESSAGE);
  }
  if ('weightFill' in value) {
    const at = join(path, 'weightFill');
    checkBoolExpr(value.weightFill, at, out);
    if (!('weight' in value)) add(out, at, WEIGHT_FILL_MESSAGE);
  }
}

function checkNode(
  value: unknown,
  path: string,
  out: Ctx,
  parent: ParentKind = 'none',
): void {
  if (!isRecord(value)) return add(out, path, 'expected an object (node)');
  const type = value.type;
  if (typeof type !== 'string' || !(NODE_TYPES as readonly string[]).includes(type)) {
    add(
      out,
      join(path, 'type'),
      `unknown node type: ${JSON.stringify(type)} (expected ${NODE_TYPES.join(', ')})`,
    );
    return;
  }

  if (type === 'component') return checkComponentNode(value, path, out, parent);

  const extra: Record<string, readonly string[]> = {
    frame: [
      'clip',
      'clipPath',
      'layout',
      'children',
      'backdropBlur',
      'provide',
      'drawingMode',
    ],
    rect: ['backdropBlur'],
    ellipse: ['startAngle', 'sweepAngle'],
    text: ['text', 'runs', 'font', 'color', 'baselinePadding'],
    path: ['d', 'viewBox', 'fillRule', 'mirror'],
    polyline: [
      'field',
      'x',
      'y',
      'xMin',
      'xMax',
      'yMin',
      'yMax',
      'range',
      'curve',
      'mirror',
    ],
    slot: [
      'label',
      'layout',
      'clip',
      'provide',
      'provideTo',
      'id',
      'fallback',
      'childOverflow',
    ],
    repeat: [
      'field',
      'count',
      'columns',
      'tags',
      'layout',
      'direction',
      'gap',
      'distribute',
      'wrap',
      'lineGap',
      'maxPerLine',
      'maxLines',
      'template',
    ],
    image: ['src', 'fit'],
    icon: ['name', 'color', 'strokeWidth', 'mirror'],
    component: ['id', 'values', 'provide', 'drawingMode'],
  };
  const accepted = nodeKeys(type, extra);
  // children/layout on a node that is not a frame have their own message, instead of "unknown key"
  for (const key of ['children', 'layout']) {
    if (acceptsLayout(type) && key === 'layout') continue;
    if (type !== 'frame' && key in value)
      add(
        out,
        join(path, key),
        `only nodes of type frame accept ${key} (this is ${type})`,
      );
  }
  for (const key of Object.keys(value)) {
    if (acceptsLayout(type) && key === 'layout') continue;
    if (type !== 'frame' && (key === 'children' || key === 'layout')) continue;
    if (type === 'repeat' && REPEAT_REJECTED_KEYS.includes(key)) {
      add(
        out,
        join(path, key),
        `not valid in a repeat; the drawing belongs to the template (${key})`,
      );
      continue;
    }
    if (!isKnownKey(type, key, extra))
      addUnknownKey(out, path, key, 'node', type, accepted);
  }

  if ('name' in value && type !== 'icon')
    checkString(value.name, join(path, 'name'), out);
  if ('visible' in value) checkBoolExpr(value.visible, join(path, 'visible'), out);
  if ('opacity' in value) checkExpr(value.opacity, join(path, 'opacity'), checkUnit, out);
  if ('direction' in value && type !== 'repeat')
    checkDirection(value, path, 'direction', DIRECTIONS, out);
  if ('rotation' in value)
    checkExpr(value.rotation, join(path, 'rotation'), checkNumber, out);
  checkIntendedKeys(value, path, type, out);
  checkScaleFilter(value, path, out);
  checkBlendMode(value, path, out);
  checkIgnorePadding(value, path, out);
  checkOverlay(value, path, out);
  checkAction(value, path, out);
  checkBackdropBlur(value, path, out);
  checkNodeSizes(value, path, type, out);
  checkSpanWeight(value, path, type, parent, out);
  if ('anchors' in value) checkAnchors(value.anchors, join(path, 'anchors'), out);
  if ('fill' in value) checkExpr(value.fill, join(path, 'fill'), checkFill, out);
  if ('stroke' in value) checkStroke(value.stroke, join(path, 'stroke'), out, type);
  if ('shadow' in value) checkShadow(value.shadow, join(path, 'shadow'), out, type);
  if ('cornerRadius' in value && type !== 'polyline')
    checkExpr(value.cornerRadius, join(path, 'cornerRadius'), checkCornerRadius, out);

  switch (type) {
    case 'frame':
      checkFrameNode(value, path, out);
      return;
    case 'ellipse':
      for (const key of ['startAngle', 'sweepAngle'])
        if (key in value) checkExpr(value[key], join(path, key), checkNumber, out);
      return;
    case 'text':
      checkTextNode(value, path, out);
      return;
    case 'path':
      if (!('d' in value)) add(out, join(path, 'd'), 'required field');
      else checkExpr(value.d, join(path, 'd'), checkString, out);
      if (!('viewBox' in value)) add(out, join(path, 'viewBox'), 'required field');
      else checkViewBox(value.viewBox, join(path, 'viewBox'), out);
      if ('fillRule' in value)
        oneOf(['nonzero', 'evenodd'])(value.fillRule, join(path, 'fillRule'), out);
      if ('mirror' in value) checkBoolExpr(value.mirror, join(path, 'mirror'), out);
      return;
    case 'polyline':
      checkPolyline(value, path, out);
      return;
    case 'slot':
      if ('label' in value) checkExpr(value.label, join(path, 'label'), checkString, out);
      if ('layout' in value) checkLayout(value.layout, join(path, 'layout'), out, true);
      if ('clip' in value) checkBoolExpr(value.clip, join(path, 'clip'), out);
      if ('provide' in value) checkProvide(value.provide, join(path, 'provide'), out);
      checkProvideTo(value, path, out);
      if ('id' in value) checkSlotId(value.id, join(path, 'id'), out);
      if ('fallback' in value)
        checkFallback(
          value.fallback,
          join(path, 'fallback'),
          layoutParent(value.layout),
          out,
        );
      return;
    case 'repeat':
      checkRepeat(value, path, out);
      return;
    case 'image':
      checkImage(value, path, out);
      return;
    case 'icon':
      checkIconNode(value, path, out);
      return;
  }
}

/**
 * The keys that only a `frame` has: `clip`, `clipPath`, `layout`, `children`, `provide` (v4, the slot's
 * shape: it offers values to the inner drawing of every `component` node of the frame's subtree) and
 * `drawingMode` (v4, literal entries only).
 */
function checkFrameNode(value: Rec, path: string, out: Ctx): void {
  if ('clip' in value) checkBoolExpr(value.clip, join(path, 'clip'), out);
  if ('clipPath' in value) checkClipPath(value.clipPath, join(path, 'clipPath'), out);
  if ('layout' in value) checkLayout(value.layout, join(path, 'layout'), out);
  if ('provide' in value) checkProvide(value.provide, join(path, 'provide'), out);
  if ('drawingMode' in value)
    checkDrawingMode(value.drawingMode, join(path, 'drawingMode'), out, false);
  if ('children' in value) {
    const children = join(path, 'children');
    if (!Array.isArray(value.children)) add(out, children, 'expected a list of nodes');
    else
      value.children.forEach((c: unknown, i) =>
        checkNode(c, `${children}[${i}]`, out, layoutParent(value.layout)),
      );
  }
}

/** Keys of the base node that a `component` node does not have: the drawing is the inner component's. */
const COMPONENT_NODE_BASE_KEYS = BASE_KEYS.filter(
  (key) => !['fill', 'stroke', 'shadow', 'cornerRadius'].includes(key),
);

/**
 * `component` (formatVersion 4): a component of the same specialization drawn here. `id` (the
 * annotation type's id) required; `values` (inner field → expression of the OUTER scope) and
 * `provide` (like the slot's). It has no drawing of its own, so `fill`, `stroke`, `shadow`,
 * `cornerRadius`, `children`, `layout` and `clip` are unknown keys. What needs the inner type
 * (existence, fields, `table` and `ref`) is checked by the library.
 */
function checkComponentNode(
  value: Rec,
  path: string,
  out: Ctx,
  parent: ParentKind,
): void {
  checkKeys(
    value,
    [...COMPONENT_NODE_BASE_KEYS, 'id', 'values', 'provide', 'drawingMode'],
    path,
    out,
    'node',
  );
  checkComponentBase(value, path, out, parent);
  checkComponentId(value, path, out);
  if ('values' in value) checkComponentValues(value.values, join(path, 'values'), out);
  if ('provide' in value) checkProvide(value.provide, join(path, 'provide'), out);
  if ('drawingMode' in value)
    checkDrawingMode(value.drawingMode, join(path, 'drawingMode'), out, true);
}

/** Pattern of an axis or entry name of `drawingMode` (the one of the specialization's `tokens`). */
const DRAWING_MODE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const FRAME_DRAWING_MODE_LITERAL =
  'a frame pins a literal entry; choose the entry by a field on a component node';

/** An entry of a pin: a name, or (inside an expression) an empty result, `null` or `""`, that pins nothing. */
const checkEntryResult: Check = (value, path, out) => {
  if (value === null || value === '') return;
  checkEntryName(value, path, out);
};

function checkEntryName(value: unknown, path: string, out: Ctx): void {
  if (typeof value !== 'string' || !DRAWING_MODE_NAME_PATTERN.test(value))
    add(out, path, 'invalid entry name; use [a-z0-9][a-z0-9-]*');
}

/** One entry of `drawingMode`: a literal name, or (only on a `component` node) an expression. */
function checkDrawingModeEntry(
  entry: unknown,
  at: string,
  allowExpressions: boolean,
  out: Ctx,
): void {
  if (!isExprObject(entry)) return checkEntryName(entry, at, out);
  if (allowExpressions) checkExpr(entry, at, checkEntryResult, out);
  else add(out, at, FRAME_DRAWING_MODE_LITERAL);
}

/**
 * `drawingMode` of a `component` node or of a `frame` (v4, decisions 1 to 3 of #3438): an object of
 * axis names to entries. On a `component` node an entry may be an expression (whose shape is level 2's,
 * as with the `id`, with `null`/`""` pinning nothing); a `frame` only accepts literal entries.
 */
function checkDrawingMode(
  value: unknown,
  path: string,
  out: Ctx,
  allowExpressions: boolean,
): void {
  if (!isRecord(value) || isExprObject(value))
    return add(out, path, 'drawingMode: expected an object of axis names to entries');
  const axes = Object.entries(value);
  if (axes.length === 0) return add(out, path, 'drawingMode: expected at least one axis');
  for (const [axis, entry] of axes) {
    const at = join(path, axis);
    if (!DRAWING_MODE_NAME_PATTERN.test(axis))
      add(out, at, 'invalid axis name; use [a-z0-9][a-z0-9-]*');
    checkDrawingModeEntry(entry, at, allowExpressions, out);
  }
}

/** A type id, or (inside an `id` expression) an empty result: `null` or `""`. */
const checkTypeIdResult: Check = (value, path, out) => {
  if (value === null || value === '') return;
  checkTypeId(value, path, out);
};

function checkTypeId(value: unknown, path: string, out: Ctx): void {
  if (typeof value !== 'string' || !ID_PATTERN.test(value))
    add(out, path, `expected text matching ${ID_PATTERN.source}`);
}

/**
 * The `id` of a `component` node: a type id (literal) or an expression whose results are type ids
 * (instance swap, decision 1 of #3132). Which forms are closed lists is level 2's business.
 */
function checkComponentId(value: Rec, path: string, out: Ctx): void {
  const at = join(path, 'id');
  if (!('id' in value)) add(out, at, 'required field');
  else if (isExprObject(value.id)) checkExpr(value.id, at, checkTypeIdResult, out);
  else checkTypeId(value.id, at, out);
}

/** `blendMode` (v4): one of the 16 CSS `mix-blend-mode` values, a literal or an expression; drawing only. */
function checkBlendMode(value: Rec, path: string, out: Ctx): void {
  if ('blendMode' in value)
    checkExpr(value.blendMode, join(path, 'blendMode'), oneOf(BLEND_MODES), out);
}

/** `ignorePadding` (v4): a literal, non-empty list of distinct sides among `IGNORED_SIDES`; no expression. */
function checkIgnorePadding(value: Rec, path: string, out: Ctx): void {
  if (!('ignorePadding' in value)) return;
  const at = join(path, 'ignorePadding');
  const sides: unknown = value.ignorePadding;
  if (!Array.isArray(sides) || sides.length === 0)
    return add(out, at, 'expected a non-empty list of sides');
  const seen = new Set<unknown>();
  for (const side of sides) {
    if (!(IGNORED_SIDES as readonly unknown[]).includes(side))
      add(out, at, `expected one of: ${IGNORED_SIDES.join(', ')}`);
    else if (seen.has(side)) add(out, at, `repeated side: ${String(side)}`);
    seen.add(side);
  }
}

/**
 * `action` (v4, RN4 of #4150): `{ open: <text expression> }` with only `open`. A literal `open` must be empty (no link) or a
 * live address (`http(s)://` or `mapping://`); an expression is checked when the instance is drawn (warning).
 */
function checkAction(value: Rec, path: string, out: Ctx): void {
  if (!('action' in value)) return;
  const at = join(path, 'action');
  const action = value.action;
  if (!isRecord(action)) return add(out, at, 'expected an object with `open`');
  checkKeys(action, ['open'], at, out);
  if (!('open' in action)) return add(out, join(at, 'open'), 'required field');
  checkExpr(action.open, join(at, 'open'), checkOpenAddress, out);
}

/** The literal `action.open`: text that is empty or a live link. */
const checkOpenAddress: Check = (v, p, out) => {
  if (typeof v !== 'string') return add(out, p, 'expected text');
  if (v !== '' && !isLiveLink(v))
    add(out, p, 'not a link: expected an absolute http(s):// address or mapping://');
};

/** `overlay` (v4): a literal boolean; on the root it is rejected by the root check, in the version before 4 by `V4_NODE_KEYS`. */
function checkOverlay(value: Rec, path: string, out: Ctx): void {
  if ('overlay' in value && typeof value.overlay !== 'boolean')
    add(out, join(path, 'overlay'), 'expected true or false');
}

/** `backdropBlur` (v4, `frame` and `rect`): a number ≥ 0, literal, expression or number `$token`; drawing only. */
function checkBackdropBlur(value: Rec, path: string, out: Ctx): void {
  if ('backdropBlur' in value)
    checkExpr(value.backdropBlur, join(path, 'backdropBlur'), checkNonNegative, out);
}

/** Is `key` a key the node `type` accepts (the base ones, except the `repeat`'s rejected ones, and the type's own)? */
function isKnownKey(
  type: string,
  key: string,
  extra: Readonly<Record<string, readonly string[] | undefined>>,
): boolean {
  if (type === 'repeat' && REPEAT_REJECTED_BASE_KEYS.includes(key)) return false;
  if (type === 'polyline' && POLYLINE_REJECTED_BASE_KEYS.includes(key)) return false;
  return BASE_KEYS.includes(key) || (extra[type]?.includes(key) ?? false);
}

/** The keys a node of `type` takes, for the hint of an unknown key (a repeat has no drawing of its own). */
function nodeKeys(
  type: string,
  extra: Readonly<Record<string, readonly string[] | undefined>>,
): string[] {
  return [...BASE_KEYS, ...(extra[type] ?? [])].filter(
    (key) =>
      isKnownKey(type, key, extra) &&
      !(type === 'repeat' && REPEAT_REJECTED_KEYS.includes(key)),
  );
}

/** `overflow` (every node but `repeat`) and `childOverflow` (the slot): the literal `"intended"` (v4). */
function checkIntendedKeys(value: Rec, path: string, type: string, out: Ctx): void {
  if ('position' in value)
    oneOf(POSITION_VALUES)(value.position, join(path, 'position'), out);
  if ('overflow' in value && type !== 'repeat')
    oneOf(INTENDED_VALUES)(value.overflow, join(path, 'overflow'), out);
  if ('childOverflow' in value && type === 'slot')
    oneOf(INTENDED_VALUES)(value.childOverflow, join(path, 'childOverflow'), out);
}

/** `scale` (a number ≥ 0) and `filter` (`{ grayscale }`) of any node (v4): drawing only. */
function checkScaleFilter(value: Rec, path: string, out: Ctx): void {
  if ('scale' in value)
    checkExpr(value.scale, join(path, 'scale'), checkNonNegative, out);
  if (!('filter' in value)) return;
  const at = join(path, 'filter');
  const filter = value.filter;
  if (!isRecord(filter)) return add(out, at, 'expected an object');
  checkKeys(filter, ['grayscale'], at, out);
  if ('grayscale' in filter)
    checkExpr(filter.grayscale, join(at, 'grayscale'), checkNumber, out);
}

/** The base keys a `component` node keeps (name, visibility, opacity, rotation, direction, sizes, `span`/`weight`, `anchors`). */
function checkComponentBase(
  value: Rec,
  path: string,
  out: Ctx,
  parent: ParentKind,
): void {
  if ('name' in value) checkString(value.name, join(path, 'name'), out);
  if ('visible' in value) checkBoolExpr(value.visible, join(path, 'visible'), out);
  if ('opacity' in value) checkExpr(value.opacity, join(path, 'opacity'), checkUnit, out);
  if ('direction' in value) checkDirection(value, path, 'direction', DIRECTIONS, out);
  if ('rotation' in value)
    checkExpr(value.rotation, join(path, 'rotation'), checkNumber, out);
  checkIntendedKeys(value, path, 'component', out);
  checkScaleFilter(value, path, out);
  checkBlendMode(value, path, out);
  checkIgnorePadding(value, path, out);
  checkOverlay(value, path, out);
  checkAction(value, path, out);
  checkNodeSizes(value, path, 'component', out);
  checkSpanWeight(value, path, 'component', parent, out);
  if ('anchors' in value) checkAnchors(value.anchors, join(path, 'anchors'), out);
}

/** `values` of a `component` node: inner field key → expression. */
function checkComponentValues(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  for (const [key, expr] of Object.entries(value))
    checkExpr(expr, join(path, key), checkComponentValue, out);
}

/** `slot.id` (v4): text in the slot id pattern. */
function checkSlotId(value: unknown, path: string, out: Ctx): void {
  if (typeof value !== 'string' || !SLOT_ID_PATTERN.test(value))
    add(out, path, `expected text matching ${SLOT_ID_PATTERN.source}`);
}

/** `slot.fallback` (v4): a `frame` (a node like the others, with the slot's layout as parent) that has no `slot`. */
function checkFallback(value: unknown, path: string, parent: ParentKind, out: Ctx): void {
  checkNode(value, path, out, parent);
  if (!isRecord(value) || value.type !== 'frame') {
    if (isRecord(value) && typeof value.type === 'string' && value.type !== 'frame')
      add(out, join(path, 'type'), 'the fallback must be of type "frame"');
    return;
  }
  for (const nested of nodesOfTypes(value, path, ['slot']))
    add(out, nested.path, 'fallback: cannot have a slot');
}

/** `icon` (formatVersion 4): `name` required (text or expression), `color` and `strokeWidth`. */
function checkIconNode(value: Rec, path: string, out: Ctx): void {
  if (!('name' in value)) add(out, join(path, 'name'), 'required field');
  else checkExpr(value.name, join(path, 'name'), checkString, out);
  if ('color' in value) checkExpr(value.color, join(path, 'color'), checkColor, out);
  if ('strokeWidth' in value)
    checkExpr(value.strokeWidth, join(path, 'strokeWidth'), checkNonNegative, out);
  if ('mirror' in value) checkBoolExpr(value.mirror, join(path, 'mirror'), out);
}

/**
 * The results of a `$switch` (`cases`, `default`) or `$if` (`then`, `else`) of `src`, or
 * `undefined` when `src` is not one of those two. A missing `then` counts as a result that is
 * not a path.
 */
function imageSrcResults(src: unknown): readonly unknown[] | undefined {
  if (!isRecord(src)) return undefined;
  if ('$switch' in src) {
    const cases = isRecord(src.cases) ? Object.values(src.cases) : [undefined];
    return 'default' in src ? [...cases, src.default] : cases;
  }
  if ('$if' in src) return 'else' in src ? [src.then, src.else] : [src.then];
  return undefined;
}

/** Is `src` a `$switch` or `$if` whose every result is a literal package image path? */
function isPathExpression(src: unknown): boolean {
  const results = imageSrcResults(src);
  return (
    results !== undefined &&
    results.every((r) => typeof r === 'string' && isPackageImagePath(r))
  );
}

/** The numbers of a `polyline`: `x` (optional) and `y` per row, and the four optional bounds of the range. */
const POLYLINE_NUMBER_KEYS = ['x', 'y', 'xMin', 'xMax', 'yMin', 'yMax'];

/**
 * `polyline` (formatVersion 4): `field` (literal text) and `y` required; `x`, the bounds, `range`
 * (the literal `own` or `shared`), `curve` (`linear` or `smooth`) and `mirror` optional. Whether `field` is a `table` of the type and what
 * `x` and `y` read is level 2's business (`library.polylineNotTable`); the sizes refuse `hug`
 * (see `checkNodeSizes`); inside a `repeat` it is valid at any level.
 */
function checkPolyline(value: Rec, path: string, out: Ctx): void {
  if (!('field' in value)) add(out, join(path, 'field'), 'required field');
  else checkString(value.field, join(path, 'field'), out);
  if (!('y' in value)) add(out, join(path, 'y'), 'required field');
  for (const key of POLYLINE_NUMBER_KEYS)
    if (key in value) checkExpr(value[key], join(path, key), checkNumber, out);
  if ('range' in value) oneOf(['own', 'shared'])(value.range, join(path, 'range'), out);
  if ('curve' in value)
    checkExpr(value.curve, join(path, 'curve'), oneOf(['linear', 'smooth']), out);
  if ('mirror' in value) checkBoolExpr(value.mirror, join(path, 'mirror'), out);
}

/** `src` as a `$switch` or `$if` of package paths: the keys of the expression (field, condition) are checked. */
function checkImagePathExpression(src: Rec, at: string, out: Ctx): void {
  if ('$switch' in src) {
    checkKeys(src, ['$switch', 'cases', 'default'], at, out);
    checkFieldKey(src.$switch, join(at, '$switch'), out);
  } else {
    checkKeys(src, ['$if', 'then', 'else'], at, out);
    checkCondition(src.$if, join(at, '$if'), out);
  }
}

/** `src` of the `image` node: see `checkImage`. */
function checkImageSrc(src: unknown, at: string, out: Ctx): void {
  if (typeof src === 'string') {
    if (isPackageImagePath(src)) return;
    const check = checkRemoteImageUrl(src, { allowHttp: false, allowLocalNetwork: true });
    if (!check.ok) add(out, at, `expected an absolute https:// URL (${check.reason})`);
  } else if (isRecord(src) && Object.keys(src).length === 1 && '$field' in src) {
    checkFieldKey(src.$field, join(at, '$field'), out);
  } else if (isRecord(src) && imageSrcResults(src) !== undefined) {
    if (isPathExpression(src)) checkImagePathExpression(src, at, out);
    else add(out, at, 'in $switch and $if every result must be a package image path');
  } else {
    add(out, at, 'src only accepts literal text or { "$field": "<field>" }');
  }
}

/**
 * `image` (formatVersion 3 and 4): `src` required and restricted: a literal `https://` URL, exactly
 * `{ "$field": "<field>" }` or, in formatVersion 4, an image file of the package (a literal
 * path, or a `$switch` or `$if` whose every result is a literal path), `fit` and no `hug`
 * (checked in `checkNodeSizes`: the layout does not depend on the downloaded image). The package
 * path before version 4 is flagged by `imageSrcVersionIssues`.
 * A local host is not a format error here: the app's policy decides at run time.
 */
function checkImage(value: Rec, path: string, out: Ctx): void {
  const at = join(path, 'src');
  if (!('src' in value)) add(out, at, 'required field');
  else checkImageSrc(value.src, at, out);
  if ('fit' in value)
    checkExpr(
      value.fit,
      join(path, 'fit'),
      oneOf(['cover', 'contain', 'fill', ...IMAGE_FITS_V4]),
      out,
    );
}

const checkRepeatCount = tokenCheck('number', (v, p, out) => {
  if (!isFiniteNumber(v) || v < 0 || !Number.isInteger(v))
    add(out, p, 'expected an integer greater than or equal to 0');
});

/** `repeat`: exactly one of `field` (the rows of a `table`) and `count` (a count, v4). */
function checkRepeatSource(value: Rec, path: string, out: Ctx): void {
  const hasField = value.field !== undefined;
  const hasCount = value.count !== undefined;
  const hasColumns = value.columns !== undefined;
  const hasTags = value.tags !== undefined;
  const sources = [hasField, hasCount, hasColumns, hasTags].filter(Boolean).length;
  if (sources > 1)
    add(
      out,
      path,
      hasColumns || hasTags
        ? 'use count, field, columns or tags, only one'
        : 'use count or field, not both',
    );
  else if (sources === 0) add(out, join(path, 'field'), 'required field');
  if (hasField) checkFieldKey(value.field, join(path, 'field'), out);
  if (hasColumns) checkFieldKey(value.columns, join(path, 'columns'), out);
  if (hasTags) checkFieldKey(value.tags, join(path, 'tags'), out);
  if (hasCount) checkExpr(value.count, join(path, 'count'), checkRepeatCount, out);
}

/** `repeat.layout` (v4): a complete layout; it does not combine with `direction` or `gap`, nor `distribute: "fill"` with a grid. */
function checkRepeatLayout(value: Rec, path: string, out: Ctx): void {
  checkLayout(value.layout, join(path, 'layout'), out);
  if ('direction' in value || 'gap' in value)
    add(out, path, 'repeat.layout: does not combine with direction or gap');
  if (value.distribute === 'fill' && layoutParent(value.layout) === 'grid')
    add(out, join(path, 'distribute'), 'distribute: not valid with a grid layout');
  for (const key of WRAP_KEYS)
    if (key in value)
      add(out, join(path, key), `repeat.layout: the key goes inside layout (${key})`);
  if (isRecord(value.layout) && value.layout.type === 'none')
    add(out, join(path, 'layout.type'), 'repeat.layout: use row, column or grid');
}

/** `repeat`: the `table` field, the direction, the spacing and the `template` (a frame, without `slot`; a `repeat` nests from version 4). */
function checkRepeat(value: Rec, path: string, out: Ctx): void {
  checkRepeatSource(value, path, out);
  if ('direction' in value)
    checkDirection(value, path, 'repeat.direction', ['column', 'row'], out);
  if ('gap' in value) checkExpr(value.gap, join(path, 'gap'), checkFlowGap, out);
  if ('distribute' in value)
    oneOf(['none', 'fill'])(value.distribute, join(path, 'distribute'), out);
  checkWrapKeys(value, path, out);
  if ('layout' in value) checkRepeatLayout(value, path, out);
  const at = join(path, 'template');
  if (!('template' in value)) return add(out, at, 'required field');
  const template = value.template;
  if (isRecord(template) && template.type !== 'frame') {
    add(out, join(at, 'type'), 'the template of a row must be of type "frame"');
  }
  checkRowTemplateRootKeys(template, at, out);
  checkNode(template, at, out, repeatParent(value));
  for (const nested of forbiddenInRepeat(template, at)) {
    add(out, nested.path, `${nested.type} is not allowed inside a repeat`);
  }
}

/** `position` belongs to the `repeat` itself, never to the root of its row's `template` (the generated frame inherits it). */
function checkRowTemplateRootKeys(template: unknown, at: string, out: Ctx): void {
  if (isRecord(template) && 'position' in template)
    add(out, join(at, 'position'), 'not valid on the root');
}

/**
 * The `slot`s in a row's template (a `polyline` is valid there from stage #4134), without entering the `template` of a nested
 * `repeat`: its own `checkRepeat` already reports what is inside (only once). A nested `repeat` is valid
 * from formatVersion 4 (`nestedRepeatIssues`).
 */
function forbiddenInRepeat(
  node: unknown,
  path: string,
  found: { path: string; type: string }[] = [],
): { path: string; type: string }[] {
  if (!isRecord(node)) return found;
  if (node.type === 'slot') found.push({ path: join(path, 'type'), type: node.type });
  if (node.type !== 'repeat' && Array.isArray(node.children))
    node.children.forEach((child: unknown, i) =>
      forbiddenInRepeat(child, `${join(path, 'children')}[${i}]`, found),
    );
  return found;
}

/**
 * A `repeat` inside a `repeat`'s `template`: valid from formatVersion 4, up to `NESTING_MAX_DEPTH` levels (the
 * outermost `repeat` is level 1). Before 4 it keeps the original refusal; the fifth level is
 * `repeat nests at most 4 levels` at that `repeat`'s path (its content is reported by the `repeat`'s own check).
 */
function nestedRepeatIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  const walk = (node: unknown, at: string, depth: number): void => {
    if (!isRecord(node)) return;
    const level = node.type === 'repeat' ? depth + 1 : depth;
    if (node.type === 'repeat' && depth > 0) {
      if (!v4) addIssue(out, join(at, 'type'), 'repeat is not allowed inside a repeat');
      else if (level === NESTING_MAX_DEPTH + 1)
        addIssue(out, at, `repeat nests at most ${NESTING_MAX_DEPTH} levels`);
    }
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) =>
        walk(c, `${join(at, 'children')}[${i}]`, level),
      );
    if (node.type === 'repeat') walk(node.template, join(at, 'template'), level);
    if (node.type === 'slot') walk(node.fallback, join(at, 'fallback'), level);
  };
  walk(template, 'template', 0);
  return out;
}

/** The error for every key, node or expression that only exists in formatVersion 4. */
const V4_ONLY_MESSAGE = 'only allowed with formatVersion 4';

const V6_ONLY_MESSAGE = `only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_WEIGHT_FILL}`;
const V7_ONLY_MESSAGE = `only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_SLOT_VALUES}`;
const SCROLL_CONDITION_ONLY_MESSAGE = `only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_SCROLL_CONDITION}`;

/** `weightFill` (v6, WF2 of #5622) on any template node or at the root in a version before 6, at the key's path. */
function weightFillVersionIssues(
  version: unknown,
  template: unknown,
  root: Rec,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_WEIGHT_FILL)
    return out;
  if ('weightFill' in root) addIssue(out, 'weightFill', V6_ONLY_MESSAGE);
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if ('weightFill' in node) addIssue(out, join(at, 'weightFill'), V6_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
    if (node.type === 'slot') walk(node.fallback, join(at, 'fallback'));
  };
  walk(template, 'template');
  return out;
}

/** A slot's `provideTo` (v7, D1 of #5608) in a version before 7, at the key's path. */
function provideToVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_SLOT_VALUES)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (node.type === 'slot' && 'provideTo' in node)
      addIssue(out, join(at, 'provideTo'), V7_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
  };
  walk(template, 'template');
  return out;
}

/** A slot's `layout.scroll` by expression (v8, SC1 of #5674) in a version before 8, at the key's path. */
function scrollConditionVersionIssues(
  version: unknown,
  template: unknown,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_SCROLL_CONDITION)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (node.type === 'slot' && isRecord(node.layout) && isExprObject(node.layout.scroll))
      addIssue(out, join(join(at, 'layout'), 'scroll'), SCROLL_CONDITION_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

const V5_ONLY_MESSAGE = `only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_LAYOUT}`;

/**
 * The literal sizing value `"fill-max"` (v5, B1 of #5491) in a template node's `width`/`height` and in the root
 * `sizing`, in a version before 5: `only allowed with formatVersion 5`, at the key's path. By expression it is not an
 * error here: the drawing falls back with `invalid value in width: fill-max`.
 */
function fillMaxVersionIssues(
  version: unknown,
  template: unknown,
  sizing: unknown,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_LAYOUT)
    return out;
  const flag = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    for (const key of ['width', 'height'])
      if (node[key] === 'fill-max') addIssue(out, join(at, key), V5_ONLY_MESSAGE);
  };
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    flag(node, at);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  flag(sizing, 'sizing');
  return out;
}

/**
 * The grid and flow keys of A5 (`columnWidth`, `rowHeight`, `justifyTracks`, `alignLines`, `reverseLines`) in a
 * version before 5: `only allowed with formatVersion 5`, at the key's path. Walks every `layout` of the template (a
 * frame's, a slot's and a `repeat`'s).
 */
function layoutV5KeyIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_LAYOUT)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (isRecord(node.layout))
      for (const key of LAYOUT_V5_KEYS)
        if (key in node.layout)
          addIssue(out, join(join(at, 'layout'), key), V5_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
    if (node.type === 'slot') walk(node.fallback, join(at, 'fallback'));
  };
  walk(template, 'template');
  return out;
}

/** Paths (chains of keys) of the keys that only exist in formatVersion 4, on any node. */
const V4_NODE_KEYS: readonly (readonly string[])[] = [
  ['stroke', 'cap'],
  ['stroke', 'join'],
  ['stroke', 'sides'],
  ['stroke', 'scale'],
  ['stroke', 'offset'],
  ['stroke', 'gap'],
  ['stroke', 'cornerRadius'],
  ['shadow', 'spread'],
  ['layout', 'reverse'],
  ['layout', 'itemSize'],
  ['layout', 'scroll'],
  ...GRID_TRACK_KEYS.map((key): readonly string[] => ['layout', key]),
  ['span'],
  ['weight'],
  ['minWidth'],
  ['maxWidth'],
  ['minHeight'],
  ['maxHeight'],
  ['distribute'],
  ['count'],
  ['columns'],
  ['tags'],
  ['font', 'wrap'],
  ['font', 'ellipsis'],
  ['font', 'maxLines'],
  ['font', 'fit'],
  ['font', 'fitSizes'],
  ['font', 'decorationStyle'],
  ['baselinePadding'],
  ...WRAP_KEYS.map((key): readonly string[] => ['layout', key]),
  ...WRAP_KEYS.map((key): readonly string[] => [key]),
  ['runs'],
  ['rotation'],
  ['scale'],
  ['filter'],
  ['blendMode'],
  ['ignorePadding'],
  ['overlay'],
  ['action'],
  ['backdropBlur'],
  ['clipPath'],
  ['startAngle'],
  ['sweepAngle'],
  ['provide'],
  ['mirror'],
  ['anchors', 'start'],
  ['anchors', 'end'],
];

/** Keys that are valid in any version as a literal, but only with an expression in formatVersion 4. */
const V4_EXPR_KEYS: readonly (readonly string[])[] = [
  ['clip'],
  ['fit'],
  ['stroke', 'dash'],
  ['width'],
  ['height'],
  ['layout', 'type'],
  ['layout', 'align'],
  ['layout', 'justify'],
  ['anchors', 'left'],
  ['anchors', 'right'],
  ['anchors', 'top'],
  ['anchors', 'bottom'],
  ['anchors', 'centerX'],
  ['anchors', 'centerY'],
];

/** Literal values that only exist in formatVersion 4: the key's chain and the value. */
const V4_LITERAL_VALUES: readonly (readonly [readonly string[], string])[] = [
  [['font', 'verticalAlign'], 'cap-middle'],
  [['font', 'align'], 'justify'],
  [['font', 'align'], 'start'],
  [['font', 'align'], 'end'],
  ...IMAGE_FITS_V4.map((fit): readonly [readonly string[], string] => [['fit'], fit]),
  [['layout', 'justify'], 'space-around'],
  [['layout', 'justify'], 'space-evenly'],
  [['layout', 'align'], 'baseline'],
  [['layout', 'type'], 'grid'],
  [['width'], 'min-content'],
  [['width'], 'max-content'],
  [['height'], 'min-content'],
  [['height'], 'max-content'],
];

/**
 * `align`/`justify` in a `none` layout and a literal `clip` in a slot only exist in
 * formatVersion 4 (in `row`/`column`, `align` and `justify` are valid in every version; the
 * `clip` by expression already comes out of `V4_EXPR_KEYS`).
 */
function noneAlignVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    noneAlignNodeIssues(node, at, out);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** The v4 keys of a single node: `align`/`justify` of the `none` layout, the slot's literal `clip` and the `direction`. */
function noneAlignNodeIssues(node: Rec, at: string, out: ComponentIssue[]): void {
  intendedKeyVersionIssues(node, at, out);
  const layout = node.layout;
  if (isRecord(layout) && layout.type === 'none')
    for (const key of ['align', 'justify'])
      if (key in layout) addIssue(out, join(at, `layout.${key}`), V4_ONLY_MESSAGE);
  v4NodeKeyIssues(node, at, out);
}

/** `overflow` (every node but `repeat`) and the slot's `childOverflow` (v4) in an earlier version. */
function intendedKeyVersionIssues(node: Rec, at: string, out: ComponentIssue[]): void {
  if ('position' in node) addIssue(out, join(at, 'position'), V4_ONLY_MESSAGE);
  if (node.type !== 'repeat' && 'overflow' in node)
    addIssue(out, join(at, 'overflow'), V4_ONLY_MESSAGE);
  if (node.type === 'slot' && 'childOverflow' in node)
    addIssue(out, join(at, 'childOverflow'), V4_ONLY_MESSAGE);
}

/** The other v4 keys on a node: the slot's literal `clip`, the `repeat`'s `layout` and the `direction`. */
function v4NodeKeyIssues(node: Rec, at: string, out: ComponentIssue[]): void {
  if (node.type === 'slot' && 'clip' in node && !isExprObject(node.clip))
    addIssue(out, join(at, 'clip'), V4_ONLY_MESSAGE);
  if (node.type === 'repeat' && 'layout' in node)
    addIssue(out, join(at, 'layout'), V4_ONLY_MESSAGE);
  // `direction` ltr/rtl is a v4 key; in the `repeat` the key is the stacking of the rows, in every version.
  if (node.type !== 'repeat' && 'direction' in node)
    addIssue(out, join(at, 'direction'), V4_ONLY_MESSAGE);
}

/** `shadow` as a list (v4) in a version before 4: `only allowed with formatVersion 4`, at the path of `shadow`. */
function shadowListVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (Array.isArray(node.shadow)) addIssue(out, join(at, 'shadow'), V4_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** `shadow.inner` (v4) in a version before 4: `only allowed with formatVersion 4`, at the key's path. */
function innerShadowVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    const shadows = Array.isArray(node.shadow) ? node.shadow : [node.shadow];
    const list = Array.isArray(node.shadow);
    shadows.forEach((item: unknown, i) => {
      if (isRecord(item) && 'inner' in item)
        addIssue(
          out,
          join(list ? `${join(at, 'shadow')}[${i}]` : join(at, 'shadow'), 'inner'),
          V4_ONLY_MESSAGE,
        );
    });
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/**
 * The radial and angular gradients (v4) in a `fill` of a version before 4: `only allowed with
 * formatVersion 4`, at the `type`'s path. It looks through the results of `$switch` (`cases`,
 * `default`) and `$if` (`then`, `else`), where a `fill` accepts a gradient.
 */
function gradientVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const results = (value: unknown, at: string): void => {
    if (!isRecord(value)) return;
    if (value.type === 'radial' || value.type === 'angular')
      return addIssue(out, join(at, 'type'), V4_ONLY_MESSAGE);
    for (const key of ['then', 'else', 'default']) results(value[key], join(at, key));
    if (isRecord(value.cases))
      for (const [name, c] of Object.entries(value.cases))
        results(c, join(join(at, 'cases'), name));
  };
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    results(node.fill, join(at, 'fill'));
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** The name the drawing gives the node (`name`, or the type; for an icon, the literal icon's name). */
function templateNodeName(node: Rec): string | undefined {
  const type = typeof node.type === 'string' ? node.type : undefined;
  if (type === 'icon') return typeof node.name === 'string' ? node.name : 'icon';
  if (typeof node.name === 'string') return node.name;
  return type;
}

/**
 * The names of the template's nodes (through the `children`; with `viaRepeat`, also through the
 * `repeat`s' `template`).
 */
function templateNames(
  node: unknown,
  viaRepeat = true,
  names: Set<string> = new Set(),
): Set<string> {
  if (!isRecord(node)) return names;
  const own = templateNodeName(node);
  if (own !== undefined) names.add(own);
  if (Array.isArray(node.children))
    node.children.forEach((c) => templateNames(c, viaRepeat, names));
  if (viaRepeat && node.type === 'repeat') templateNames(node.template, viaRepeat, names);
  return names;
}

/** Why the `stroke.gap.node` of `node` does not open a gap (the gap only opens on a node outside `repeat` that is not the node itself). */
function gapNodeProblem(
  node: Rec,
  target: string,
  inRepeat: boolean,
  known: { all: Set<string>; direct: Set<string> },
): string | undefined {
  if (!known.all.has(target)) return `node not found: ${target}`;
  if (inRepeat) return 'stroke.gap cannot be used inside a repeat';
  if (templateNodeName(node) === target)
    return `stroke.gap.node cannot name the node itself: ${target}`;
  if (!known.direct.has(target))
    return `stroke.gap.node cannot name a node inside a repeat: ${target}`;
  return undefined;
}

/**
 * `stroke.gap.node` must name another node of the template, outside `repeat` (`node not
 * found: <name>`); inside a `repeat` or naming the node itself the gap would not open.
 */
function checkGapNodes(template: unknown, out: Ctx): void {
  const known = { all: templateNames(template), direct: templateNames(template, false) };
  const walk = (node: unknown, at: string, inRepeat: boolean): void => {
    if (!isRecord(node)) return;
    const gap = isRecord(node.stroke) ? node.stroke.gap : undefined;
    if (isRecord(gap) && typeof gap.node === 'string') {
      const problem = gapNodeProblem(node, gap.node, inRepeat, known);
      if (problem !== undefined) add(out, join(at, 'stroke.gap.node'), problem);
    }
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) =>
        walk(c, `${join(at, 'children')}[${i}]`, inRepeat),
      );
    if (node.type === 'repeat') walk(node.template, join(at, 'template'), true);
  };
  walk(template, 'template', false);
}

/** `$token` anywhere in the template, in a version before 4: `only allowed with formatVersion 4`. */
function tokenVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    if ('$token' in node) addIssue(out, at, V4_ONLY_MESSAGE);
    for (const [key, value] of Object.entries(node)) walk(value, join(at, key));
  };
  walk(template, 'template');
  return out;
}

/** Does the item of a `padding` list need version 4 by itself? A `$token` or a numeric operation is flagged by its own rule. */
function isPlainPaddingExpr(item: unknown): boolean {
  if (!isExprObject(item)) return false;
  return !Object.keys(item).some((k) => k === '$token' || isV4OnlyOp(k));
}

/**
 * An expression in a `cornerRadius` list item or in a (single) shadow's `x`, `y` or `blur`, in a version before 4:
 * `only allowed with formatVersion 4`, at the item's path. A `$token` or a numeric operation is flagged by its own
 * rule, `spread` is a v4 key by itself and a shadow list is refused as a whole.
 */
function keyExpressionVersionIssues(
  version: unknown,
  template: unknown,
): ComponentIssue[] {
  if (isV4(version)) return [];
  const out: ComponentIssue[] = [];
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (Array.isArray(node.cornerRadius))
      node.cornerRadius.forEach((item: unknown, i) => {
        if (isPlainPaddingExpr(item))
          addIssue(out, `${join(at, 'cornerRadius')}[${i}]`, V4_ONLY_MESSAGE);
      });
    if (isRecord(node.shadow))
      for (const key of ['x', 'y', 'blur'])
        if (isPlainPaddingExpr(node.shadow[key]))
          addIssue(out, join(join(at, 'shadow'), key), V4_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** A negative literal `gap` (`row`/`column` layout, slot or `repeat`) before version 4 keeps the original error. */
function negativeGapVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  const out: ComponentIssue[] = [];
  const check = (gap: unknown, at: string): void => {
    if (isFiniteNumber(gap) && gap < 0)
      addIssue(out, at, 'expected a number greater than or equal to 0');
    else if (isExprObject(gap)) {
      // The literal positions of an expression: `$field`'s `default`, `$if`'s branches and `$switch`'s cases.
      for (const key of ['then', 'else']) if (key in gap) check(gap[key], join(at, key));
      if (isRecord(gap.cases))
        for (const [name, c] of Object.entries(gap.cases))
          check(c, join(join(at, 'cases'), name));
      if ('default' in gap) check(gap.default, join(at, 'default'));
    }
  };
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (isRecord(node.layout)) check(node.layout.gap, join(at, 'layout.gap'));
    if (node.type === 'repeat') check(node.gap, join(at, 'gap'));
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** The `padding` of a frame, slot, `repeat` or run (a list of items) and `font.letterSpacing` (percent) before version 4. */
function paddingSpacingVersionIssues(
  version: unknown,
  template: unknown,
): ComponentIssue[] {
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  const out: ComponentIssue[] = [];
  const items = (list: unknown, at: string): void => {
    if (Array.isArray(list))
      list.forEach((item, i) => {
        if (isPlainPaddingExpr(item)) addIssue(out, `${at}[${i}]`, V4_ONLY_MESSAGE);
      });
  };
  const percents = (value: unknown, at: string): void => {
    if (typeof value === 'string' && SIGNED_PERCENT_PATTERN.test(value))
      addIssue(out, at, V4_ONLY_MESSAGE);
    else if (isRecord(value))
      for (const [key, v] of Object.entries(value)) percents(v, join(at, key));
  };
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (isRecord(node.layout)) items(node.layout.padding, join(at, 'layout.padding'));
    if (Array.isArray(node.runs))
      node.runs.forEach((item: unknown, i) => {
        const base = `${join(at, 'runs')}[${i}]`;
        for (const { run, at: runAt } of runItemRuns(item, base))
          if (isRecord(run)) items(run.padding, `${runAt}.padding`);
      });
    if (isRecord(node.font) && 'letterSpacing' in node.font)
      percents(node.font.letterSpacing, join(at, 'font.letterSpacing'));
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** A numeric comparison (`$gt`…) or a text condition (`$startsWith`, `$valueKind`). */
function isComparisonOrTextCondition(key: string): boolean {
  return (
    (TEXT_CONDITION_OPS as readonly string[]).includes(key) ||
    (COMPARISON_OPS as readonly string[]).includes(key)
  );
}

/** The new v4 expression keys (operations, comparisons, `$rows` and `$size`). */
function isV4OnlyOp(key: string): boolean {
  return (
    key === '$placeholder' ||
    key === '$inkOn' ||
    key === '$columns' ||
    key === '$sections' ||
    key === '$column' ||
    key === '$section' ||
    key === '$tags' ||
    key === '$tag' ||
    isOlderV4OnlyOp(key)
  );
}

/** The expressions over the rows of a `table`: `$join` and `$sum`. */
const ROW_EXPRESSION_OPS: ReadonlySet<string> = new Set(['$join', '$sum']);

function isOlderV4OnlyOp(key: string): boolean {
  return (
    isNumericOp(key) ||
    key === '$rows' ||
    key === '$size' ||
    key === '$lines' ||
    key === '$provided' ||
    key === '$tokenNamed' ||
    ROW_EXPRESSION_OPS.has(key) ||
    isTextOp(key) ||
    key === '$direction' ||
    isComparisonOrTextCondition(key)
  );
}

/** The name of a `text` node of the template; `undefined` if the node is not `text` or has no name. */
function textNodeName(node: Rec): string | undefined {
  return node.type === 'text' && typeof node.name === 'string' ? node.name : undefined;
}

/** Where we are in the template when scanning `$lines`: the `text` node containing the fragment and the surrounding `repeat`s (by path). */
interface LinesContext {
  readonly owner: string | undefined;
  readonly chain: readonly string[];
}

interface LinesScan {
  /** The `text` nodes by name: how many there are and inside which `repeat`s. */
  readonly texts: Map<string, { count: number; chain: readonly string[] }>;
  readonly citations: { name: string; at: string; context: LinesContext }[];
}

/** The context of the child `key` of `node` (a `repeat` opens a row in its `template`). */
function linesChild(node: Rec, at: string, key: string, ctx: LinesContext): LinesContext {
  const owner = textNodeName(node) ?? ctx.owner;
  const chain =
    node.type === 'repeat' && key === 'template' ? [...ctx.chain, at] : ctx.chain;
  return { owner, chain };
}

/** Registers a `text` node (how many there are with the name and inside which `repeat`s). */
function recordText(node: Rec, ctx: LinesContext, scan: LinesScan): void {
  const name = textNodeName(node);
  if (name === undefined) return;
  const known = scan.texts.get(name);
  scan.texts.set(name, {
    count: (known?.count ?? 0) + 1,
    chain: known?.chain ?? ctx.chain,
  });
}

function scanLines(tree: unknown, at: string, ctx: LinesContext, scan: LinesScan): void {
  if (Array.isArray(tree)) {
    tree.forEach((n, i) => scanLines(n, `${at}[${i}]`, ctx, scan));
    return;
  }
  if (!isRecord(tree)) return;
  recordText(tree, ctx, scan);
  for (const [key, value] of Object.entries(tree)) {
    const here = join(at, key);
    const child = linesChild(tree, at, key, ctx);
    if (key === '$lines' && typeof value === 'string' && value !== '')
      scan.citations.push({ name: value, at: here, context: child });
    scanLines(value, here, child, scan);
  }
}

/**
 * `$lines` (v4): the name must be that of a `text` node of the template, unique (`text node "x"
 * does not exist`, `more than one text node "x"`), and the node itself cannot depend on its own
 * lines. A node inside a `repeat` can only be cited from inside the same `repeat` (the node on
 * the same row counts): from outside, the expansion would not know which row (`text node "x" is
 * inside a repeat`).
 */
function linesIssues(template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const scan: LinesScan = { texts: new Map(), citations: [] };
  scanLines(template, 'template', { owner: undefined, chain: [] }, scan);
  for (const { name, at, context } of scan.citations) {
    const found = scan.texts.get(name);
    if (found === undefined) addIssue(out, at, `text node "${name}" does not exist`);
    else if (found.count > 1) addIssue(out, at, `more than one text node "${name}"`);
    else if (context.owner === name)
      addIssue(out, at, 'the node cannot depend on its own lines');
    else if (!found.chain.every((repeat, i) => context.chain[i] === repeat))
      addIssue(out, at, `text node "${name}" is inside a repeat`);
  }
  return out;
}

/** Numeric operation or comparison (`$mul`, `$gt`…) in a version before 4: `only allowed with formatVersion 4`, at the key's path. */
function numericVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      if (isV4OnlyOp(key)) addIssue(out, here, V4_ONLY_MESSAGE);
      walk(value, here);
    }
  };
  walk(template, 'template');
  return out;
}

/** Does the key cite a field (`$field`, `$has`, `$switch` or the first item of `$eq`)? The name and the path suffix. */
function citedField(
  key: string,
  value: unknown,
): { readonly name: string; readonly suffix: string } | undefined {
  if (
    (key === '$field' || key === '$has' || key === '$switch') &&
    typeof value === 'string'
  )
    return { name: value, suffix: '' };
  if (key === '$eq' && Array.isArray(value) && typeof value[0] === 'string')
    return { name: value[0], suffix: '[0]' };
  return undefined;
}

/** Does the key cite `$index`? Returns the path suffix. */
function indexCitation(key: string, value: unknown): string | undefined {
  const cited = citedField(key, value);
  return cited?.name === '$index' ? cited.suffix : undefined;
}

/**
 * `$index` (the row index of a `repeat`): before 4 `only allowed with formatVersion 4`; in 4,
 * it is only valid inside a `repeat`'s `template` and in the `x` and `y` of a `polyline`. The path is that of the key that cites it.
 */
function indexIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  const flag = (at: string, inRepeat: boolean): void => {
    if (!v4) addIssue(out, at, V4_ONLY_MESSAGE);
    else if (!inRepeat) addIssue(out, at, '$index is only valid inside a repeat');
  };
  const walk = (node: unknown, at: string, inRepeat: boolean, runsItem = false): void => {
    if (Array.isArray(node))
      return node.forEach((n, i) => walk(n, `${at}[${i}]`, inRepeat, runsItem));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = indexCitation(key, value);
      if (cited !== undefined) flag(`${here}${cited}`, inRepeat);
      const rows = isRowsNode(node, runsItem) && rowScopeKeys(node).includes(key);
      walk(value, here, inRepeat || rows, isRunsKey(node, key));
    }
  };
  walk(template, 'template', false);
  return out;
}

/**
 * `$column` (stage #5100, decision 22) only reads inside the `template` of a `repeat` over `columns`, `$tag` (decision 32)
 * inside one over `tags`, and `$section`
 * inside any `repeat`'s `template`; the path is that of the expression.
 */
function rowPseudoIssues(template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const walk = (
    node: unknown,
    at: string,
    scope: PseudoScope,
    runsItem = false,
  ): void => {
    if (Array.isArray(node))
      return node.forEach((n, i) => walk(n, `${at}[${i}]`, scope, runsItem));
    if (!isRecord(node)) return;
    flagRowPseudo(out, node, at, scope);
    const rows = isRowsNode(node, runsItem);
    for (const [key, value] of Object.entries(node)) {
      const own = rows && rowScopeKeys(node).includes(key);
      const inner = own ? rowScope(node, scope) : scope;
      walk(value, join(at, key), inner, isRunsKey(node, key));
    }
  };
  walk(template, 'template', { repeat: false, columns: false, tags: false });
  return out;
}

/** Where a node sits for `$column`, `$tag` and `$section`: inside a `repeat`'s `template`, and inside one over `columns` or `tags`. */
interface PseudoScope {
  readonly repeat: boolean;
  readonly columns: boolean;
  readonly tags: boolean;
}

/** The scope inside the `template` of a `repeat`: a repeat over `columns` or `tags` also opens that source. */
function rowScope(node: Rec, scope: PseudoScope): PseudoScope {
  const repeat = node.type === 'repeat';
  return {
    repeat: true,
    columns: scope.columns || (repeat && typeof node.columns === 'string'),
    tags: scope.tags || (repeat && typeof node.tags === 'string'),
  };
}

function flagRowPseudo(
  out: ComponentIssue[],
  node: Rec,
  at: string,
  scope: PseudoScope,
): void {
  if ('$column' in node && !scope.columns)
    addIssue(
      out,
      join(at, '$column'),
      '$column is only valid inside a repeat over columns',
    );
  if ('$tag' in node && !scope.tags)
    addIssue(out, join(at, '$tag'), '$tag is only valid inside a repeat over tags');
  if ('$section' in node && !scope.repeat)
    addIssue(out, join(at, '$section'), '$section is only valid inside a repeat');
}

/** Where a `$join` cannot stand: inside another `$join`'s `template` or a `polyline`'s `x`/`y` (a `repeat`'s or a runs table's `template` is fine). */
type JoinScope = 'none' | 'join' | 'polyline';

const JOIN_REFUSAL: Readonly<Record<Exclude<JoinScope, 'none'>, string>> = {
  join: '$join cannot be nested',
  polyline: '$join is not allowed inside a polyline',
};

/** The scope the value under `key` of `node` is in: a polyline's `x`/`y` opens one (a `repeat`'s or a runs table's `template` keeps the enclosing one). */
function joinChildScope(
  node: Record<string, unknown>,
  key: string,
  scope: JoinScope,
  runsItem: boolean,
): JoinScope {
  if (!isRowsNode(node, runsItem) || !rowScopeKeys(node).includes(key)) return scope;
  return node.type === 'polyline' ? 'polyline' : scope;
}

/**
 * Where a `$join` stands (decision 13 of #3436): not inside another `$join`'s `template` (`$join cannot be nested`),
 * nor in a `polyline`'s `x`/`y` (a number position that reads one row; `$join is not allowed inside a polyline`). It is
 * valid in a `repeat`'s `template` and a runs table's (stage #4134). The path is that of the `$join` key.
 */
function joinScopeIssues(template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const walk = (node: unknown, at: string, scope: JoinScope, runsItem = false): void => {
    if (Array.isArray(node))
      return node.forEach((n, i) => walk(n, `${at}[${i}]`, scope, runsItem));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      if (key === '$join' && isRecord(value)) {
        if (scope !== 'none') addIssue(out, here, JOIN_REFUSAL[scope]);
        for (const [inner, expr] of Object.entries(value))
          walk(expr, join(here, inner), inner === 'template' ? 'join' : scope);
      } else {
        const child = joinChildScope(node, key, scope, runsItem);
        walk(value, here, child, isRunsKey(node, key));
      }
    }
  };
  walk(template, 'template', 'none');
  return out;
}

/** The `$sum` body's key a `$sum` cannot stand under: another `$sum`'s or a `$join`'s `template`. */
function sumOwnRange(body: Record<string, unknown>): string | undefined {
  return body.range === 'before' || body.range === 'through' ? body.range : undefined;
}

/**
 * Where a `$sum` stands (decision 25 of #5128): not inside another `$sum`'s or a `$join`'s `template`
 * (`$sum cannot be nested`), and a running `range` (`before`, `through`) only inside a `repeat` over the same `field`
 * (else `range "before" needs a repeat over "<field>"`, at the `$sum` path). The path is that of the `$sum` key.
 */
function sumScopeIssues(template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  walkSums(template, 'template', false, [], out);
  return out;
}

/** The tables the `repeat`s around a node read, innermost last: `tables` and the node's own `field` when it is a `repeat`. */
function tablesAround(
  node: Record<string, unknown>,
  tables: readonly string[],
): readonly string[] {
  return node.type === 'repeat' && typeof node.field === 'string'
    ? [...tables, node.field]
    : tables;
}

function walkSums(
  node: unknown,
  at: string,
  nested: boolean,
  tables: readonly string[],
  out: ComponentIssue[],
): void {
  if (Array.isArray(node))
    return node.forEach((n, i) => walkSums(n, `${at}[${i}]`, nested, tables, out));
  if (!isRecord(node)) return;
  const own = tablesAround(node, tables);
  for (const [key, value] of Object.entries(node)) {
    // Only a `repeat`'s `template` is bound to its row: its other keys do not see its table.
    walkSumEntry(
      key,
      value,
      join(at, key),
      nested,
      key === 'template' ? own : tables,
      out,
    );
  }
}

/** One entry of a node: a `$sum` or a `$join` body opens the `template` scope; anything else is walked as is. */
function walkSumEntry(
  key: string,
  value: unknown,
  here: string,
  nested: boolean,
  around: readonly string[],
  out: ComponentIssue[],
): void {
  if ((key !== '$sum' && key !== '$join') || !isRecord(value))
    return walkSums(value, here, nested, around, out);
  if (key === '$sum') sumPlaceIssues(value, here, nested, around, out);
  for (const [inner, expr] of Object.entries(value))
    walkSums(expr, join(here, inner), nested || inner === 'template', around, out);
}

/** A `$sum` body's place: not nested, and a running `range` over a table an enclosing `repeat` reads. */
function sumPlaceIssues(
  body: Record<string, unknown>,
  at: string,
  nested: boolean,
  tables: readonly string[],
  out: ComponentIssue[],
): void {
  if (nested) addIssue(out, at, '$sum cannot be nested');
  const range = sumOwnRange(body);
  if (range !== undefined && !tables.includes(String(body.field)))
    addIssue(out, at, `range "${range}" needs a repeat over "${String(body.field)}"`);
}

/**
 * `$anchor.*` (the anchor's pseudo-fields): before 4 `only allowed with formatVersion 4`; in 4,
 * only the five names in `ANCHOR_FIELDS` are valid (another is `field does not exist:
 * $anchor.foo`). The path is that of the key that cites it.
 */
function anchorFieldIssues(version: unknown, template: unknown): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = citedField(key, value);
      if (cited !== undefined && isAnchorFieldName(cited.name)) {
        const where = `${here}${cited.suffix}`;
        if (!v4) addIssue(out, where, V4_ONLY_MESSAGE);
        else if (!(ANCHOR_FIELDS as readonly string[]).includes(cited.name))
          addIssue(out, where, `field does not exist: ${cited.name}`);
      }
      walk(value, here);
    }
  };
  walk(template, 'template');
  return out;
}

/**
 * `$container.*` (the container's pseudo-fields, decision 17 of #1901): before 4 `only allowed with formatVersion
 * 4`; in 4, a name that cannot be `width`, `height` or a set id is `field does not exist` (the library validator
 * checks the sets the specialization declares). Walks the template and the `sizing` (valid there too).
 */
function containerFieldIssues(
  version: unknown,
  root: unknown,
  rootPath: string,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = citedField(key, value);
      if (cited !== undefined && isContainerFieldName(cited.name)) {
        const where = `${here}${cited.suffix}`;
        if (!v4) addIssue(out, where, V4_ONLY_MESSAGE);
        else if (!isContainerFieldShape(cited.name))
          addIssue(out, where, `field does not exist: ${cited.name}`);
      }
      walk(value, here);
    }
  };
  walk(root, rootPath);
  return out;
}

/**
 * `$style.*` (the annotation's style, decision 23 of #4147): before 4 `only allowed with formatVersion 4`; in 4 only
 * `$style.name` exists (another name is `field does not exist`). Walks the template and the `sizing` (valid there too).
 */
function styleFieldIssues(
  version: unknown,
  root: unknown,
  rootPath: string,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = citedField(key, value);
      if (cited !== undefined && isStyleFieldName(cited.name)) {
        const where = `${here}${cited.suffix}`;
        if (!v4) addIssue(out, where, V4_ONLY_MESSAGE);
        else if (cited.name !== STYLE_NAME_FIELD)
          addIssue(out, where, `field does not exist: ${cited.name}`);
      }
      walk(value, here);
    }
  };
  walk(root, rootPath);
  return out;
}

/**
 * `$sibling.*` (the position among siblings, A4 of #5491): before 5 `only allowed with formatVersion 5`; in 5 only the
 * four names in `SIBLING_FIELDS` exist (another is `field does not exist: $sibling.foo`). Walks the template and the
 * `sizing` (valid there too).
 */
function siblingFieldIssues(
  version: unknown,
  root: unknown,
  rootPath: string,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v5 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_LAYOUT;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = citedField(key, value);
      if (cited !== undefined && isSiblingFieldName(cited.name)) {
        const where = `${here}${cited.suffix}`;
        if (!v5) addIssue(out, where, V5_ONLY_MESSAGE);
        else if (!(SIBLING_FIELDS as readonly string[]).includes(cited.name))
          addIssue(out, where, `field does not exist: ${cited.name}`);
      }
      walk(value, here);
    }
  };
  walk(root, rootPath);
  return out;
}

/**
 * `$slot.*` (what the nearest ancestor marking's slot offers, A2 of #5493): before 7 `only allowed with formatVersion 7`;
 * in 6 the name after the prefix must be shaped like a `provide` name (another is `field does not exist: $slot.`). Which
 * names an ancestor offers is not known here (it depends on the marking tree). Walks the template and the `sizing`
 * (valid there too).
 */
function slotFieldIssues(
  version: unknown,
  root: unknown,
  rootPath: string,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v7 =
    typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_SLOT_VALUES;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = citedField(key, value);
      if (cited !== undefined && isSlotFieldName(cited.name)) {
        const where = `${here}${cited.suffix}`;
        if (!v7) addIssue(out, where, V7_ONLY_MESSAGE);
        else if (!isSlotFieldShape(cited.name))
          addIssue(out, where, `field does not exist: ${cited.name}`);
      }
      walk(value, here);
    }
  };
  walk(root, rootPath);
  return out;
}

/**
 * `$author.*` and `$editor.*` (the marking's creator and last editor, decision 22 of #4196): before 4 `only allowed with
 * formatVersion 4`; in 4 only the six names exist (another, such as `$author.photo`, is `field does not exist`). Walks the
 * template and the `sizing` (valid there too).
 */
function authorshipFieldIssues(
  version: unknown,
  root: unknown,
  rootPath: string,
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const here = join(at, key);
      const cited = citedField(key, value);
      if (cited !== undefined && isAuthorshipFieldName(cited.name)) {
        const where = `${here}${cited.suffix}`;
        if (!v4) addIssue(out, where, V4_ONLY_MESSAGE);
        else if (!AUTHORSHIP_FIELDS.includes(cited.name))
          addIssue(out, where, `field does not exist: ${cited.name}`);
      }
      walk(value, here);
    }
  };
  walk(root, rootPath);
  return out;
}

/** The `component` node in a version before 4: `only allowed with formatVersion 4`, at the `type`'s path. */
function componentNodeVersionIssues(
  version: unknown,
  template: unknown,
): ComponentIssue[] {
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  return nodesOfTypes(template, 'template', ['component']).map((node) =>
    issueOf(node.path, V4_ONLY_MESSAGE),
  );
}

/** `drawingMode` on a `component` node or a `frame` in a version before 4: `only allowed with formatVersion 4`, at the key. */
function drawingModeVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  const out: ComponentIssue[] = [];
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if ((node.type === 'component' || node.type === 'frame') && 'drawingMode' in node)
      addIssue(out, join(at, 'drawingMode'), V4_ONLY_MESSAGE);
    if (Array.isArray(node.children))
      node.children.forEach((child: unknown, i) =>
        walk(child, `${join(at, 'children')}[${i}]`),
      );
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** A package image path in `src` (literal, or the results of a `$switch` or `$if`) in formatVersion 3: `only allowed with formatVersion 4`, at the `src` path. */
function imageSrcVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (version !== 3) return [];
  const out: ComponentIssue[] = [];
  const walk = (node: unknown, at: string): void => {
    if (!isRecord(node)) return;
    if (node.type === 'image') {
      const src = node.src;
      const literal = typeof src === 'string' && isPackageImagePath(src);
      if (literal || isPathExpression(src))
        addIssue(out, join(at, 'src'), V4_ONLY_MESSAGE);
    }
    if (Array.isArray(node.children))
      node.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (node.type === 'repeat') walk(node.template, join(at, 'template'));
  };
  walk(template, 'template');
  return out;
}

/** The `polyline` node in a version before 4: `only allowed with formatVersion 4`, at the `type`'s path. */
function polylineVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  return nodesOfTypes(template, 'template', ['polyline']).map((node) =>
    issueOf(node.path, V4_ONLY_MESSAGE),
  );
}

/** The `icon` node in a version before 4: `only allowed with formatVersion 4`, at the `type`'s path. */
function iconVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  return nodesOfTypes(template, 'template', ['icon']).map((node) =>
    issueOf(node.path, V4_ONLY_MESSAGE),
  );
}

/**
 * The generic v4 rule: for each node of the tree (`children` and the repeat's `template`) that
 * carries one of the `keys` (chains such as `['stroke', 'cap']`), in a version before 4, it
 * returns `only allowed with formatVersion 4` at the key's path. The following phases only add
 * chains to `V4_NODE_KEYS`. The `exprKeys` chains only count when the value is an expression
 * (an object with a `$…` operator): the literal stays valid in every version. `literals` are
 * new literal values of a key that already existed (`font.verticalAlign: "cap-middle"`); the
 * same value coming from an expression has no special case (it falls outside the version's set
 * in the drawing).
 */
export function v4OnlyKeyIssues(
  version: unknown,
  node: unknown,
  path: string,
  keys: readonly (readonly string[])[],
  exprKeys: readonly (readonly string[])[] = [],
  literals: readonly (readonly [readonly string[], string])[] = [],
): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return out;
  const walk = (n: unknown, at: string): void => {
    if (!isRecord(n)) return;
    const flag = (chain: readonly string[], exprOnly: boolean): void => {
      let cursor: unknown = n;
      for (const key of chain) cursor = isRecord(cursor) ? cursor[key] : undefined;
      if (cursor !== undefined && (!exprOnly || isExprObject(cursor)))
        addIssue(out, [at, ...chain].filter((x) => x !== '').join('.'), V4_ONLY_MESSAGE);
    };
    keys.forEach((chain) => flag(chain, false));
    exprKeys.forEach((chain) => flag(chain, true));
    for (const [chain, value] of literals) {
      let cursor: unknown = n;
      for (const key of chain) cursor = isRecord(cursor) ? cursor[key] : undefined;
      if (cursor === value)
        addIssue(out, [at, ...chain].filter((x) => x !== '').join('.'), V4_ONLY_MESSAGE);
    }
    if (Array.isArray(n.children))
      n.children.forEach((c: unknown, i) => walk(c, `${join(at, 'children')}[${i}]`));
    if (n.type === 'repeat') walk(n.template, join(at, 'template'));
  };
  walk(node, path);
  return out;
}

/** Paths of the nodes of the given types in the tree (through the frames' `children` and the repeats' `template`). */
function nodesOfTypes(
  node: unknown,
  path: string,
  types: readonly string[],
  found: { path: string; type: string }[] = [],
): { path: string; type: string }[] {
  if (!isRecord(node)) return found;
  if (typeof node.type === 'string' && types.includes(node.type)) {
    found.push({ path: join(path, 'type'), type: node.type });
  }
  if (Array.isArray(node.children)) {
    node.children.forEach((child: unknown, i) =>
      nodesOfTypes(child, `${join(path, 'children')}[${i}]`, types, found),
    );
  }
  if (node.type === 'repeat')
    nodesOfTypes(node.template, join(path, 'template'), types, found);
  return found;
}

// ---------------------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------------------

/** `{ width, height }` with positive numbers; returns the pair when valid. */
function checkDimensions(
  value: unknown,
  path: string,
  out: Ctx,
): { width: number; height: number } | null {
  if (!isRecord(value)) {
    add(out, path, 'expected an object { width, height }');
    return null;
  }
  checkKeys(value, ['width', 'height'], path, out);
  let valid = true;
  for (const key of ['width', 'height']) {
    const v = value[key];
    if (!isFiniteNumber(v) || v <= 0) {
      add(out, join(path, key), 'expected a positive number');
      valid = false;
    }
  }
  return valid ? { width: value.width as number, height: value.height as number } : null;
}

const ROOT_KEYS = [
  'format',
  'formatVersion',
  'id',
  'name',
  'description',
  'size',
  'minSize',
  'sizing',
  'weight',
  'weightFill',
  'screen',
  'anchor',
  'preview',
  'inherit',
  'template',
];

/** An axis of the already evaluated `sizing`: px (≥ 0), `"fill"`, `"hug"`, `"min-content"` or `"max-content"`. */
const checkSizingAxis = tokenCheck('number', (value, path, out) => {
  if (isFiniteNumber(value) && value >= 0) return;
  if (
    value === 'fill' ||
    value === 'fill-max' ||
    value === 'hug' ||
    isIntrinsicSize(value)
  )
    return;
  add(
    out,
    path,
    'expected a number greater than or equal to 0, "fill", "hug", "min-content" or "max-content"',
  );
});

/** The `sizing` is evaluated before measuring: `$size` and `$lines` do not exist yet. */
const SIZING_FORBIDDEN: Readonly<Record<string, string>> = {
  $size: '$size is not valid in sizing',
  $lines: '$lines is not valid in sizing',
};

function sizingForbiddenOps(value: unknown, path: string, out: Ctx): void {
  const found = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isRecord(node)) return;
    for (const [key, v] of Object.entries(node)) {
      if (Object.hasOwn(SIZING_FORBIDDEN, key)) found.add(key);
      walk(v);
    }
  };
  walk(value);
  for (const [op, message] of Object.entries(SIZING_FORBIDDEN))
    if (found.has(op)) add(out, path, message);
}

/**
 * `sizing`: `{ width?, height? }`, each axis px (≥ 0), `"fill"` or `"hug"`; in v4, also an
 * expression that yields one of them (evaluated with the instance's values).
 */
function checkSizing(value: unknown, path: string, v4: boolean, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object { width?, height? }');
  checkKeys(value, ['width', 'height'], path, out);
  for (const key of ['width', 'height'] as const) {
    if (!(key in value)) continue;
    const at = join(path, key);
    const axis = value[key];
    if (!v4 && (isExprObject(axis) || isIntrinsicSize(axis)))
      add(out, at, V4_ONLY_MESSAGE);
    else {
      withValueHint(out, `sizing.${key}`, axis, at, () =>
        checkExpr(axis, at, checkSizingAxis, out),
      );
      if (isExprObject(axis)) sizingForbiddenOps(axis, at, out);
    }
  }
}

/**
 * The root `weight` (v4 only): a number greater than 0 or an expression that yields one (evaluated with
 * the instance's values, so the container names are checked as in `sizing`).
 */
function checkRootWeight(value: unknown, version: unknown, out: Ctx): void {
  if (typeof version === 'number' && version < COMPONENT_FORMAT_VERSION_FIDELITY)
    return add(out, 'weight', V4_ONLY_MESSAGE);
  checkExpr(value, 'weight', checkPositiveNumber, out);
  rootExprIssues(value, version, 'weight', out);
}

/** The checks an instance-level root expression (`weight`, `weightFill`) shares: the forbidden operations and the reserved fields. */
function rootExprIssues(value: unknown, version: unknown, key: string, out: Ctx): void {
  if (isExprObject(value)) sizingForbiddenOps(value, key, out);
  out.issues.push(...containerFieldIssues(version, value, key));
  out.issues.push(...styleFieldIssues(version, value, key));
  out.issues.push(...siblingFieldIssues(version, value, key));
  out.issues.push(...slotFieldIssues(version, value, key));
  out.issues.push(...authorshipFieldIssues(version, value, key));
}

/** `screen` (v4 only, root only): an object with an optional `anchor`, from `SCREEN_ANCHORS`. */
function checkScreen(value: unknown, path: string, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(value, ['anchor'], path, out);
  if ('anchor' in value) oneOf(SCREEN_ANCHORS)(value.anchor, join(path, 'anchor'), out);
}

/** `anchor` (v4 only, root only): `side`, `align`, `offset { main, cross }` and, in v7, `flip`, all optional. */
function checkAnchor(value: unknown, path: string, version: unknown, out: Ctx): void {
  if (!isRecord(value)) return add(out, path, 'expected an object');
  checkKeys(value, ['side', 'align', 'offset', 'flip'], path, out);
  if ('flip' in value) checkAnchorFlip(value.flip, join(path, 'flip'), version, out);
  if ('side' in value) oneOf(ANCHOR_SIDES)(value.side, join(path, 'side'), out);
  if ('align' in value) oneOf(ANCHOR_ALIGNS)(value.align, join(path, 'align'), out);
  if (!('offset' in value)) return;
  const at = join(path, 'offset');
  const offset = value.offset;
  if (!isRecord(offset)) return add(out, at, 'expected an object');
  checkKeys(offset, ['main', 'cross'], at, out);
  for (const axis of ['main', 'cross'])
    if (axis in offset) checkOffsetAxis(offset[axis], join(at, axis), version, out);
}

/** `anchor.flip` (version 7): a boolean; an earlier version refuses it. */
function checkAnchorFlip(value: unknown, path: string, version: unknown, out: Ctx): void {
  if (typeof version === 'number' && version < COMPONENT_FORMAT_VERSION_SLOT_VALUES)
    return add(out, path, V7_ONLY_MESSAGE);
  checkBoolean(value, path, out);
}

/** An `anchor.offset` axis: a number or a numeric expression (evaluated with the instance's values, as `weight` is). */
function checkOffsetAxis(value: unknown, path: string, version: unknown, out: Ctx): void {
  checkExpr(value, path, checkNumber, out);
  if (!isExprObject(value)) return;
  sizingForbiddenOps(value, path, out);
  noContainerInOffset(value, path, out);
  out.issues.push(...styleFieldIssues(version, value, path));
  out.issues.push(...authorshipFieldIssues(version, value, path));
}

/** The offset is evaluated outside the drawing, where there is no container: `$container.*` would always be empty. */
function noContainerInOffset(value: unknown, path: string, out: Ctx): void {
  const walk = (node: unknown, at: string): void => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}[${i}]`));
    if (!isRecord(node)) return;
    for (const [key, v] of Object.entries(node)) {
      const cited = citedField(key, v);
      if (cited !== undefined && isContainerFieldName(cited.name))
        add(
          out,
          `${join(at, key)}${cited.suffix}`,
          '$container is not valid in anchor.offset',
        );
      walk(v, join(at, key));
    }
  };
  walk(value, path);
}

/** The file's problems and the `template` without `let` or `$var` (what the engine reads). */
interface Analysis {
  readonly issues: ComponentIssue[];
  readonly value: unknown;
  readonly rewrite: (path: string) => string;
}

const IDENTITY = (path: string): string => path;

/** The paths of a list of problems and references are replaced by those of the written file. */
function remapPaths(
  issues: ComponentIssue[],
  refs: TokenRef[] | null,
  rewrite: (path: string) => string,
): void {
  for (const issue of issues) issue.path = rewrite(issue.path);
  refs?.forEach((ref) => (ref.path = rewrite(ref.path)));
}

/**
 * Expands the variables (`let`/`$var`, v4) and checks the file. The expansion's problems
 * (undefined variable, cycle, name, ceiling) prevent checking the `template`; those of the rest
 * of the file go on. The problems' paths are those of the written file, with `$var(<name>)` in
 * the place of use.
 */
function analyze(input: unknown, refs: TokenRef[] | null): Analysis {
  if (!isRecord(input) || !('template' in input))
    return { issues: collectIssues(input, refs, input), value: input, rewrite: IDENTITY };
  const expansion = expandVariables(input.template);
  const failed = expansion.issues.length > 0;
  const checked = collectIssues(
    input,
    refs,
    failed ? undefined : expansion.value,
    !failed,
  );
  remapPaths(checked, refs, expansion.rewrite);
  const issues = [...checked, ...versionIssuesOfVariables(input)];
  for (const issue of expansion.issues)
    addIssue(issues, expansion.rewrite(issue.path), issue.message);
  const seen = new Set<string>();
  const unique = issues.filter((i) => {
    const key = `${i.path}\u0000${i.message}`;
    return !seen.has(key) && seen.add(key) !== undefined;
  });
  const same = failed || expansion.value === input.template;
  return {
    issues: unique,
    value: same ? input : { ...input, template: expansion.value },
    rewrite: expansion.rewrite,
  };
}

/** `let` and `$var` in a `formatVersion` before 4: `only allowed with formatVersion 4`. */
function versionIssuesOfVariables(input: Rec): ComponentIssue[] {
  const version = input.formatVersion;
  if (typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY)
    return [];
  return variableSyntaxPaths(input.template).map((at) => issueOf(at, V4_ONLY_MESSAGE));
}

/**
 * All the file's problems, with path and message separate; an empty list = valid.
 * `template` is the root's, already without `let` or `$var`; with `inspectTemplate` false the
 * template is not checked (the expansion failed).
 */
function collectIssues(
  input: unknown,
  refs: TokenRef[] | null,
  template: unknown,
  inspectTemplate = true,
): ComponentIssue[] {
  const issues: ComponentIssue[] = [];
  const out: Ctx = { issues, refs };
  if (!isRecord(input)) {
    add(out, 'component', 'expected an object');
    return issues;
  }
  checkKeys(input, ROOT_KEYS, '', out, 'instance');

  if (input.format !== COMPONENT_FORMAT)
    add(out, 'format', `expected "${COMPONENT_FORMAT}"`);
  const version = input.formatVersion;
  if (!(COMPONENT_FORMAT_VERSIONS as readonly unknown[]).includes(version))
    add(
      out,
      'formatVersion',
      `expected ${COMPONENT_FORMAT_VERSIONS.slice(0, -1).join(', ')} or ${COMPONENT_FORMAT_VERSIONS.at(-1)}`,
    );

  if (typeof input.id !== 'string' || !ID_PATTERN.test(input.id))
    add(out, 'id', 'expected text matching ^[a-z0-9][a-z0-9-_]*$');
  if (typeof input.name !== 'string' || input.name.trim() === '')
    add(out, 'name', 'expected non-empty text');
  if ('description' in input) checkString(input.description, 'description', out);

  let size: { width: number; height: number } | null = null;
  if (!('size' in input)) add(out, 'size', 'required field');
  else size = checkDimensions(input.size, 'size', out);

  if ('minSize' in input) {
    const min = checkDimensions(input.minSize, 'minSize', out);
    if (min && size && (min.width > size.width || min.height > size.height))
      add(out, 'minSize', 'cannot be greater than size');
  }

  if ('sizing' in input) {
    const v4 =
      typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
    checkSizing(input.sizing, 'sizing', v4, out);
    // Before 4 the expression itself is already refused; from 4 the container names are checked in it too.
    if (v4) {
      issues.push(...containerFieldIssues(version, input.sizing, 'sizing'));
      issues.push(...styleFieldIssues(version, input.sizing, 'sizing'));
      issues.push(...siblingFieldIssues(version, input.sizing, 'sizing'));
      issues.push(...slotFieldIssues(version, input.sizing, 'sizing'));
      issues.push(...authorshipFieldIssues(version, input.sizing, 'sizing'));
    }
  }

  if ('weight' in input) checkRootWeight(input.weight, version, out);
  if ('weightFill' in input) {
    checkBoolExpr(input.weightFill, 'weightFill', out);
    rootExprIssues(input.weightFill, version, 'weightFill', out);
    if (!('weight' in input)) add(out, 'weightFill', WEIGHT_FILL_MESSAGE);
  }

  if ('screen' in input) {
    checkScreen(input.screen, 'screen', out);
    if (typeof version === 'number' && version < COMPONENT_FORMAT_VERSION_FIDELITY)
      add(out, 'screen', V4_ONLY_MESSAGE);
  }

  if ('anchor' in input) {
    checkAnchor(input.anchor, 'anchor', version, out);
    if (typeof version === 'number' && version < COMPONENT_FORMAT_VERSION_FIDELITY)
      add(out, 'anchor', V4_ONLY_MESSAGE);
  }

  if ('preview' in input) {
    if (!isRecord(input.preview)) add(out, 'preview', 'expected an object');
    else
      for (const [key, v] of Object.entries(input.preview)) {
        if (Array.isArray(v))
          checkPreviewRows(v, join('preview', key), out, previewDepth(version));
        else if (isRecord(v))
          checkPreviewCell(v, join('preview', key), out, previewDepth(version));
        else if (v !== null && typeof v !== 'string' && !isFiniteNumber(v))
          add(
            out,
            join('preview', key),
            'expected text, a number or null (or a list of rows, in a table field)',
          );
      }
  }

  if ('inherit' in input) checkInherit(input.inherit, version, out);

  if (!('template' in input)) {
    add(out, 'template', 'required field');
  } else if (inspectTemplate) {
    const type = isRecord(template) ? template.type : undefined;
    if (type !== 'frame' && (NODE_TYPES as readonly unknown[]).includes(type))
      add(out, 'template.type', 'the root of the template must be of type "frame"');
    if (
      typeof version === 'number' &&
      version >= COMPONENT_FORMAT_VERSION_FIDELITY &&
      isRecord(template)
    )
      for (const key of ['rotation', 'overflow', 'position', 'overlay', 'ignorePadding'])
        if (key in template) add(out, `template.${key}`, 'not valid on the root');
    checkNode(template, 'template', out);
    checkGapNodes(template, out);
    if (version === 1) {
      for (const node of nodesOfTypes(template, 'template', ['repeat'])) {
        add(out, node.path, 'the repeat node only exists in formatVersion 2');
      }
    }
    issues.push(
      ...v4OnlyKeyIssues(
        version,
        template,
        'template',
        V4_NODE_KEYS,
        V4_EXPR_KEYS,
        V4_LITERAL_VALUES,
      ),
    );
    issues.push(...fillMaxVersionIssues(version, template, input.sizing));
    issues.push(...weightFillVersionIssues(version, template, input));
    issues.push(...provideToVersionIssues(version, template));
    issues.push(...scrollConditionVersionIssues(version, template));
    issues.push(...layoutV5KeyIssues(version, template));
    issues.push(...shadowListVersionIssues(version, template));
    issues.push(...innerShadowVersionIssues(version, template));
    issues.push(...keyExpressionVersionIssues(version, template));
    issues.push(...gradientVersionIssues(version, template));
    issues.push(...noneAlignVersionIssues(version, template));
    issues.push(...nestedRepeatIssues(version, template));
    issues.push(...tokenVersionIssues(version, template));
    issues.push(...paddingSpacingVersionIssues(version, template));
    issues.push(...negativeGapVersionIssues(version, template));
    issues.push(...numericVersionIssues(version, template));
    issues.push(...linesIssues(template));
    issues.push(...indexIssues(version, template));
    issues.push(...rowPseudoIssues(template));
    issues.push(...joinScopeIssues(template));
    issues.push(...sumScopeIssues(template));
    issues.push(...anchorFieldIssues(version, template));
    issues.push(...containerFieldIssues(version, template, 'template'));
    issues.push(...styleFieldIssues(version, template, 'template'));
    issues.push(...siblingFieldIssues(version, template, 'template'));
    issues.push(...slotFieldIssues(version, template, 'template'));
    issues.push(...authorshipFieldIssues(version, template, 'template'));
    if (version === 1 || version === 2) {
      for (const node of nodesOfTypes(template, 'template', ['image'])) {
        add(out, node.path, 'the image node only exists in formatVersion 3');
      }
    }
    issues.push(...imageSrcVersionIssues(version, template));
    issues.push(...iconVersionIssues(version, template));
    issues.push(...polylineVersionIssues(version, template));
    issues.push(...componentNodeVersionIssues(version, template));
    issues.push(...drawingModeVersionIssues(version, template));
    issues.push(...slotVersionIssues(version, template));
    issues.push(...slotNameIssues(version, template));
  }
  return issues;
}

// ---------------------------------------------------------------------------------------
// Named slots (v4): `id`, `fallback` and the box rule
// ---------------------------------------------------------------------------------------

/** A slot of the raw template with the path and its ancestors (root first), in depth, as `componentSlots` lists them. */
interface RawSlot {
  readonly node: Rec;
  readonly path: string;
  readonly ancestors: readonly { readonly node: Rec; readonly path: string }[];
}

function rawSlots(
  node: unknown,
  path: string,
  ancestors: RawSlot['ancestors'] = [],
  found: RawSlot[] = [],
): RawSlot[] {
  if (!isRecord(node)) return found;
  if (node.type === 'slot') {
    found.push({ node, path, ancestors });
    return found;
  }
  if (node.type !== 'frame' || !Array.isArray(node.children)) return found;
  const chain = [...ancestors, { node, path }];
  node.children.forEach((child: unknown, i) =>
    rawSlots(child, `${join(path, 'children')}[${i}]`, chain, found),
  );
  return found;
}

const isV4 = (version: unknown): boolean =>
  typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;

/** `id` and `fallback` of a slot in a version before 4: `only allowed with formatVersion 4`, at the key's path. */
function slotVersionIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (isV4(version)) return [];
  const out: ComponentIssue[] = [];
  for (const { node, path } of rawSlots(template, 'template'))
    for (const key of ['id', 'fallback'])
      if (key in node) addIssue(out, join(path, key), V4_ONLY_MESSAGE);
  return out;
}

/** The keys that make the slot's box and visibility, and so cannot cite a field of the default content. */
const SLOT_BOX_KEYS = [
  'visible',
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'anchors',
  'layout',
];

/** The template as the rest of it for one slot: without any `fallback` and without the box keys of that slot and its ancestors. */
function restForBox(node: unknown, chain: ReadonlySet<unknown>): unknown {
  if (!isRecord(node)) return node;
  const kept = Object.entries(node)
    .filter(([key]) => !(node.type === 'slot' && key === 'fallback'))
    .filter(([key]) => !(chain.has(node) && SLOT_BOX_KEYS.includes(key)))
    .map(([key, value]): [string, unknown] => [
      key,
      key === 'children' && Array.isArray(value)
        ? value.map((child: unknown) => restForBox(child, chain))
        : value,
    ]);
  return Object.fromEntries(kept);
}

/** The fields only the slot's `fallback` cites: not by the rest of the template, setting aside the box keys under check. */
function fallbackOnlyFields(template: unknown, slot: RawSlot): string[] {
  const chain = new Set<unknown>([slot.node, ...slot.ancestors.map((a) => a.node)]);
  const rest = referencedFields(restForBox(template, chain));
  return [...referencedFields(slot.node.fallback)].filter((field) => !rest.has(field));
}

/** The keys of the slot and of its ancestors that cite one of the default-content `fields`. */
function boxCitations(slot: RawSlot, fields: readonly string[]): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  for (const { node, path } of [...slot.ancestors, { node: slot.node, path: slot.path }])
    for (const key of SLOT_BOX_KEYS) {
      if (!(key in node)) continue;
      const cited = referencedFields(node[key]);
      for (const field of fields.filter((f) => cited.has(f)))
        addIssue(out, join(path, key), `${BOX_MESSAGE}: ${field}`);
    }
  return out;
}

const NEEDS_ID_MESSAGE = 'slot: with more than one slot, each one needs an id';
const BOX_MESSAGE = 'slot: the box cannot depend on a field of the default content';

/**
 * Slot rules of the v4 template: with more than one slot, each one needs an `id`, and it is unique
 * (`slot: repeated id: <id>`); the box and the visibility of a slot, and of its ancestors, cannot cite a
 * field that only the slot's `fallback` cites (a `visible` by `$has` of that field goes inside the
 * `fallback`). Before 4 none of it applies: two slots without `id` stay valid.
 */
function slotNameIssues(version: unknown, template: unknown): ComponentIssue[] {
  if (!isV4(version)) return [];
  const out: ComponentIssue[] = [];
  const slots = rawSlots(template, 'template');
  const seen = new Set<string>();
  for (const slot of slots) {
    const id = slot.node.id;
    if (id === undefined && slots.length > 1) addIssue(out, slot.path, NEEDS_ID_MESSAGE);
    if (typeof id !== 'string' || !SLOT_ID_PATTERN.test(id)) continue;
    if (seen.has(id)) addIssue(out, join(slot.path, 'id'), `slot: repeated id: ${id}`);
    seen.add(id);
  }
  return [...out, ...slotBoxIssues(template, slots)];
}

/** The box rule for every slot that has a `fallback`. */
function slotBoxIssues(template: unknown, slots: readonly RawSlot[]): ComponentIssue[] {
  const out: ComponentIssue[] = [];
  for (const slot of slots) {
    if (!isRecord(slot.node.fallback)) continue;
    const fields = fallbackOnlyFields(template, slot);
    if (fields.length > 0) out.push(...boxCitations(slot, fields));
  }
  return out;
}

/** How many levels of nested rows a `preview` row may carry: none before formatVersion 4, `NESTING_MAX_DEPTH` from it. */
function previewDepth(version: unknown): number {
  const v4 = typeof version === 'number' && version >= COMPONENT_FORMAT_VERSION_FIDELITY;
  return v4 ? NESTING_MAX_DEPTH : 1;
}

/**
 * Rows of a `table` field's `preview`: objects whose cells are text, a number, null, a nested table's rows (from
 * formatVersion 4; `depth` is how many levels the rows may still go down, the rows themselves included) or an
 * `object` column's plain object.
 */
function checkPreviewRows(rows: unknown[], path: string, out: Ctx, depth: number): void {
  rows.forEach((row, i) => {
    const at = `${path}[${i}]`;
    if (!isRecord(row)) return add(out, at, 'expected an object (a row)');
    for (const [column, v] of Object.entries(row))
      checkPreviewCell(v, join(at, column), out, depth);
  });
}

/** A value inside a preview row or an `object` field's preview: a leaf, a list of rows (a table) or an object (its inner values). */
function checkPreviewCell(v: unknown, path: string, out: Ctx, depth: number): void {
  if (Array.isArray(v) && depth > 1) checkPreviewRows(v, path, out, depth - 1);
  else if (isRecord(v) && !Array.isArray(v) && depth >= 1)
    checkPreviewObject(v, path, out, depth - 1);
  else if (v !== null && typeof v !== 'string' && !isFiniteNumber(v))
    add(out, path, 'expected text, a number or null');
}

/**
 * The inner values of an `object` field's preview (`depth` is what is left after the object itself, so objects and
 * tables share the cap `previewDepth`): a list inside is a table's rows.
 */
function checkPreviewObject(
  object: Record<string, unknown>,
  path: string,
  out: Ctx,
  depth: number,
): void {
  for (const [key, inner] of Object.entries(object)) {
    const at = join(path, key);
    if (Array.isArray(inner)) checkPreviewRows(inner, at, out, depth);
    else checkPreviewCell(inner, at, out, depth);
  }
}

function formatIssue(issue: ComponentIssue): string {
  return issue.path ? `${issue.path}: ${issue.message}` : issue.message;
}

/** All the file's problems, each one `"<path>: <message>"`; an empty list = valid. */
export function validateComponent(input: unknown): string[] {
  return analyze(input, null).issues.map(formatIssue);
}

/** Validates an already parsed JSON (does not throw). */
export function parseComponent(input: unknown): ComponentParseResult {
  const refs: TokenRef[] = [];
  const { issues, value, rewrite } = analyze(input, refs);
  if (issues.length > 0) return { ok: false, issues, errors: issues.map(formatIssue) };
  const component = value as ComponentFile;
  const warnings = collectWarnings(component.template, 'template');
  for (const warning of warnings) warning.path = rewrite(warning.path);
  return { ok: true, component, warnings, tokenRefs: refs, rewrite };
}

/** Warning for a literal `family` (in the node's `font` or in a run) that CSS does not accept. */
function familyWarning(holder: unknown, path: string): ComponentIssue[] {
  const family = isRecord(holder) ? holder.family : undefined;
  if (typeof family !== 'string' || isValidFontFamily(family)) return [];
  return [
    issueOf(
      join(path, 'family'),
      `font family not valid for CSS (${JSON.stringify(family)}): the text falls back to sans-serif`,
    ),
  ];
}

/** Warning for a literal color text that the format does not know (`banana`, `red`); expressions pass. */
function colorWarning(value: unknown, path: string): ComponentIssue[] {
  if (typeof value !== 'string' || isFormatColor(value)) return [];
  return [
    issueOf(
      path,
      `not a color of the format: ${JSON.stringify(value)} (use #rrggbb, rgb(), hsl(), transparent or none)`,
    ),
  ];
}

/** The literal color texts of a `fill`: the text itself or each stop of a gradient. */
function fillColorWarnings(fill: unknown, path: string): ComponentIssue[] {
  if (typeof fill === 'string') return colorWarning(fill, path);
  const stops = isRecord(fill) && Array.isArray(fill.stops) ? fill.stops : [];
  return stops.flatMap((stop: unknown, i) =>
    isRecord(stop) ? colorWarning(stop.color, `${join(path, 'stops')}[${i}].color`) : [],
  );
}

/** `shadow.color`, in the object and in each item of a list. */
function shadowColorWarnings(shadow: unknown, path: string): ComponentIssue[] {
  if (Array.isArray(shadow))
    return shadow.flatMap((item: unknown, i) =>
      shadowColorWarnings(item, `${path}[${i}]`),
    );
  return isRecord(shadow) ? colorWarning(shadow.color, join(path, 'color')) : [];
}

/** The literal colors of one node (not of its children): fill, stroke, color, shadow and runs. */
function nodeColorWarnings(
  node: Record<string, unknown>,
  path: string,
): ComponentIssue[] {
  const out = [
    ...fillColorWarnings(node.fill, join(path, 'fill')),
    ...colorWarning(node.color, join(path, 'color')),
    ...shadowColorWarnings(node.shadow, join(path, 'shadow')),
  ];
  if (isRecord(node.stroke))
    out.push(...colorWarning(node.stroke.color, join(path, 'stroke.color')));
  if (Array.isArray(node.runs))
    node.runs.forEach((item: unknown, i) => {
      const base = `${join(path, 'runs')}[${i}]`;
      for (const { run, at } of runItemRuns(item, base)) {
        if (!isRecord(run)) continue;
        out.push(
          ...colorWarning(run.color, join(at, 'color')),
          ...colorWarning(run.background, join(at, 'background')),
        );
      }
    });
  return out;
}

/**
 * Warnings (not errors): a literal `font.family` (or `runs[i].family`) that CSS does not accept (the
 * drawing falls back to `sans-serif`), and a literal color that the format does not know. Expressions
 * are not checked here.
 */
function collectWarnings(node: unknown, path: string): ComponentIssue[] {
  if (!isRecord(node)) return [];
  const out: ComponentIssue[] = nodeColorWarnings(node, path);
  out.push(...familyWarning(node.font, join(path, 'font')));
  if (node.type === 'text' && node.fill !== undefined)
    out.push(
      issueOf(
        join(path, 'fill'),
        'fill does nothing on a text node; the text color is color',
      ),
    );
  if (Array.isArray(node.runs))
    node.runs.forEach((item: unknown, i) => {
      const at = `${join(path, 'runs')}[${i}]`;
      for (const branch of runItemRuns(item, at))
        out.push(...familyWarning(branch.run, branch.at));
    });
  const children = Array.isArray(node.children) ? node.children : [];
  children.forEach((child: unknown, i) =>
    out.push(...collectWarnings(child, `${join(path, 'children')}[${i}]`)),
  );
  if (node.template !== undefined)
    out.push(...collectWarnings(node.template, join(path, 'template')));
  if (node.type === 'slot' && node.fallback !== undefined)
    out.push(...collectWarnings(node.fallback, join(path, 'fallback')));
  return out;
}

/** Reads the JSON text of a component file (invalid JSON becomes an issue with an empty path). */
export function parseComponentText(text: string): ComponentParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const issues: ComponentIssue[] = [
      {
        path: '',
        message: `invalid JSON: ${message}`,
        code: 'library.invalidJson',
        params: { detail: message },
      },
    ];
    return { ok: false, issues, errors: issues.map(formatIssue) };
  }
  return parseComponent(json);
}

/**
 * Field keys cited anywhere in the template, in the root `weight` and in the root `sizing`, sorted and
 * without repetition (a field only the `sizing` reads still changes the drawing: it sets the size).
 */
export function collectFieldKeys(component: ComponentFile): string[] {
  const keys = referencedFields(component.template);
  referencedFields(component.weight, keys);
  referencedFields(component.weightFill, keys);
  referencedFields(component.sizing, keys);
  referencedFields(component.anchor?.offset?.main, keys);
  referencedFields(component.anchor?.offset?.cross, keys);
  return [...keys].sort();
}

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import { specSchema } from '../../src/model/spec';

/**
 * Helper of the examples coverage guard (`featureCoverage.test.ts`): lists the features
 * of the specialization and component formats and says which ones an example file uses.
 * A feature is a text: a key path (`a[].b`, `{}` for the free keys of a `record`) or
 * an accepted value (`a[].b=value`). The specialization ones come from `specSchema`; the
 * component ones are an explicit list (the format is read by hand in `parseComponent.ts`).
 */

type Rec = Record<string, unknown>;
type Zod = z.ZodType;
type Def = Rec & { type: string };

const isRec = (v: unknown): v is Rec =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const defOf = (schema: Zod): Def =>
  (schema as unknown as { _zod: { def: Def } })._zod.def;

// ---------------------------------------------------------------------------------------
// Arquivos
// ---------------------------------------------------------------------------------------

export function listJsonFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listJsonFiles(full));
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

export function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8')) as unknown;
}

export type FileKind = 'spec' | 'component' | 'other';

export function classify(data: unknown): FileKind {
  if (!isRec(data)) return 'other';
  if (data.format === 'mapping-spec' || data.format === 'mapeador-spec') return 'spec';
  if (data.format === 'mapping-component') return 'component';
  return 'other';
}

// ---------------------------------------------------------------------------------------
// Specialization: walks the schema (zod 4), with or without a datum
// ---------------------------------------------------------------------------------------

/** Fields of a `table` column that make no sense in a column (the schema accepts them). */
const COLUMN_SKIP = new Set(['columns', 'rowLabel', 'tags', 'platforms']);

/** "No datum" mark: walks the whole schema. */
const ALL = Symbol('all');

function unwrap(schema: Zod): Zod {
  let current = schema;
  for (;;) {
    const def = defOf(current);
    if (
      ['optional', 'nullable', 'default', 'prefault', 'nonoptional', 'readonly'].includes(
        def.type,
      )
    ) {
      current = def.innerType as Zod;
    } else if (def.type === 'pipe') current = def.in as Zod;
    else return current;
  }
}

/**
 * Walks `schema`. With `ALL`, emits every possible path and value; with a datum, only the ones the
 * datum uses. `format` and `formatVersion` go in only as a path (the literals are ignored).
 */
function visit(
  schema: Zod,
  data: unknown,
  path: string,
  out: Set<string>,
  skip: ReadonlySet<string> = new Set(),
): void {
  const inner = unwrap(schema);
  const def = defOf(inner);
  const all = data === ALL;
  switch (def.type) {
    case 'object': {
      if (!all && !isRec(data)) return;
      const shape = def.shape as Record<string, Zod>;
      for (const [key, child] of Object.entries(shape)) {
        if (skip.has(key)) continue;
        if (!all && !(key in (data as Rec))) continue;
        const p = path === '' ? key : `${path}.${key}`;
        out.add(p);
        if (path === '' && (key === 'format' || key === 'formatVersion')) continue;
        const value = all ? ALL : (data as Rec)[key];
        const childDef = defOf(unwrap(child));
        if (
          key === 'columns' &&
          childDef.type === 'array' &&
          defOf(childDef.element as Zod).type === 'unknown'
        ) {
          // the columns are read by the same shape as the field (`fieldShape`), but the schema
          // declares them as `unknown[]`: walks the shape of the field itself, without the table keys
          const items = all ? [ALL] : Array.isArray(value) ? value : [];
          for (const item of items) visit(inner, item, `${p}[]`, out, COLUMN_SKIP);
          continue;
        }
        visit(child, value, p, out);
      }
      return;
    }
    case 'array': {
      const items = all ? [ALL] : Array.isArray(data) ? data : [];
      for (const item of items) visit(def.element as Zod, item, `${path}[]`, out);
      return;
    }
    case 'tuple':
      return;
    case 'union':
      for (const option of def.options as Zod[]) visit(option, data, path, out);
      return;
    case 'record': {
      const values = all ? [ALL] : isRec(data) ? Object.values(data) : [];
      for (const value of values) visit(def.valueType as Zod, value, `${path}{}`, out);
      return;
    }
    case 'enum': {
      for (const value of Object.values(def.entries as Record<string, string>)) {
        if (all || data === value) out.add(`${path}=${value}`);
      }
      return;
    }
    case 'literal': {
      if (path === 'format' || path === 'formatVersion') return;
      for (const value of def.values as unknown[]) {
        if (all || data === value) out.add(`${path}=${String(value)}`);
      }
      return;
    }
    default:
      return;
  }
}

/**
 * `origins` is `z.unknown()` in the schema (validated by `parseOrigins`, in
 * `src/model/components/origin.ts`): the features are kept by hand here. An "origin value"
 * (`ValueSource`) is a literal or `{ path, values?, default? }`.
 */
export const ORIGIN_FEATURES = [
  'origins[]',
  'origins[].system',
  'origins[].name',
  'origins[].kind',
  'origins[].kind=measured',
  'origins[].node',
  'origins[].node.type',
  'origins[].node.props',
  'origins[].node.children',
  'origins[].screen',
  'origins[].screen.id',
  'origins[].screen.name',
  'origins[].screen.width',
  'origins[].screen.height',
  'origins[].screen.background',
  'origins[].screen.roots',
  'origins[].screen.roots[].path',
  'origins[].screen.roots[].anchor',
  'origins[].screen.roots[].margin',
  'origins[].screen.roots[].scrim',
  'origins[].booleans',
  'origins[].booleans.true',
  'origins[].booleans.false',
  'origins[].examples',
  'origins[].examples[].name',
  'origins[].examples[].file',
  'origins[].valueSource=literal',
  'origins[].valueSource.path',
  'origins[].valueSource.values',
  'origins[].valueSource.default',
];

function originFeatures(origins: unknown, out: Set<string>): void {
  if (!Array.isArray(origins)) return;
  const add = (feature: string): void => void out.add(feature);
  const valueSource = (value: unknown): void => {
    if (value === undefined) return;
    if (!isRec(value)) return add('origins[].valueSource=literal');
    for (const key of ['path', 'values', 'default']) {
      if (key in value) add(`origins[].valueSource.${key}`);
    }
  };
  const keys = (prefix: string, value: unknown, names: readonly string[]): void => {
    if (!isRec(value)) return;
    for (const name of names) if (name in value) add(`${prefix}.${name}`);
  };
  for (const origin of origins) {
    if (!isRec(origin)) continue;
    add('origins[]');
    keys('origins[]', origin, [
      'system',
      'name',
      'kind',
      'node',
      'screen',
      'booleans',
      'examples',
    ]);
    if (origin.kind === 'measured') add('origins[].kind=measured');
    keys('origins[].node', origin.node, ['type', 'props', 'children']);
    keys('origins[].booleans', origin.booleans, ['true', 'false']);
    if (Array.isArray(origin.examples)) {
      for (const example of origin.examples) {
        keys('origins[].examples[]', example, ['name', 'file']);
      }
    }
    const screen = origin.screen;
    if (!isRec(screen)) continue;
    keys('origins[].screen', screen, [
      'id',
      'name',
      'width',
      'height',
      'background',
      'roots',
    ]);
    for (const key of ['id', 'name', 'width', 'height', 'background']) {
      valueSource(screen[key]);
    }
    if (Array.isArray(screen.roots)) {
      for (const root of screen.roots) {
        keys('origins[].screen.roots[]', root, ['path', 'anchor', 'margin', 'scrim']);
        if (isRec(root)) {
          valueSource(root.anchor);
          valueSource(root.margin);
        }
      }
    }
  }
}

/**
 * `except` of a slot's `accepts` clause (`formatVersion` 26): the clause is a `z.custom` the schema
 * visitor cannot walk, so the key is listed here, like the `origins` ones.
 */
const SLOT_EXCEPT_FEATURE = 'layers[].annotationTypes[].slots[].accepts[].except';

function slotFeatures(data: Record<string, unknown>, out: Set<string>): void {
  const layers = Array.isArray(data.layers) ? data.layers : [];
  for (const layer of layers) {
    const types =
      isRec(layer) && Array.isArray(layer.annotationTypes) ? layer.annotationTypes : [];
    for (const type of types) {
      const slots = isRec(type) && Array.isArray(type.slots) ? type.slots : [];
      for (const slot of slots) {
        const accepts = isRec(slot) && Array.isArray(slot.accepts) ? slot.accepts : [];
        if (accepts.some((item) => isRec(item) && 'except' in item)) {
          out.add(SLOT_EXCEPT_FEATURE);
        }
      }
    }
  }
}

/** All the specialization features: the whole schema plus the `origins` ones. */
export function specFeatureList(): string[] {
  const out = new Set<string>();
  visit(specSchema as unknown as Zod, ALL, '', out);
  for (const feature of ORIGIN_FEATURES) out.add(feature);
  out.add(SLOT_EXCEPT_FEATURE);
  return [...out].sort();
}

/** The specialization features that a file uses. */
export function specFeaturesUsed(data: unknown): Set<string> {
  const out = new Set<string>();
  visit(specSchema as unknown as Zod, data, '', out);
  if (isRec(data)) {
    originFeatures(data.origins, out);
    slotFeatures(data, out);
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Component: explicit list (docs/COMPONENT-FORMAT.md and parseComponent.ts)
// ---------------------------------------------------------------------------------------

export const NODE_TYPES = [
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
export const EXPR_OPS = [
  '$field',
  '$if',
  '$switch',
  '$concat',
  '$join',
  '$sum',
  '$token',
  '$tokenNamed',
  '$placeholder',
  '$inkOn',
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
  '$length',
  '$charAt',
  '$slice',
  '$upper',
  '$lower',
  '$trim',
] as const;
export const CONDITION_OPS = [
  '$field',
  '$eq',
  '$has',
  '$not',
  '$and',
  '$or',
  '$direction',
  '$startsWith',
  '$valueKind',
] as const;
export const ROOT_KEYS = [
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
] as const;
/** Keys common to every node (except `type`). */
export const BASE_KEYS = [
  'name',
  'visible',
  'opacity',
  'rotation',
  'scale',
  'filter',
  'blendMode',
  'ignorePadding',
  'overlay',
  'action',
  'width',
  'height',
  'anchors',
  'fill',
  'stroke',
  'shadow',
  'cornerRadius',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'span',
  'weight',
  'weightFill',
  'direction',
  'overflow',
  'position',
] as const;
/** Keys of each node type, besides the common ones. */
export const EXTRA_KEYS: Record<(typeof NODE_TYPES)[number], readonly string[]> = {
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
    'provide',
    'provideTo',
    'clip',
    'id',
    'fallback',
    'childOverflow',
  ],
  repeat: [
    'field',
    'count',
    'columns',
    'tags',
    'direction',
    'gap',
    'distribute',
    'layout',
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
/** `repeat` only accepts these common keys: the drawing belongs to the `template` of each row. */
export const REPEAT_BASE_KEYS = [
  'name',
  'visible',
  'opacity',
  'rotation',
  'scale',
  'filter',
  'blendMode',
  'ignorePadding',
  'overlay',
  'width',
  'height',
  'anchors',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'span',
  'weight',
  'weightFill',
  'direction',
  'position',
];

const ANCHOR_KEYS = [
  'left',
  'right',
  'top',
  'bottom',
  'centerX',
  'centerY',
  'start',
  'end',
] as const;
const LAYOUT_KEYS = ['gap', 'padding', 'align', 'justify'] as const;
const STROKE_KEYS = ['color', 'width', 'align', 'dash', 'scale', 'cornerRadius'] as const;
const FILTER_KEYS = ['grayscale'] as const;
const SHADOW_KEYS = ['color', 'x', 'y', 'blur', 'inner'] as const;
const FONT_KEYS = [
  'family',
  'size',
  'weight',
  'italic',
  'lineHeight',
  'letterSpacing',
  'align',
  'verticalAlign',
  'decoration',
  'decorationStyle',
  'wrap',
  'ellipsis',
  'maxLines',
  'fit',
  'fitSizes',
] as const;
/** Chaves de um trecho de texto rico (`runs[]`, formatVersion 4). */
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
  'icon',
  'baselineShift',
  'markdown',
  'markup',
  'format',
] as const;
const ENUM_VALUES = {
  'layout.type': ['none', 'row', 'column'],
  'layout.align': ['start', 'center', 'end', 'stretch'],
  'layout.justify': ['start', 'center', 'end', 'space-between'],
  'stroke.align': ['inside', 'center', 'outside'],
  'font.align': ['left', 'center', 'right'],
  'font.verticalAlign': ['top', 'middle', 'bottom'],
  'font.decoration': ['none', 'underline', 'line-through'],
  'path.fillRule': ['nonzero', 'evenodd'],
  'image.fit': ['cover', 'contain', 'fill'],
  'repeat.direction': ['column', 'row'],
} as const;
/** A literal `image.src` that cites a package image: not a URL and ending in an image extension. */
const PACKAGE_IMAGE_PATH = /^(?!https?:).*\.(png|jpe?g|webp)$/i;
/** Shapes of a value: `size` (width/height of the node), `padding`, `fill`, `cornerRadius` etc. */
const SHAPE_FEATURES = [
  'size=px',
  'size=fill',
  'size=hug',
  'size=percent',
  'sizing=px',
  'sizing=fill',
  'sizing=hug',
  'sizing=token',
  'layout.padding=number',
  'layout.padding=pair',
  'layout.padding=quad',
  'layout.padding=item-expression',
  'layout.tracks=list',
  'layout.track=px',
  'layout.track=fr',
  'layout.track=hug',
  'font.letterSpacing=percent',
  'fill=color',
  'fill=none',
  'fill=gradient',
  'fill=gradient.linear',
  'fill=gradient.radial',
  'fill=gradient.angular',
  'fill=gradient.expression',
  'cornerRadius=number',
  'cornerRadius=quad',
  'image.src=literal',
  'image.src=$field',
  'image.src=package',
  'image.src=$switch',
  'root.preview=table',
  'root.anchor.align=corner-end',
  'expr.$field.default',
  'expr.$if.else',
  'expr.$switch.default',
];

/** Todos os recursos do componente, na ordem de leitura do formato. */
export function componentFeatureList(): string[] {
  const out = new Set<string>();
  for (const key of ROOT_KEYS) {
    if (key !== 'format' && key !== 'formatVersion') out.add(`root.${key}`);
  }
  for (const type of NODE_TYPES) {
    out.add(`node.${type}`);
    for (const key of EXTRA_KEYS[type]) out.add(`node.${type}.${key}`);
  }
  for (const key of BASE_KEYS) out.add(`node.${key}`);
  for (const key of ANCHOR_KEYS) out.add(`anchors.${key}`);
  for (const key of LAYOUT_KEYS) out.add(`layout.${key}`);
  for (const key of STROKE_KEYS) out.add(`stroke.${key}`);
  for (const key of FILTER_KEYS) out.add(`filter.${key}`);
  for (const key of SHADOW_KEYS) out.add(`shadow.${key}`);
  for (const key of FONT_KEYS) out.add(`font.${key}`);
  for (const key of RUN_KEYS) out.add(`run.${key}`);
  for (const [group, values] of Object.entries(ENUM_VALUES)) {
    for (const value of values) out.add(`${group}=${value}`);
  }
  for (const op of EXPR_OPS) out.add(`expr.${op}`);
  for (const op of CONDITION_OPS) out.add(`cond.${op}`);
  for (const feature of SHAPE_FEATURES) out.add(feature);
  return [...out].sort();
}

const DIRECT_CONDITION_OPS: readonly string[] = ['$eq', '$has', '$not', '$and', '$or'];

/** The leaves of an expression (the literal or object of each branch), without the operators. */
function leaves(expr: unknown): unknown[] {
  if (isRec(expr)) {
    if ('$if' in expr) return [...leaves(expr.then), ...leaves(expr.else)];
    if ('$switch' in expr) {
      const cases = isRec(expr.cases) ? Object.values(expr.cases) : [];
      return [...cases.flatMap(leaves), ...leaves(expr.default)];
    }
    if ('$field' in expr) return leaves(expr.default);
    if ('$concat' in expr) return [];
  }
  return expr === undefined ? [] : [expr];
}

function sizeFeature(value: unknown, prefix: 'size' | 'sizing'): string | undefined {
  if (typeof value === 'number') return `${prefix}=px`;
  if (value === 'fill' || value === 'hug') return `${prefix}=${value}`;
  if (typeof value === 'string' && prefix === 'size') return 'size=percent';
  return undefined;
}

/** The text operations (TX1 of #3288): each one is detected and its operands are walked. */
const TEXT_OP_KEYS = ['$length', '$charAt', '$slice', '$upper', '$lower', '$trim'];

/** Expression and condition operators anywhere in the value. */
function exprFeatures(value: unknown, out: Set<string>, inCondition = false): void {
  if (Array.isArray(value)) {
    for (const item of value) exprFeatures(item, out, inCondition);
    return;
  }
  if (!isRec(value)) return;
  if (inCondition || Object.keys(value).some((k) => DIRECT_CONDITION_OPS.includes(k))) {
    for (const op of CONDITION_OPS) if (op in value) out.add(`cond.${op}`);
    // A measured operand of a comparison (`{ "$gt": [{ "$lines": "x" }, 1] }`) is a use of the operator too.
    for (const operand of Object.values(value).flat())
      if (isRec(operand) && '$lines' in operand) out.add('expr.$lines');
    if ('$not' in value) exprFeatures(value.$not, out, true);
    for (const op of ['$and', '$or']) {
      if (Array.isArray(value[op])) {
        for (const item of value[op] as unknown[]) exprFeatures(item, out, true);
      }
    }
    return;
  }
  if ('$if' in value) {
    out.add('expr.$if');
    if ('else' in value) out.add('expr.$if.else');
    exprFeatures(value.$if, out, true);
    exprFeatures(value.then, out);
    exprFeatures(value.else, out);
    return;
  }
  if ('$switch' in value) {
    out.add('expr.$switch');
    if ('default' in value) out.add('expr.$switch.default');
    exprFeatures(value.cases, out);
    exprFeatures(value.default, out);
    return;
  }
  if ('$provided' in value) {
    out.add('expr.$provided');
    exprFeatures(value.default, out);
    return;
  }
  if ('$concat' in value) {
    out.add('expr.$concat');
    exprFeatures(value.$concat, out);
    return;
  }
  if ('$join' in value) {
    out.add('expr.$join');
    if (isRec(value.$join)) exprFeatures(value.$join.template, out);
    return;
  }
  if ('$sum' in value) {
    out.add('expr.$sum');
    if (isRec(value.$sum)) exprFeatures(value.$sum.template, out);
    return;
  }
  for (const op of TEXT_OP_KEYS) {
    if (!(op in value)) continue;
    out.add(`expr.${op}`);
    exprFeatures(value[op], out);
    return;
  }
  for (const op of ['$rows', '$size', '$lines']) if (op in value) out.add(`expr.${op}`);
  if ('$field' in value) {
    out.add('expr.$field');
    if ('default' in value) out.add('expr.$field.default');
    return;
  }
  for (const item of Object.values(value)) exprFeatures(item, out);
}

function recordKeys(
  prefix: string,
  value: unknown,
  keys: readonly string[],
  out: Set<string>,
) {
  // A list (a `shadow` list) counts each item.
  if (Array.isArray(value)) {
    for (const item of value) recordKeys(prefix, item, keys, out);
    return;
  }
  if (!isRec(value)) return;
  for (const key of keys) if (key in value) out.add(`${prefix}.${key}`);
}

function layoutFeatures(layout: unknown, out: Set<string>): void {
  if (!isRec(layout)) return;
  if (typeof layout.type === 'string') out.add(`layout.type=${layout.type}`);
  recordKeys('layout', layout, LAYOUT_KEYS, out);
  for (const key of ['align', 'justify'] as const) {
    for (const leaf of leaves(layout[key])) out.add(`layout.${key}=${String(leaf)}`);
  }
  for (const leaf of leaves(layout.padding)) {
    if (typeof leaf === 'number') out.add('layout.padding=number');
    else if (Array.isArray(leaf)) {
      out.add(leaf.length === 2 ? 'layout.padding=pair' : 'layout.padding=quad');
      if (leaf.some(isRec)) out.add('layout.padding=item-expression');
    }
  }
  // the grid's `columns`/`rows` as a track list (formatVersion 4): px, `"<n>fr"` and `"hug"` items
  for (const key of ['columns', 'rows'] as const) {
    for (const leaf of leaves(layout[key])) {
      if (!Array.isArray(leaf)) continue;
      out.add('layout.tracks=list');
      for (const track of leaf) {
        if (typeof track === 'number') out.add('layout.track=px');
        else if (track === 'hug') out.add('layout.track=hug');
        else if (typeof track === 'string' && track.endsWith('fr'))
          out.add('layout.track=fr');
      }
    }
  }
}

function nodeFeatures(node: unknown, out: Set<string>): void {
  if (!isRec(node) || typeof node.type !== 'string') return;
  const type = node.type;
  out.add(`node.${type}`);
  for (const key of Object.keys(node)) {
    if (key === 'type') continue;
    // The `direction` of `repeat` is the stacking of the rows (`row`/`column`), not the reading
    // direction of the common key: it counts as a key of `repeat` itself.
    const common =
      (BASE_KEYS as readonly string[]).includes(key) &&
      !(type === 'repeat' && key === 'direction');
    out.add(common ? `node.${key}` : `node.${type}.${key}`);
  }
  for (const axis of ['width', 'height'] as const) {
    const feature = sizeFeature(node[axis], 'size');
    if (feature) out.add(feature);
  }
  recordKeys('anchors', node.anchors, ANCHOR_KEYS, out);
  recordKeys('stroke', node.stroke, STROKE_KEYS, out);
  recordKeys('filter', node.filter, FILTER_KEYS, out);
  recordKeys('shadow', node.shadow, SHADOW_KEYS, out);
  recordKeys('font', node.font, FONT_KEYS, out);
  if (Array.isArray(node.runs))
    for (const run of node.runs) recordKeys('run', run, RUN_KEYS, out);
  if (isRec(node.stroke)) {
    for (const leaf of leaves(node.stroke.align)) out.add(`stroke.align=${String(leaf)}`);
  }
  if (isRec(node.font)) {
    for (const leaf of leaves(node.font.letterSpacing))
      if (typeof leaf === 'string' && leaf.endsWith('%'))
        out.add('font.letterSpacing=percent');
    for (const key of ['align', 'verticalAlign', 'decoration'] as const) {
      for (const leaf of leaves(node.font[key])) out.add(`font.${key}=${String(leaf)}`);
    }
  }
  for (const leaf of leaves(node.fill)) {
    if (leaf === 'none') out.add('fill=none');
    else if (typeof leaf === 'string') out.add('fill=color');
    else if (isRec(leaf)) {
      out.add('fill=gradient');
      if (typeof leaf.type === 'string') out.add(`fill=gradient.${leaf.type}`);
    }
  }
  // a gradient that is the result of an expression (`$switch`/`$if`) in `fill`
  if (isRec(node.fill) && !('type' in node.fill)) {
    if (leaves(node.fill).some((leaf) => isRec(leaf) && 'stops' in leaf))
      out.add('fill=gradient.expression');
  }
  for (const leaf of leaves(node.cornerRadius)) {
    if (typeof leaf === 'number') out.add('cornerRadius=number');
    else if (Array.isArray(leaf)) out.add('cornerRadius=quad');
  }
  layoutFeatures(node.layout, out);
  for (const key of ['fillRule', 'fit', 'direction'] as const) {
    if (typeof node[key] === 'string') {
      const group = type === 'path' ? 'path' : type === 'image' ? 'image' : 'repeat';
      out.add(`${group}.${key}=${node[key]}`);
    }
  }
  if (type === 'image') {
    if (typeof node.src === 'string') {
      // a package image path (not an `https://` URL) is `package`; any other literal is a URL
      out.add(
        PACKAGE_IMAGE_PATH.test(node.src) ? 'image.src=package' : 'image.src=literal',
      );
    } else if (isRec(node.src) && '$field' in node.src) out.add('image.src=$field');
    else if (isRec(node.src) && ('$switch' in node.src || '$if' in node.src)) {
      out.add('image.src=$switch');
    }
  }
  // expressions and conditions in the node attributes (not in the children, visited below)
  const { children, template, fallback, ...rest } = node;
  exprFeatures(rest, out);
  if (Array.isArray(children)) for (const child of children) nodeFeatures(child, out);
  if (template !== undefined) nodeFeatures(template, out);
  // The default content of a slot (formatVersion 4) is a node tree like the children.
  if (fallback !== undefined) nodeFeatures(fallback, out);
}

/** Os recursos do componente que um arquivo usa. */
export function componentFeaturesUsed(data: unknown): Set<string> {
  const out = new Set<string>();
  if (!isRec(data)) return out;
  for (const key of ROOT_KEYS) {
    if (key !== 'format' && key !== 'formatVersion' && key in data)
      out.add(`root.${key}`);
  }
  if (isRec(data.sizing)) {
    for (const axis of ['width', 'height']) {
      const feature = sizeFeature(data.sizing[axis], 'sizing');
      if (feature) out.add(feature);
      if (JSON.stringify(data.sizing[axis] ?? null).includes('"$token"'))
        out.add('sizing=token');
    }
  }
  if (isRec(data.preview) && Object.values(data.preview).some(Array.isArray)) {
    out.add('root.preview=table');
  }
  if (isRec(data.anchor) && data.anchor.align === 'corner-end') {
    out.add('root.anchor.align=corner-end');
  }
  nodeFeatures(data.template, out);
  return out;
}

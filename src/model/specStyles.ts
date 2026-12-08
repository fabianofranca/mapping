import type { z } from 'zod';
import { fold } from './fold';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';

// The `color` and `icon` field types, `appearance` on a field and example `styles` on a type
// (`formatVersion` 31, stage #4147, TS1). A style is a named set of values for the appearance fields of
// a type, written as an example: documentation and an offer, never part of a project by itself. The
// value shapes, the one helper that decides whether a field is linked or copied and the checks of
// `styles` live here; `spec.ts` gives the keys, the version gates and the call. No browser APIs:
// reusable by the MCP server.

/** First `formatVersion` of `color`, `icon`, `appearance` and `styles`. */
export const STYLES_VERSION = 31;

/** A color value: `#RRGGBB`, either case (the editor writes upper case). */
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
/** An icon name of the library's set, or of a project pack (`<pack>:<name>`). */
const ICON_RE = /^(?:[a-z0-9][a-z0-9_-]*:)?[a-z0-9][a-z0-9_-]*$/;

/** `true` for a text that is a `#RRGGBB` color. */
export function isColorValue(value: unknown): value is string {
  return typeof value === 'string' && COLOR_RE.test(value);
}

/** `true` for a text that is an icon name (`check`) or a pack icon (`brand:bolt`). */
export function isIconValue(value: unknown): value is string {
  return typeof value === 'string' && ICON_RE.test(value);
}

/** `true` for the name of an icon of the library's own set (no `<pack>:` prefix). */
export function isLibraryIconName(value: string): boolean {
  return !value.includes(':');
}

/** The types whose appearance is linked unless the field says otherwise (decision 4). */
const LINKED_TYPES: ReadonlySet<string> = new Set(['enum', 'number', 'color', 'icon']);

/** What the appearance helpers read from a field. */
interface AppearanceField {
  readonly key: string;
  readonly type: string;
  readonly appearance?: boolean | undefined;
}

/**
 * Whether the field's value is linked (follows the library's style) or copied (frozen into the project).
 * `appearance: true | false` decides; without it `enum`, `number`, `color` and `icon` are linked and
 * `string`, `date`, `table` and `object` are copied (an `object` with `appearance: true` links whole, like a `table`,
 * `formatVersion` 35). A `ref` is never part of a style.
 */
export function isLinkedField(field: AppearanceField): boolean {
  if (field.type === 'ref') return false;
  return field.appearance ?? LINKED_TYPES.has(field.type);
}

/** The fields of a type that a style may set: the top-level fields, never a `ref`. */
export function styleableFields<F extends AppearanceField>(type: {
  readonly fields: readonly F[];
}): F[] {
  return type.fields.filter((field) => field.type !== 'ref' && field.type !== 'codeRef');
}

/** Whether two values of the field are the same: JSON equality, except a `color` ignores the case of its hex digits. */
export function sameFieldValue(
  field: { readonly type: string },
  a: unknown,
  b: unknown,
): boolean {
  if (field.type === 'color' && typeof a === 'string' && typeof b === 'string') {
    return a.toUpperCase() === b.toUpperCase();
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** One example style of a type (as written). */
export interface SpecStyle {
  name: string;
  description?: string;
  /** Field key → value, each valid for its field; a table takes its rows (no `_id`). */
  values: Record<string, unknown>;
}

type Path = (string | number)[];
type Obj = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const STYLE_KEYS = new Set(['name', 'description', 'values']);

/** The specialization as `checkStyles` reads it. */
export interface StylesHost<F extends AppearanceField> {
  readonly formatVersion: number;
  readonly layers: readonly {
    readonly annotationTypes: readonly {
      readonly styles?: unknown;
      readonly fields: readonly F[];
    }[];
  }[];
}

/** Checks one value of a style against its field, at `path` (the table rows and the scalar types). */
export type StyleValueCheck<F> = (
  field: F,
  value: unknown,
  path: Path,
  ctx: z.RefinementCtx,
) => void;

interface Env<F extends AppearanceField> {
  readonly ctx: z.RefinementCtx;
  readonly base: Path;
  readonly fields: ReadonlyMap<string, F>;
  readonly checkValue: StyleValueCheck<F>;
}

function add<F extends AppearanceField>(
  env: Env<F>,
  path: Path,
  message: string | SpecMsg,
): void {
  addSpecIssue(env.ctx, [...env.base, ...path], message);
}

/** The values of one style: only fields of the type, never a `ref`, each valid for its field. */
function checkValues<F extends AppearanceField>(
  env: Env<F>,
  values: unknown,
  at: number,
): void {
  const path: Path = [at, 'values'];
  if (!isObject(values)) return add(env, path, specMsg('spec.mustBeObject'));
  for (const [key, value] of Object.entries(values)) {
    const field = env.fields.get(key);
    const valuePath: Path = [...path, key];
    if (field === undefined) {
      add(env, valuePath, specMsg('spec.notTypeField', { key }));
    } else if (field.type === 'ref') {
      add(env, valuePath, specMsg('spec.styleRefValue'));
    } else if (value !== null) {
      env.checkValue(field, value, [...env.base, ...valuePath], env.ctx);
    }
  }
}

/** The name: non-empty text, unique in the type without regard to case. */
function checkName<F extends AppearanceField>(
  env: Env<F>,
  name: unknown,
  at: number,
  seen: Set<string>,
): void {
  const path: Path = [at, 'name'];
  if (typeof name !== 'string') {
    return add(
      env,
      path,
      specMsg(name === undefined ? 'spec.required' : 'spec.mustBeText'),
    );
  }
  const text = name.trim();
  if (text === '') return add(env, path, specMsg('spec.notEmpty'));
  const key = fold(text);
  if (seen.has(key)) add(env, path, specMsg('spec.styleNameRepeated', { name: text }));
  seen.add(key);
}

function checkStyle<F extends AppearanceField>(
  env: Env<F>,
  style: unknown,
  at: number,
  seen: Set<string>,
): void {
  if (!isObject(style)) return add(env, [at], specMsg('spec.mustBeObject'));
  const unknown = Object.keys(style).filter((key) => !STYLE_KEYS.has(key));
  if (unknown.length > 0) {
    const keys = unknown.map((key) => `"${key}"`).join(', ');
    add(env, [at], specMsg('spec.unknownKeys', { keys }));
  }
  checkName(env, style.name, at, seen);
  if (style.description !== undefined && typeof style.description !== 'string') {
    add(env, [at, 'description'], specMsg('spec.mustBeText'));
  }
  if (style.values === undefined) add(env, [at, 'values'], specMsg('spec.required'));
  else checkValues(env, style.values, at);
}

/**
 * `styles` of every type (`formatVersion` 31): before 31 the key is an error at its path; from 31 it is a
 * list of `{ name, description?, values }` (the shape, unique names, only fields of the type, no `ref`).
 * `checkValue` validates each value against its field (`spec.ts` owns the value rules).
 */
export function checkStyles<F extends AppearanceField>(
  spec: StylesHost<F>,
  ctx: z.RefinementCtx,
  checkValue: StyleValueCheck<F>,
): void {
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.styles === undefined) return;
      const base: Path = ['layers', li, 'annotationTypes', ti, 'styles'];
      if (spec.formatVersion < STYLES_VERSION) {
        return addSpecIssue(
          ctx,
          base,
          specMsg('spec.onlyFormat', { version: String(STYLES_VERSION) }),
        );
      }
      if (!Array.isArray(type.styles)) {
        return addSpecIssue(ctx, base, specMsg('spec.styleListShape'));
      }
      const fields = new Map(type.fields.map((field) => [field.key, field]));
      const env: Env<F> = { ctx, base, fields, checkValue };
      const seen = new Set<string>();
      (type.styles as unknown[]).forEach((style, at) => checkStyle(env, style, at, seen));
    });
  });
}

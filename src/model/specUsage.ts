import type { z } from 'zod';
import { fold } from './fold';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';

// `usage` on a type (`formatVersion` 30, stage #3588, FC1): when to use the type, when not, the other
// names people ask for it by, its emphasis and the types it is confused with. It is kept as written
// and is outside the version contract (`diffSpecs` ignores it), and a type without it is never an
// error and never a warning. The shape and the checks live here; `spec.ts` only gives the key, the
// version gate and the call. No browser APIs: reusable by the MCP server.

/** First `formatVersion` of `usage`. */
export const USAGE_VERSION = 30;
/** Longest `when` and `whenNot`, in characters. */
export const MAX_USAGE_TEXT = 400;
/** Longest alias, in characters. */
export const MAX_USAGE_ALIAS = 48;
/** Most aliases of a type. */
export const MAX_USAGE_ALIASES = 16;
/** Most related types of a type. */
export const MAX_USAGE_RELATED = 12;

/** The levels of an emphasis, from the strongest. */
export const USAGE_LEVELS = ['high', 'medium', 'low'] as const;
export type SpecUsageLevel = (typeof USAGE_LEVELS)[number];

/** An emphasis carried by the options of an enum field of the type. */
export interface SpecUsageEmphasisByField {
  field: string;
  high?: string[];
  medium?: string[];
  low?: string[];
}

/** The key as written in the file. */
export interface SpecUsage {
  when?: string;
  whenNot?: string;
  aliases?: string[];
  emphasis?: SpecUsageLevel | SpecUsageEmphasisByField;
  related?: string[];
}

type Path = (string | number)[];
type Obj = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const USAGE_KEYS = new Set(['when', 'whenNot', 'aliases', 'emphasis', 'related']);
const EMPHASIS_KEYS = new Set(['field', ...USAGE_LEVELS]);

/** The specialization as `checkUsage` reads it. */
export interface UsageHost {
  readonly formatVersion: number;
  readonly layers: readonly {
    readonly annotationTypes: readonly {
      readonly id: string;
      readonly usage?: unknown;
      readonly fields: readonly {
        readonly key: string;
        readonly type: string;
        readonly options?: readonly string[] | undefined;
      }[];
    }[];
  }[];
}

type Type = UsageHost['layers'][number]['annotationTypes'][number];

/** What each check reads from the rest of the specialization. */
interface Env {
  readonly ctx: z.RefinementCtx;
  /** The path of the type's `usage`, where every path of a check is rooted. */
  readonly base: Path;
  readonly type: Type;
  /** The ids of every type of the specialization, in any layer. */
  readonly typeIds: ReadonlySet<string>;
}

function add(env: Env, path: Path, message: string | SpecMsg): void {
  addSpecIssue(env.ctx, [...env.base, ...path], message);
}

const mustBeText = (env: Env, path: Path): void =>
  add(env, path, specMsg('spec.mustBeText'));

type ListShapeCode =
  'spec.usageAliasesShape' | 'spec.usageLevelShape' | 'spec.exceptList';

/** Unknown keys of an object, in one message at the object's path. */
function checkKeys(env: Env, entry: Obj, allowed: ReadonlySet<string>, path: Path): void {
  const unknown = Object.keys(entry).filter((key) => !allowed.has(key));
  if (unknown.length === 0) return;
  const keys = unknown.map((key) => `"${key}"`).join(', ');
  add(env, path, specMsg('spec.unknownKeys', { keys }));
}

/** A text of 1 to `max` characters (after trimming) at `path`; reports the problem and returns whether it is fine. */
function checkText(env: Env, value: unknown, path: Path, max: number): boolean {
  if (typeof value !== 'string') {
    mustBeText(env, path);
    return false;
  }
  const text = value.trim();
  if (text === '') {
    add(env, path, specMsg('spec.notEmpty'));
    return false;
  }
  if (text.length > max) {
    add(env, path, specMsg('spec.designTextMax', { max }));
    return false;
  }
  return true;
}

/** A non-empty list at `path`, as an array (`undefined` after reporting what is wrong). */
function listAt(
  env: Env,
  value: unknown,
  path: Path,
  code: ListShapeCode,
): unknown[] | undefined {
  if (!Array.isArray(value)) {
    add(env, path, specMsg(code));
    return undefined;
  }
  if (value.length === 0) {
    add(env, path, specMsg('spec.acceptsAnnotationsEmpty'));
    return undefined;
  }
  return value;
}

// ---- aliases -------------------------------------------------------------------------------------

function checkAliases(env: Env, value: unknown): void {
  const path: Path = ['aliases'];
  const list = listAt(env, value, path, 'spec.usageAliasesShape');
  if (list === undefined) return;
  if (list.length > MAX_USAGE_ALIASES) {
    add(env, path, specMsg('spec.usageAliasesMax', { max: MAX_USAGE_ALIASES }));
  }
  const seen = new Set<string>();
  list.forEach((alias, i) => {
    if (!checkText(env, alias, [...path, i], MAX_USAGE_ALIAS)) return;
    const text = (alias as string).trim();
    const key = fold(text);
    if (seen.has(key))
      add(env, [...path, i], specMsg('spec.usageAliasRepeated', { alias: text }));
    seen.add(key);
  });
}

// ---- emphasis ------------------------------------------------------------------------------------

/** The options of the type's top-level enum field `key` (`undefined` when it has none). */
function enumOptions(type: Type, key: string): readonly string[] | undefined {
  const field = type.fields.find((f) => f.key === key && f.type === 'enum');
  return field === undefined ? undefined : (field.options ?? []);
}

/** The options of a field that carries the emphasis; `undefined` when the field is missing or wrong (reported). */
function emphasisField(env: Env, entry: Obj, path: Path): readonly string[] | undefined {
  const field = entry.field;
  if (field === undefined) {
    add(env, [...path, 'field'], specMsg('spec.required'));
    return undefined;
  }
  if (typeof field !== 'string') {
    mustBeText(env, [...path, 'field']);
    return undefined;
  }
  const options = enumOptions(env.type, field);
  if (options === undefined) {
    add(
      env,
      [...path, 'field'],
      specMsg('spec.designFieldNotEnum', { type: env.type.id, key: field }),
    );
  }
  return options;
}

/** One level of an emphasis by field: its shape and, when the field is known, its options. */
function checkLevel(
  env: Env,
  value: unknown,
  at: { path: Path; level: SpecUsageLevel; field: string },
  options: readonly string[] | undefined,
  placed: Map<string, SpecUsageLevel>,
): void {
  const list = listAt(env, value, at.path, 'spec.usageLevelShape');
  if (list === undefined) return;
  list.forEach((option, i) => {
    const path = [...at.path, i];
    if (typeof option !== 'string') return mustBeText(env, path);
    if (options !== undefined && !options.includes(option)) {
      return add(
        env,
        path,
        specMsg('spec.designOptionMissing', { key: at.field, option }),
      );
    }
    const first = placed.get(option);
    if (first !== undefined) {
      add(env, path, specMsg('spec.usageOptionRepeated', { option, level: first }));
    } else placed.set(option, at.level);
  });
}

function checkEmphasisObject(env: Env, entry: Obj, path: Path): void {
  checkKeys(env, entry, EMPHASIS_KEYS, path);
  const options = emphasisField(env, entry, path);
  const given = USAGE_LEVELS.filter((level) => entry[level] !== undefined);
  if (given.length === 0) {
    add(env, path, specMsg('spec.usageEmphasisNeedsLevel'));
    return;
  }
  const placed = new Map<string, SpecUsageLevel>();
  const field = typeof entry.field === 'string' ? entry.field : '';
  for (const level of given) {
    checkLevel(
      env,
      entry[level],
      { path: [...path, level], level, field },
      options,
      placed,
    );
  }
}

function checkEmphasis(env: Env, value: unknown): void {
  const path: Path = ['emphasis'];
  if (typeof value === 'string' && (USAGE_LEVELS as readonly string[]).includes(value))
    return;
  if (isObject(value)) return checkEmphasisObject(env, value, path);
  add(env, path, specMsg('spec.usageEmphasisShape'));
}

// ---- related -------------------------------------------------------------------------------------

function checkRelatedItem(env: Env, item: unknown, path: Path): void {
  if (typeof item !== 'string') return mustBeText(env, path);
  if (item === env.type.id) {
    add(env, path, specMsg('spec.usageRelatedSelf'));
  } else if (!env.typeIds.has(item)) {
    add(env, path, specMsg('spec.typeNotFound', { typeId: item }));
  }
}

function checkRelated(env: Env, value: unknown): void {
  const path: Path = ['related'];
  const list = listAt(env, value, path, 'spec.exceptList');
  if (list === undefined) return;
  if (list.length > MAX_USAGE_RELATED) {
    add(env, path, specMsg('spec.usageRelatedMax', { max: MAX_USAGE_RELATED }));
  }
  list.forEach((item, i) => checkRelatedItem(env, item, [...path, i]));
  if (new Set(list).size !== list.length) add(env, path, specMsg('spec.repeatedValues'));
}

// ---- the key -------------------------------------------------------------------------------------

function checkUsageObject(env: Env, usage: Obj): void {
  checkKeys(env, usage, USAGE_KEYS, []);
  if (usage.when !== undefined) checkText(env, usage.when, ['when'], MAX_USAGE_TEXT);
  if (usage.whenNot !== undefined) {
    checkText(env, usage.whenNot, ['whenNot'], MAX_USAGE_TEXT);
  }
  if (usage.aliases !== undefined) checkAliases(env, usage.aliases);
  if (usage.emphasis !== undefined) checkEmphasis(env, usage.emphasis);
  if (usage.related !== undefined) checkRelated(env, usage.related);
}

/** The version gate and the shape and cross checks of every type's `usage`. */
export function checkUsage(spec: UsageHost, ctx: z.RefinementCtx): void {
  const typeIds = new Set(spec.layers.flatMap((l) => l.annotationTypes.map((t) => t.id)));
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.usage === undefined) return;
      const base: Path = ['layers', li, 'annotationTypes', ti, 'usage'];
      if (spec.formatVersion < USAGE_VERSION) {
        addSpecIssue(
          ctx,
          base,
          specMsg('spec.onlyFormat', { version: String(USAGE_VERSION) }),
        );
        return;
      }
      const env: Env = { ctx, base, type, typeIds };
      if (!isObject(type.usage)) return add(env, [], specMsg('spec.mustBeObject'));
      if (Object.keys(type.usage).length === 0) {
        return add(env, [], specMsg('spec.notEmpty'));
      }
      checkUsageObject(env, type.usage);
    });
  });
}

import type { z } from 'zod';
import { NAMED_VALUES_VERSION } from './specTokens';
import { addSpecIssue, specMsg } from './specIssueCode';

// `{ "$tokens": "<group>" }` in a `suggestions` list (`formatVersion` 23, stage #1900, NV1): the item stands
// for the text values of the tokens whose `$group` is `<group>`, in the file order of `tokens.values`,
// leaving out the ones marked `deprecated` or `removed`. The file keeps the item; `parseSpec` expands it
// into the parsed `Spec`, which carries a plain `string[]` (the consumers of `suggestions` do not change).
// No browser APIs: reusable by the MCP server.

export const MAX_SUGGESTIONS = 200;

type Obj = Readonly<Record<string, unknown>>;
type Path = (string | number)[];

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** An item `{ "$tokens": "<group>" }` (the shape check, one key only, is the schema's). */
export function isTokensItem(item: unknown): item is { readonly $tokens: string } {
  return isObject(item) && typeof item.$tokens === 'string';
}

// ---- The tokens of a group -------------------------------------------------------------------------

const WRAPPER_KEYS = ['$value', '$description', '$group', '$notices'];

const isWrapper = (entry: unknown): entry is Obj =>
  isObject(entry) && WRAPPER_KEYS.some((key) => key in entry);

const unwrap = (entry: unknown): unknown => (isWrapper(entry) ? entry.$value : entry);

const groupOf = (entry: unknown): string | undefined =>
  isWrapper(entry) && typeof entry.$group === 'string' ? entry.$group : undefined;

/** A token with a `deprecated` or `removed` notice is not suggested. */
function isLeftOut(entry: unknown): boolean {
  if (!isWrapper(entry) || !Array.isArray(entry.$notices)) return false;
  return entry.$notices.some(
    (n: unknown) => isObject(n) && (n.kind === 'deprecated' || n.kind === 'removed'),
  );
}

/** The field `field` of a composite value (never of a per-axis value or an alias). */
function fieldOf(target: unknown, field: string): unknown {
  const plain = isObject(target) && !('$axis' in target) && !('$token' in target);
  return plain && Object.hasOwn(target, field) ? target[field] : undefined;
}

/**
 * The fixed text of a value: a literal string, or an alias (with no `alpha`/`over`) that leads to one
 * without choosing an axis entry. A number, a composite, a per-axis value, a built-in or a cycle are not.
 */
function fixedText(
  value: unknown,
  values: Obj,
  seen: ReadonlySet<string>,
): string | undefined {
  if (typeof value === 'string') return value;
  if (!isObject(value) || typeof value.$token !== 'string') return undefined;
  const ref = value.$token;
  if (Object.keys(value).length !== 1 || seen.has(ref)) return undefined;
  const dot = ref.indexOf('.');
  const name = dot < 0 ? ref : ref.slice(0, dot);
  if (!Object.hasOwn(values, name)) return undefined;
  const target = unwrap(values[name]);
  const next = dot < 0 ? target : fieldOf(target, ref.slice(dot + 1));
  return fixedText(next, values, new Set(seen).add(ref));
}

const valuesOf = (tokens: unknown): Obj =>
  isObject(tokens) && isObject(tokens.values) ? tokens.values : {};

/** The names of the tokens of a group, in file order, without the `deprecated` and `removed` ones. */
export function groupMembers(group: string, tokens: unknown): string[] {
  return Object.entries(valuesOf(tokens))
    .filter(([, entry]) => groupOf(entry) === group && !isLeftOut(entry))
    .map(([name]) => name);
}

/** The texts of a group (in file order) and the problems that stop it from being a list of texts. */
function expandGroup(group: string, tokens: unknown) {
  const values = valuesOf(tokens);
  const members = Object.entries(values).filter(
    ([, entry]) => groupOf(entry) === group && !isLeftOut(entry),
  );
  const texts: string[] = [];
  const errors: ReturnType<typeof specMsg>[] = [];
  if (members.length === 0) {
    errors.push(specMsg('spec.suggestionsGroupEmpty', { group }));
  }
  for (const [name, entry] of members) {
    const text = fixedText(unwrap(entry), values, new Set());
    if (text === undefined) {
      errors.push(specMsg('spec.suggestionsTokenNotText', { name, group }));
    } else {
      texts.push(text);
    }
  }
  return { texts, errors };
}

// ---- Validation (`specSchema`'s superRefine) -------------------------------------------------------

export interface TokenEnv {
  readonly formatVersion: number;
  readonly tokens: unknown;
  readonly ctx: z.RefinementCtx;
}

/** One `$tokens` item: the version, then the group; returns its texts (none when it is an error). */
function checkItem(group: string, at: Path, env: TokenEnv): readonly string[] {
  const { ctx } = env;
  if (env.formatVersion < NAMED_VALUES_VERSION) {
    addSpecIssue(
      ctx,
      at,
      specMsg('spec.onlyFormat', { version: String(NAMED_VALUES_VERSION) }),
    );
    return [];
  }
  const { texts, errors } = expandGroup(group, env.tokens);
  for (const error of errors) addSpecIssue(ctx, at, error);
  if (texts.some((text) => text !== text.trim())) {
    addSpecIssue(ctx, at, specMsg('spec.suggestionsTrim'));
  }
  return texts;
}

/**
 * A list with `$tokens` items, at `listPath` (the list's own path): each item, then the 200 limit of the
 * expanded list (repeats dropped). `suggestions` and the `completion` rules' `items` share it.
 */
export function checkTokenList(
  list: readonly unknown[],
  listPath: Path,
  env: TokenEnv,
): void {
  // a broken document can bring `null` here: the schema reports it, this check only reads lists
  if (!Array.isArray(list) || !list.some(isTokensItem)) return;
  const unique = new Set<string>();
  list.forEach((item, i) => {
    if (typeof item === 'string') unique.add(item);
    else if (isTokensItem(item)) {
      for (const text of checkItem(item.$tokens, [...listPath, i], env)) {
        unique.add(text);
      }
    }
  });
  const literals = list.filter((item) => typeof item === 'string').length;
  // A list of more than 200 literals is already reported with the plain list's rules.
  if (unique.size > MAX_SUGGESTIONS && literals <= MAX_SUGGESTIONS) {
    addSpecIssue(
      env.ctx,
      listPath,
      specMsg('spec.suggestionsMax', { max: MAX_SUGGESTIONS }),
    );
  }
}

/** What the walk over the fields reads; the version of number lists comes from `spec.ts` (no import cycle). */
type FieldEnv = TokenEnv & { readonly numberVersion: number };

interface FieldLike {
  readonly type: string;
  readonly suggestions?: readonly unknown[];
  readonly columns?: readonly unknown[];
  readonly fields?: readonly unknown[];
}

/** The members of a `table` (`columns`) or an `object` (`fields`, `formatVersion` 35), with the key of their list. */
function membersOf(
  owner: FieldLike,
): { key: 'columns' | 'fields'; list: readonly unknown[] } | undefined {
  if (owner.type === 'table' && owner.columns !== undefined) {
    return { key: 'columns', list: owner.columns };
  }
  if (owner.type === 'object' && owner.fields !== undefined) {
    return { key: 'fields', list: owner.fields };
  }
  return undefined;
}

/**
 * A string field or column's `suggestions`, then the members of a table or object, at every level: a
 * nested table (`formatVersion` 34) and an object (`formatVersion` 35) are read the same way.
 */
function checkMembers(owner: FieldLike, path: Path, env: FieldEnv): void {
  const members = membersOf(owner);
  if (members === undefined) return;
  members.list.forEach((member, i) => {
    if (isObject(member))
      checkField(member as unknown as FieldLike, [...path, members.key, i], env);
  });
}

/** A number list: the version at the key, then each item a finite number that did not appear yet. */
function checkNumberList(list: readonly unknown[], listPath: Path, env: FieldEnv): void {
  if (env.formatVersion < env.numberVersion) {
    addSpecIssue(
      env.ctx,
      listPath,
      specMsg('spec.onlyFormat', { version: String(env.numberVersion) }),
    );
    return;
  }
  const seen = new Set<unknown>();
  list.forEach((item, i) => {
    if (typeof item !== 'number' || !Number.isFinite(item)) {
      addSpecIssue(env.ctx, [...listPath, i], specMsg('spec.suggestionsNotNumber'));
    } else if (seen.has(item)) {
      addSpecIssue(env.ctx, [...listPath, i], specMsg('spec.suggestionsRepeated'));
    }
    seen.add(item);
  });
}

/** A text list: no numbers, then its `$tokens` items. */
function checkTextList(list: readonly unknown[], listPath: Path, env: FieldEnv): void {
  // a broken document can bring `null` here: the schema reports it
  if (!Array.isArray(list)) return;
  list.forEach((item, i) => {
    if (typeof item === 'number') {
      addSpecIssue(env.ctx, [...listPath, i], specMsg('spec.suggestionsNotText'));
    }
  });
  checkTokenList(list, listPath, env);
}

function checkField(field: FieldLike, path: Path, env: FieldEnv): void {
  const { type, suggestions } = field;
  const listPath = [...path, 'suggestions'];
  if (type === 'string' && suggestions !== undefined) {
    checkTextList(suggestions, listPath, env);
  }
  if (type === 'number' && Array.isArray(suggestions)) {
    checkNumberList(suggestions, listPath, env);
  }
  checkMembers(field, path, env);
}

interface Layered {
  readonly formatVersion: number;
  readonly tokens?: unknown;
  readonly layers: readonly {
    readonly annotationTypes: readonly { readonly fields: readonly FieldLike[] }[];
  }[];
}

/**
 * The items of the `suggestions` of every field, column and inner field of an object: the `$tokens` items of a
 * string (version, group, texts and the 200 limit) and the numbers of a number (`numberVersion`, the first
 * `formatVersion` that takes them).
 */
export function checkTokenSuggestions(
  spec: Layered,
  ctx: z.RefinementCtx,
  numberVersion: number,
): void {
  const env: FieldEnv = {
    formatVersion: spec.formatVersion,
    tokens: spec.tokens,
    ctx,
    numberVersion,
  };
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        checkField(field, ['layers', li, 'annotationTypes', ti, 'fields', fi], env);
      });
    });
  });
}

// ---- Expansion (`parseSpec`) -----------------------------------------------------------------------

/** The texts of a list: literals and the `$tokens` groups' texts, repeats dropped (the first wins). */
export function expandList(list: readonly unknown[], tokens: unknown): string[] {
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string') out.add(item);
    else if (isTokensItem(item)) {
      for (const text of expandGroup(item.$tokens, tokens).texts) out.add(text);
    }
  }
  return [...out];
}

/** A field (or column) with its `$tokens` items expanded; the same object when there is none. */
function expandField(field: unknown, tokens: unknown): unknown {
  if (!isObject(field)) return field;
  let out: Obj = field;
  if (Array.isArray(field.suggestions) && field.suggestions.some(isTokensItem)) {
    // `suggestionsSource` keeps the written list (with the `$tokens` items) for `serializeSpec`.
    out = {
      ...out,
      suggestions: expandList(field.suggestions, tokens),
      suggestionsSource: field.suggestions,
    };
  }
  for (const key of ['columns', 'fields'] as const) {
    const before: unknown = field[key];
    if (!Array.isArray(before)) continue;
    const members = before.map((member: unknown) => expandField(member, tokens));
    if (members.some((member, i) => member !== before[i])) {
      out = { ...out, [key]: members };
    }
  }
  return out;
}

/**
 * The specialization with every `{ "$tokens": "<group>" }` item of `suggestions` replaced, in place, by the
 * texts of the group (repeats dropped, the first wins). Call it on a validated specialization: the parsed
 * `Spec` then holds `string[]`. The input is not changed; without items the result is the input itself.
 */
export function expandTokenSuggestions<S extends Omit<Layered, 'formatVersion'>>(
  spec: S,
): S {
  let changed = false;
  const layers = spec.layers.map((layer) => ({
    ...layer,
    annotationTypes: layer.annotationTypes.map((type) => {
      const fields = type.fields.map((field) => expandField(field, spec.tokens));
      if (fields.every((field, i) => field === type.fields[i])) return type;
      changed = true;
      return { ...type, fields };
    }),
  }));
  return changed ? ({ ...spec, layers } as S) : spec;
}

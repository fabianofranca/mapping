import { z } from 'zod';
import {
  isCompletionPatternError,
  matchAtEnd,
  parseCompletionPattern,
  type CompletionPattern,
} from './completionPattern';
import { addSpecIssue, specMsg } from './specIssueCode';
import {
  checkTokenList,
  expandList,
  isTokensItem,
  MAX_SUGGESTIONS,
  type TokenEnv,
} from './specSuggestions';

// `formatVersion` 28 (stage #3166, CP2): completion rules on a `string` field or column. `completion` is
// `{ "rules": [ { "after", "items", "itemsBy"?, "insert"? } ] }`: `after` is a linear-time pattern
// (`completionPattern.ts`) over the text before the cursor, `items` the list (or a map of lists chosen by
// the named group `itemsBy`), `insert` the template of the pick. The shapes, the cross checks, the
// `$tokens` expansion and the pure resolver (`completionContext`) live here; the key never restricts a
// value, so it is outside the version contract and nothing but the editor reads it.
// No browser APIs: reusable by the MCP server.

/** First `formatVersion` of `completion`. */
export const COMPLETION_VERSION = 28;
/** Most rules of one `completion`. */
export const MAX_COMPLETION_RULES = 32;
/** Longest `after` pattern, in characters. */
export const MAX_COMPLETION_AFTER = 200;
/** How much of the text before the cursor a rule examines, in UTF-16 code units. */
export const COMPLETION_WINDOW = 500;
/** The key of an items map that holds the generic list. */
export const COMPLETION_ANY = '*';

/** An item as written: a text or `{ "$tokens": "<group>" }`. */
export type CompletionSourceItem = string | { readonly $tokens: string };

/** A rule as written in the file. */
export interface SpecCompletionRuleSource {
  after: string;
  items: CompletionSourceItem[] | Record<string, CompletionSourceItem[]>;
  itemsBy?: string;
  insert?: string;
}

/** A rule of the parsed specialization: the `$tokens` items are already expanded. */
export interface SpecCompletionRule {
  after: string;
  items: string[] | Record<string, string[]>;
  itemsBy?: string;
  insert?: string;
}

export interface SpecCompletion {
  rules: SpecCompletionRule[];
}

export interface SpecCompletionSource {
  rules: SpecCompletionRuleSource[];
}

type Obj = Readonly<Record<string, unknown>>;
type Path = (string | number)[];

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- The shape ---------------------------------------------------------------------------------------

const textOf = z.string({
  error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
});

const itemShape = z.union([z.string(), z.object({ $tokens: z.string() }).strict()]);
const listShape = z.array(itemShape);

/** An item list, or a map of item lists: the texts of the errors are in the catalog (`spec.completionItemsShape`). */
const itemsShape = z.union([listShape, z.record(z.string(), listShape)], {
  error: (issue) =>
    issue.input === undefined ? 'required' : specMsg('spec.completionItemsShape').text,
});

const ruleShape = z
  .object({
    after: textOf,
    items: itemsShape,
    itemsBy: z.string().optional(),
    insert: z.string().optional(),
  })
  .strict();

/** The shape of `completion` (the cross checks are `checkCompletion`). */
export const completionShape = z
  .object({
    rules: z.array(ruleShape, {
      error: (issue) =>
        issue.input === undefined
          ? 'required'
          : specMsg('spec.completionRulesShape').text,
    }),
  })
  .strict();

// ---- The cross checks ----------------------------------------------------------------------------------

/** The pattern of `after` (refusals reported at `path`), or `undefined`. */
function checkAfter(
  after: unknown,
  path: Path,
  env: TokenEnv,
): CompletionPattern | undefined {
  if (typeof after !== 'string') return undefined;
  if (after === '') {
    addSpecIssue(env.ctx, path, specMsg('spec.notEmpty'));
    return undefined;
  }
  if (after.length > MAX_COMPLETION_AFTER) {
    addSpecIssue(
      env.ctx,
      path,
      specMsg('spec.completionAfterMax', { max: MAX_COMPLETION_AFTER }),
    );
    return undefined;
  }
  const parsed = parseCompletionPattern(after);
  if (isCompletionPatternError(parsed)) {
    addSpecIssue(env.ctx, path, patternMessage(parsed.message));
    return undefined;
  }
  if (parsed.groupCount === 0) {
    addSpecIssue(env.ctx, path, specMsg('spec.completionNeedsGroup'));
    return undefined;
  }
  return parsed;
}

const UNSUPPORTED = 'not supported in a completion pattern: ';
const INVALID = 'invalid pattern: ';

/** The parser's refusal (`completionPattern.ts`) as a catalog message. */
function patternMessage(message: string) {
  if (message.startsWith(UNSUPPORTED)) {
    return specMsg('spec.completionPatternUnsupported', {
      construct: message.slice(UNSUPPORTED.length),
    });
  }
  if (message.startsWith(INVALID)) {
    return specMsg('spec.completionPatternInvalid', {
      reason: message.slice(INVALID.length),
    });
  }
  return specMsg('spec.completionRepeatMax');
}

/** One list of items: not empty, texts unique and trimmed, up to 200, the `$tokens` items through the group rules. */
function checkItemList(list: readonly unknown[], path: Path, env: TokenEnv): void {
  const { ctx } = env;
  if (list.length === 0) {
    addSpecIssue(ctx, path, specMsg('spec.notEmpty'));
    return;
  }
  const texts = list.filter((x): x is string => typeof x === 'string');
  if (texts.length > MAX_SUGGESTIONS) {
    addSpecIssue(ctx, path, specMsg('spec.suggestionsMax', { max: MAX_SUGGESTIONS }));
  }
  if (texts.some((x) => x === '')) {
    addSpecIssue(ctx, path, specMsg('spec.suggestionsBlank'));
  }
  if (texts.some((x) => x !== x.trim())) {
    addSpecIssue(ctx, path, specMsg('spec.suggestionsTrim'));
  }
  if (new Set(texts).size !== texts.length) {
    addSpecIssue(ctx, path, specMsg('spec.suggestionsRepeated'));
  }
  checkTokenList(list, path, env);
}

/** The `items` of a rule: a list, or a map of lists (which needs `itemsBy`). */
function checkItems(rule: Obj, path: Path, env: TokenEnv): void {
  const items = rule.items;
  if (Array.isArray(items)) {
    checkItemList(items, path, env);
    return;
  }
  if (!isObject(items)) return;
  if (Object.keys(items).length === 0) {
    addSpecIssue(env.ctx, path, specMsg('spec.notEmpty'));
  }
  if (rule.itemsBy === undefined) {
    addSpecIssue(env.ctx, path, specMsg('spec.completionItemsMapNeedsBy'));
  }
  for (const [name, list] of Object.entries(items)) {
    if (Array.isArray(list)) checkItemList(list, [...path, name], env);
  }
}

/** `itemsBy`: only with a map, and the name of a named group of `after`. */
function checkItemsBy(
  rule: Obj,
  pattern: CompletionPattern | undefined,
  path: Path,
  env: TokenEnv,
): void {
  const name = rule.itemsBy;
  if (typeof name !== 'string') return;
  if (!isObject(rule.items)) {
    addSpecIssue(env.ctx, path, specMsg('spec.completionItemsByNeedsMap'));
  } else if (pattern !== undefined && !pattern.groupNames.has(name)) {
    addSpecIssue(env.ctx, path, specMsg('spec.completionItemsByUnknown', { name }));
  }
}

/** The text after a `$` of an `insert` template: the placeholder as the author wrote it. */
function placeholderAfter(template: string, at: number): string {
  const word = /^\w+/.exec(template.slice(at + 1))?.[0];
  return `$${word ?? template.charAt(at + 1)}`;
}

/** `insert`: `$item`, `$0` (at most once) and `$$`; no line break. */
function checkInsert(insert: unknown, path: Path, env: TokenEnv): void {
  if (typeof insert !== 'string') return;
  const { ctx } = env;
  if (/[\r\n\u2028\u2029]/u.test(insert)) {
    addSpecIssue(ctx, path, specMsg('spec.completionInsertBreak'));
  }
  let zeros = 0;
  for (let i = 0; i < insert.length; i += 1) {
    if (insert[i] !== '$') continue;
    if (insert.startsWith('$item', i) && !/\w/u.test(insert.charAt(i + '$item'.length))) {
      i += '$item'.length - 1;
    } else if (insert[i + 1] === '0') {
      zeros += 1;
      i += 1;
    } else if (insert[i + 1] === '$') {
      i += 1;
    } else {
      addSpecIssue(
        ctx,
        path,
        specMsg('spec.completionInsertUnknown', {
          placeholder: placeholderAfter(insert, i),
        }),
      );
    }
  }
  if (zeros > 1) addSpecIssue(ctx, path, specMsg('spec.completionInsertZeroMany'));
}

function checkRule(rule: unknown, path: Path, env: TokenEnv): void {
  if (!isObject(rule)) return;
  const pattern = checkAfter(rule.after, [...path, 'after'], env);
  checkItems(rule, [...path, 'items'], env);
  checkItemsBy(rule, pattern, [...path, 'itemsBy'], env);
  checkInsert(rule.insert, [...path, 'insert'], env);
}

interface Owner {
  readonly type?: unknown;
  readonly completion?: unknown;
  readonly columns?: unknown;
  readonly fields?: unknown;
}

/** The `completion` of one field or column: the version, the type, the rule count and each rule. */
function checkOwner(owner: Owner, path: Path, env: TokenEnv): void {
  if (owner.completion === undefined) return;
  const { ctx } = env;
  const at = [...path, 'completion'];
  if (env.formatVersion < COMPLETION_VERSION) {
    addSpecIssue(
      ctx,
      at,
      specMsg('spec.onlyFormat', { version: String(COMPLETION_VERSION) }),
    );
    return;
  }
  if (owner.type !== 'string') {
    addSpecIssue(ctx, at, specMsg('spec.onlyStringField'));
    return;
  }
  const rules = isObject(owner.completion) ? owner.completion.rules : undefined;
  if (!Array.isArray(rules)) return;
  if (rules.length === 0) addSpecIssue(ctx, [...at, 'rules'], specMsg('spec.notEmpty'));
  if (rules.length > MAX_COMPLETION_RULES) {
    addSpecIssue(
      ctx,
      [...at, 'rules'],
      specMsg('spec.completionRulesMax', { max: MAX_COMPLETION_RULES }),
    );
  }
  rules.forEach((rule, i) => checkRule(rule, [...at, 'rules', i], env));
}

function checkFieldAndColumns(field: Owner, path: Path, env: TokenEnv): void {
  checkOwner(field, path, env);
  // A nested table (`formatVersion` 34) and an object (`formatVersion` 35) are field-like owners with
  // their own `columns` / `fields`, at every level.
  for (const key of ['columns', 'fields'] as const) {
    const list = field[key];
    if (key === 'fields' && field.type !== 'object') continue;
    if (!Array.isArray(list)) continue;
    list.forEach((member: unknown, i) => {
      if (isObject(member)) checkFieldAndColumns(member, [...path, key, i], env);
    });
  }
}

interface Layered {
  readonly formatVersion: number;
  readonly tokens?: unknown;
  readonly layers: readonly {
    readonly annotationTypes: readonly { readonly fields: readonly Owner[] }[];
  }[];
}

/** `completion` of every field and column: version, type, rules, patterns, items, `itemsBy` and `insert`. */
export function checkCompletion(spec: Layered, ctx: z.RefinementCtx): void {
  const env: TokenEnv = { formatVersion: spec.formatVersion, tokens: spec.tokens, ctx };
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        checkFieldAndColumns(
          field,
          ['layers', li, 'annotationTypes', ti, 'fields', fi],
          env,
        );
      });
    });
  });
}

// ---- The expansion (`parseSpec`) -----------------------------------------------------------------------

const hasTokens = (items: unknown): boolean =>
  Array.isArray(items)
    ? items.some(isTokensItem)
    : isObject(items) && Object.values(items).some((list) => hasTokens(list));

function expandItems(items: unknown, tokens: unknown): unknown {
  if (Array.isArray(items)) return expandList(items, tokens);
  if (!isObject(items)) return items;
  return Object.fromEntries(
    Object.entries(items).map(([name, list]) => [name, expandItems(list, tokens)]),
  );
}

function expandCompletion(completion: Obj, tokens: unknown): Obj {
  const rules = (completion.rules as readonly Obj[]).map((rule) =>
    hasTokens(rule.items) ? { ...rule, items: expandItems(rule.items, tokens) } : rule,
  );
  return { ...completion, rules };
}

/** A field (or column) with its `completion` expanded and `completionSource` set; the same object when nothing changes. */
function expandOwner(owner: unknown, tokens: unknown): unknown {
  if (!isObject(owner)) return owner;
  let out: Obj = owner;
  const completion = owner.completion;
  if (
    isObject(completion) &&
    Array.isArray(completion.rules) &&
    completion.rules.some((rule: unknown) => isObject(rule) && hasTokens(rule.items))
  ) {
    // `completionSource` keeps the written form (with the `$tokens` items) for `serializeSpec`.
    out = {
      ...out,
      completion: expandCompletion(completion, tokens),
      completionSource: completion,
    };
  }
  for (const key of ['columns', 'fields'] as const) {
    const before: unknown = owner[key];
    if (!Array.isArray(before)) continue;
    const members = before.map((member: unknown) => expandOwner(member, tokens));
    if (members.some((member, i) => member !== before[i]))
      out = { ...out, [key]: members };
  }
  return out;
}

/**
 * The specialization with the `{ "$tokens": "<group>" }` items of every `completion` list replaced, in place, by
 * the texts of the group (as in `suggestions`: file order, `deprecated` and `removed` left out, repeats dropped).
 * Call it on a validated specialization. The input is not changed; without items the result is the input itself.
 */
export function expandTokenCompletion<
  S extends {
    readonly tokens?: unknown;
    readonly layers: readonly {
      readonly annotationTypes: readonly { readonly fields: readonly unknown[] }[];
    }[];
  },
>(spec: S): S {
  let changed = false;
  const layers = spec.layers.map((layer) => ({
    ...layer,
    annotationTypes: layer.annotationTypes.map((type) => {
      const fields = type.fields.map((field) => expandOwner(field, spec.tokens));
      if (fields.every((field, i) => field === type.fields[i])) return type;
      changed = true;
      return { ...type, fields };
    }),
  }));
  return changed ? ({ ...spec, layers } as S) : spec;
}

// ---- The resolver ------------------------------------------------------------------------------------

/** What `completionContext` gives for the cursor: the typed prefix, the candidates and the template of the pick. */
export interface CompletionContext {
  /** Where the prefix starts (a UTF-16 index into the text); a pick replaces `prefixStart` up to the cursor. */
  readonly prefixStart: number;
  /** The text typed so far for this completion, `text.slice(prefixStart, cursor)`. */
  readonly prefix: string;
  /** The candidates, not filtered (the editor filters them with `filterSuggestions`). */
  readonly items: readonly string[];
  /** The template of a pick (`$item`, `$0`, `$$`); `$item` when the rule has no `insert`. */
  readonly insert: string;
}

const PATTERNS = new Map<string, CompletionPattern | undefined>();
const PATTERN_CACHE_MAX = 512;

function patternOf(after: string): CompletionPattern | undefined {
  if (PATTERNS.has(after)) return PATTERNS.get(after);
  const parsed = parseCompletionPattern(after);
  const pattern = isCompletionPatternError(parsed) ? undefined : parsed;
  if (PATTERNS.size >= PATTERN_CACHE_MAX) PATTERNS.clear();
  PATTERNS.set(after, pattern);
  return pattern;
}

const isHigh = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;
const isWordUnit = (unit: number): boolean =>
  (unit >= 0x30 && unit <= 0x39) ||
  (unit >= 0x41 && unit <= 0x5a) ||
  (unit >= 0x61 && unit <= 0x7a) ||
  unit === 0x5f;

/**
 * Where the examined window starts: 500 UTF-16 units before the cursor; it never splits a surrogate pair.
 * With `wordBoundary` (a pattern that uses `\b` or `\B`) it is also moved forward until the character
 * before it is not a word character, so those assertions at the start of the window answer as they do in
 * the whole text. Patterns without them keep the plain start, so a long word cannot shrink their window.
 */
function windowStart(text: string, cursor: number, wordBoundary: boolean): number {
  let start = Math.max(0, cursor - COMPLETION_WINDOW);
  while (start > 0 && start < cursor) {
    const before = text.charCodeAt(start - 1);
    const here = text.charCodeAt(start);
    const split = isHigh(before) && isLow(here);
    if (!split && !(wordBoundary && isWordUnit(before))) break;
    start += 1;
  }
  return start;
}

const usesWordBoundary = (after: string): boolean => /\\[bB]/u.test(after);

/** The list of a rule for the match: the list itself, or the map's list for the group's value followed by `*`. */
function itemsFor(
  rule: SpecCompletionRule,
  pattern: CompletionPattern,
  texts: { readonly spans: readonly ({ start: number; end: number } | undefined)[] },
  window: string,
): readonly string[] {
  if (Array.isArray(rule.items)) return rule.items;
  const map = rule.items as Readonly<Record<string, string[]>>;
  const number =
    rule.itemsBy === undefined ? undefined : pattern.groupNames.get(rule.itemsBy);
  const span = number === undefined ? undefined : texts.spans[number];
  const value = span === undefined ? undefined : window.slice(span.start, span.end);
  const own = value !== undefined && Object.hasOwn(map, value) ? map[value] : undefined;
  const generic = Object.hasOwn(map, COMPLETION_ANY) ? map[COMPLETION_ANY] : undefined;
  return [...new Set([...(own ?? []), ...(generic ?? [])])];
}

/**
 * The completion at the cursor: the first rule whose pattern matches the text before it (ending at the
 * cursor) gives `{ prefixStart, prefix, items, insert }`; `undefined` when no rule matches (the field then
 * behaves as without `completion`). The prefix is the pattern's last capturing group (empty, at the cursor,
 * when it took no part). Pure, and linear in the window times the patterns; it does not filter the items.
 */
export function completionContext(
  completion: SpecCompletion,
  text: string,
  cursor: number,
): CompletionContext | undefined {
  const end = Math.min(Math.max(cursor, 0), text.length);
  for (const rule of completion.rules) {
    const pattern = patternOf(rule.after);
    if (pattern === undefined) continue;
    const start = windowStart(text, end, usesWordBoundary(rule.after));
    const window = text.slice(start, end);
    const found = matchAtEnd(pattern, window, { atStart: start === 0 });
    if (found === undefined) continue;
    const last = found.spans[pattern.groupCount];
    const prefixStart = last === undefined ? end : start + last.start;
    return {
      prefixStart,
      prefix: text.slice(prefixStart, end),
      items: itemsFor(rule, pattern, found, window),
      insert: rule.insert ?? '$item',
    };
  }
  return undefined;
}

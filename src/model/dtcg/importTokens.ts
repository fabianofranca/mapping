// FD2 (#3818, decisions 8 to 16 of #3088): DTCG documents as the `tokens` of a specialization. The documents
// are read (`readDocument.ts`), their tokens named and put on the axes (here), merged into the library's tokens
// and checked with the library's own check (`mergeTokens.ts`). Pure, no browser or Node API: the MCP tool
// `plan_tokens_import` reads the files and calls this.

import { TOKEN_NAME_PATTERN } from '../components/tokens';
import { planAxes, type CurrentTokens } from './axes';
import { COMPOSITE_FIELD_NAMES, isAlias, type Converted, type Scalar } from './convert';
import { mergeTokens, type Imported, type TokensJson } from './mergeTokens';
import { assignNames, pathName, type NameMode } from './names';
import {
  readDocument,
  type DroppedToken,
  type IgnoredCounts,
  type TokenInstance,
} from './readDocument';

export type { CurrentTokens } from './axes';
export type { TokensJson } from './mergeTokens';
export type { NameMode } from './names';

/** One DTCG document of the call: with `axis` and `entry` it is one entry of an axis, without them the base. */
export interface ImportDocument {
  /** What the report calls the document (the file, or `documents[i]`). */
  readonly label: string;
  readonly content: unknown;
  readonly axis?: string;
  readonly entry?: string;
}

export interface ImportOptions {
  readonly names?: NameMode;
}

/** The report of decision 16, plus `notes` (what was converted on the way, such as a `rem`). */
export interface ImportReport {
  readonly converted: number;
  readonly renamed: readonly { path: string; name: string }[];
  readonly dropped: readonly DroppedToken[];
  readonly replaced: readonly string[];
  readonly kept: number;
  readonly overridden: readonly { path: string; by: string }[];
  readonly ignored: IgnoredCounts;
  readonly axes: { readonly added: readonly string[]; readonly rewritten: boolean };
  readonly notes: readonly { path: string; note: string }[];
}

export type ImportFailure = {
  readonly ok: false;
  readonly code: 'dtcg-invalid' | 'invalid-arguments';
  readonly message: string;
  /** For `dtcg-invalid`: the path of the first problem, inside the document. */
  readonly path?: string;
  /** For `dtcg-invalid`: the label of the document. */
  readonly document?: string;
};

export type ImportResult =
  | { readonly ok: true; readonly tokens: TokensJson; readonly report: ImportReport }
  | ImportFailure;

const MAX_DOCUMENTS = 20;

const invalidArguments = (message: string): ImportFailure => ({
  ok: false,
  code: 'invalid-arguments',
  message,
});

// ---- the documents -----------------------------------------------------------------------------------

interface Located extends TokenInstance {
  readonly document: ImportDocument;
}

/** The arguments' own problems: the count, the pairs of `axis` and `entry`, their names and repeats. */
function documentProblem(documents: readonly ImportDocument[]): string | undefined {
  if (documents.length === 0) return 'pass at least one document';
  if (documents.length > MAX_DOCUMENTS) return `pass at most ${MAX_DOCUMENTS} documents`;
  const seen = new Set<string>();
  for (const { label, axis, entry } of documents) {
    if ((axis === undefined) !== (entry === undefined)) {
      return `${label}: pass axis and entry together, or neither`;
    }
    if (axis === undefined || entry === undefined) continue;
    if (!TOKEN_NAME_PATTERN.test(axis) || !TOKEN_NAME_PATTERN.test(entry)) {
      return `${label}: the axis and the entry are names like [a-z0-9][a-z0-9-]*`;
    }
    if (seen.has(`${axis}/${entry}`))
      return `${label}: the entry ${entry} of the axis ${axis} has another document`;
    seen.add(`${axis}/${entry}`);
  }
  return undefined;
}

/** Axis → its entries, in the order of the documents. */
function axisEntries(documents: readonly ImportDocument[]): Map<string, string[]> {
  const axes = new Map<string, string[]>();
  for (const { axis, entry } of documents) {
    if (axis === undefined || entry === undefined) continue;
    axes.set(axis, [...(axes.get(axis) ?? []), entry]);
  }
  return axes;
}

/** The document axes (in the documents' order) with the entries in the order the result declares them. */
function inPlanOrder(
  axes: ReadonlyMap<string, readonly string[]>,
  declared: ReadonlyMap<string, readonly string[]>,
): Map<string, readonly string[]> {
  return new Map(
    [...axes].map(([axis, entries]) => [axis, declared.get(axis) ?? entries]),
  );
}

interface Read {
  readonly located: Located[];
  readonly dropped: DroppedToken[];
  readonly notes: { path: string; note: string }[];
  readonly ignored: { -readonly [K in keyof IgnoredCounts]: number };
}

/** Reads every document, or fails with the first invalid one. */
function readAll(documents: readonly ImportDocument[]): Read | ImportFailure {
  const read: Read = {
    located: [],
    dropped: [],
    notes: [],
    ignored: { $extensions: 0, $deprecated: 0, groupDescriptions: 0 },
  };
  for (const document of documents) {
    const result = readDocument(document.content);
    if (!result.ok) {
      return {
        ok: false,
        code: 'dtcg-invalid',
        message: `${document.label}: ${result.message}`,
        path: result.path,
        document: document.label,
      };
    }
    read.located.push(...result.tokens.map((token) => ({ ...token, document })));
    read.dropped.push(...result.dropped);
    read.notes.push(...result.notes);
    read.ignored.$extensions += result.ignored.$extensions;
    read.ignored.$deprecated += result.ignored.$deprecated;
    read.ignored.groupDescriptions += result.ignored.groupDescriptions;
  }
  return read;
}

// ---- one token across the documents ------------------------------------------------------------------

/** A token after the documents are put together: one value, or one value per entry of an axis. */
interface Resolved {
  readonly path: string;
  readonly key: string;
  readonly segments: readonly string[];
  readonly description: string | undefined;
  readonly group: string | undefined;
  readonly axis: string | undefined;
  /** One value (no axis) or the value of each entry of the axis, in the axis's order. */
  readonly values: readonly { entry: string | undefined; value: Converted }[];
}

interface Put {
  readonly resolved: Resolved | undefined;
  readonly dropped: DroppedToken | undefined;
  readonly overridden: { path: string; by: string }[];
}

const isOk = (token: Located): boolean => token.value !== undefined;

/** The axis whose documents give the token a value first (the order of the axes). */
function chosenAxis(
  tokens: readonly Located[],
  axes: ReadonlyMap<string, readonly string[]>,
): string | undefined {
  return [...axes.keys()].find((axis) =>
    tokens.some((token) => token.document.axis === axis && isOk(token)),
  );
}

/** The value of the last base document that has the token (a later one overrides: `by`). */
function baseValue(
  path: string,
  tokens: readonly Located[],
  overridden: { path: string; by: string }[],
): Converted | undefined {
  const base = tokens.filter((token) => token.document.axis === undefined && isOk(token));
  for (const later of base.slice(1)) overridden.push({ path, by: later.document.label });
  return base.at(-1)?.value;
}

/** The entry's own value (the axis document's) or the base's, and the missing entry when there is none. */
function entryValues(
  path: string,
  tokens: readonly Located[],
  axis: string,
  entries: readonly string[],
  base: Converted | undefined,
  overridden: { path: string; by: string }[],
): { values: Resolved['values']; missing: string | undefined; silent: boolean } {
  const values: { entry: string | undefined; value: Converted }[] = [];
  for (const entry of entries) {
    const own = tokens.find(
      (t) => t.document.axis === axis && t.document.entry === entry,
    );
    if (own?.value !== undefined && base !== undefined)
      overridden.push({ path, by: own.document.label });
    const value = own?.value ?? base;
    if (value === undefined)
      return { values, missing: entry, silent: own?.reason !== undefined };
    values.push({ entry, value });
  }
  return { values, missing: undefined, silent: false };
}

/** The other axes' documents that had the token and are ignored in favor of the chosen axis. */
function reportOtherAxes(
  path: string,
  tokens: readonly Located[],
  axis: string,
  overridden: { path: string; by: string }[],
): void {
  const others = new Set(
    tokens
      .filter((t) => isOk(t) && t.document.axis !== undefined && t.document.axis !== axis)
      .map((t) => t.document.axis as string),
  );
  if (others.size > 0) overridden.push({ path, by: `axis ${axis}` });
}

type Made = { values: Resolved['values']; missing: string | undefined; silent: boolean };

/** The values of a token: the base's alone, or one per entry of the chosen axis. */
function madeValues(
  path: string,
  tokens: readonly Located[],
  axes: ReadonlyMap<string, readonly string[]>,
  axis: string | undefined,
  base: Converted | undefined,
  overridden: { path: string; by: string }[],
): Made {
  if (axis === undefined) {
    const values = base === undefined ? [] : [{ entry: undefined, value: base }];
    return { values, missing: undefined, silent: false };
  }
  reportOtherAxes(path, tokens, axis, overridden);
  return entryValues(path, tokens, axis, axes.get(axis) ?? [], base, overridden);
}

/** The token with its name parts, description and group, from the first document that has it. */
function resolvedOf(
  path: string,
  tokens: readonly Located[],
  first: Located,
  axis: string | undefined,
  values: Resolved['values'],
): Resolved {
  const parent = first.segments.slice(0, -1);
  const description = tokens.find(
    (t) => isOk(t) && t.description !== undefined,
  )?.description;
  return {
    path,
    key: first.key,
    segments: first.segments,
    description,
    group: parent.length === 0 ? undefined : pathName(parent),
    axis,
    values,
  };
}

function putToken(
  path: string,
  tokens: readonly Located[],
  axes: ReadonlyMap<string, readonly string[]>,
): Put {
  const overridden: { path: string; by: string }[] = [];
  const base = baseValue(path, tokens, overridden);
  const axis = chosenAxis(tokens, axes);
  const first = tokens.find(isOk) ?? tokens[0];
  if (first === undefined) return { resolved: undefined, dropped: undefined, overridden };
  const made = madeValues(path, tokens, axes, axis, base, overridden);
  if (made.missing !== undefined) {
    const dropped = made.silent
      ? undefined
      : { path, reason: `missing in entry ${made.missing}` };
    return { resolved: undefined, dropped, overridden };
  }
  if (made.values.length === 0)
    return { resolved: undefined, dropped: undefined, overridden };
  const resolved = resolvedOf(path, tokens, first, axis, made.values);
  return { resolved, dropped: undefined, overridden };
}

// ---- aliases -----------------------------------------------------------------------------------------

/** The paths the aliases of a converted value name. */
function aliasPaths(value: Converted): string[] {
  if (isAlias(value)) return [value.$alias];
  return typeof value === 'object'
    ? Object.values(value)
        .filter(isAlias)
        .map((a) => a.$alias)
    : [];
}

/** Where an alias points: a token, or a field of a composite token (`a.b.fontSize` is `a.b` and `size`). */
function targetOf(
  path: string,
  live: ReadonlyMap<string, Resolved>,
): { token: string; field: string | undefined } | undefined {
  if (live.has(path)) return { token: path, field: undefined };
  const segments = path.split('.');
  const written = segments.pop() ?? '';
  const field = Object.hasOwn(COMPOSITE_FIELD_NAMES, written)
    ? (COMPOSITE_FIELD_NAMES[written] as string)
    : written;
  const head = segments.join('.');
  const owner = live.get(head);
  const hasField = owner?.values.some(
    ({ value }) => typeof value === 'object' && !isAlias(value) && field in value,
  );
  return hasField === true ? { token: head, field } : undefined;
}

/** Why a token's alias cannot be written, or `undefined` when every alias points to a live token. */
function aliasProblem(
  token: Resolved,
  live: ReadonlyMap<string, Resolved>,
  known: ReadonlySet<string>,
): string | undefined {
  for (const { value } of token.values) {
    for (const path of aliasPaths(value)) {
      if (targetOf(path, live) !== undefined) continue;
      const head = path.split('.').slice(0, -1).join('.');
      return known.has(path) || (known.has(head) && !live.has(head))
        ? `alias to a dropped token: ${path}`
        : `alias target not found: ${path}`;
    }
  }
  return undefined;
}

/** Drops the tokens whose alias points to nothing, until none is left (a dropped one can orphan another). */
function dropOrphans(
  live: Map<string, Resolved>,
  known: ReadonlySet<string>,
  dropped: DroppedToken[],
): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const [path, token] of [...live]) {
      const reason = aliasProblem(token, live, known);
      if (reason === undefined) continue;
      live.delete(path);
      dropped.push({ path, reason });
      changed = true;
    }
  }
}

// ---- the values --------------------------------------------------------------------------------------

type Json = Record<string, unknown>;

/** A scalar or a composite as JSON of the format; an alias is `{ "$token": name }` or `{ "$token": "name.field" }`. */
function emitter(
  live: ReadonlyMap<string, Resolved>,
  names: ReadonlyMap<string, string>,
): (value: Converted) => unknown {
  const alias = (path: string): Json => {
    const target = targetOf(path, live) as { token: string; field: string | undefined };
    const name = names.get(target.token) as string;
    return { $token: target.field === undefined ? name : `${name}.${target.field}` };
  };
  const scalar = (value: Scalar): unknown =>
    isAlias(value) ? alias(value.$alias) : value;
  return (value) =>
    typeof value === 'object' && !isAlias(value)
      ? Object.fromEntries(Object.entries(value).map(([field, v]) => [field, scalar(v)]))
      : scalar(value as Scalar);
}

/** Sorted-key JSON, to compare the values of two entries. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stable((value as Json)[k])}`).join(',')}}`;
}

/** The value of the token: plain when the entries agree, `$axis` when they differ. */
function valueOf(token: Resolved, emit: (value: Converted) => unknown): unknown {
  const written = token.values.map(({ entry, value }) => ({ entry, json: emit(value) }));
  const first = written[0];
  if (first === undefined) return undefined;
  const agree = written.every(({ json }) => stable(json) === stable(first.json));
  if (token.axis === undefined || agree) return first.json;
  return {
    $axis: token.axis,
    ...Object.fromEntries(written.map(({ entry, json }) => [entry as string, json])),
  };
}

/** The entry of `values`: the value, with a wrapper when it has a description or a group. */
function entryOf(token: Resolved, emit: (value: Converted) => unknown): unknown {
  const value = valueOf(token, emit);
  if (token.description === undefined && token.group === undefined) return value;
  return {
    $value: value,
    ...(token.description === undefined ? {} : { $description: token.description }),
    ...(token.group === undefined ? {} : { $group: token.group }),
  };
}

// ---- the import --------------------------------------------------------------------------------------

/** The tokens of each path, in the order the paths first appear. */
function groupByPath(located: readonly Located[]): Map<string, Located[]> {
  const byPath = new Map<string, Located[]>();
  for (const token of located)
    byPath.set(token.path, [...(byPath.get(token.path) ?? []), token]);
  return byPath;
}

interface Assembled {
  readonly live: Map<string, Resolved>;
  readonly dropped: DroppedToken[];
  readonly overridden: { path: string; by: string }[];
}

/** Every token put together across the documents, then without the ones whose alias points to nothing. */
function assemble(
  located: readonly Located[],
  axes: ReadonlyMap<string, readonly string[]>,
): Assembled {
  const live = new Map<string, Resolved>();
  const dropped: DroppedToken[] = [];
  const overridden: { path: string; by: string }[] = [];
  const byPath = groupByPath(located);
  for (const [path, tokens] of byPath) {
    const put = putToken(path, tokens, axes);
    overridden.push(...put.overridden);
    if (put.dropped !== undefined) dropped.push(put.dropped);
    if (put.resolved !== undefined) live.set(path, put.resolved);
  }
  dropOrphans(live, new Set(byPath.keys()), dropped);
  return { live, dropped, overridden };
}

/** Takes the documents as the tokens of a specialization of `formatVersion` 23: the result's `tokens` and the report. */
export function importTokens(
  current: CurrentTokens | undefined,
  documents: readonly ImportDocument[],
  options: ImportOptions = {},
): ImportResult {
  const problem = documentProblem(documents);
  if (problem !== undefined) return invalidArguments(problem);
  const read = readAll(documents);
  if ('ok' in read) return read;
  const axes = axisEntries(documents);
  const plan = planAxes(current, axes);
  if (!plan.ok) return invalidArguments(plan.message);
  const { live, dropped, overridden } = assemble(
    read.located,
    inPlanOrder(axes, plan.plan.entries),
  );
  const names = assignNames([...live.values()], options.names ?? 'leaf');
  const emit = emitter(live, names);
  const candidates = new Map<string, Imported>();
  for (const [path, token] of live) {
    candidates.set(names.get(path) as string, { path, entry: entryOf(token, emit) });
  }
  const merged = mergeTokens(current, plan.plan, candidates);
  if (!merged.ok) return invalidArguments(merged.message);
  const finalNames = new Map(
    [...merged.imported].map(([name, { path }]) => [path, name]),
  );
  return {
    ok: true,
    tokens: merged.tokens,
    report: {
      converted: merged.imported.size,
      renamed: renamedOf(live, finalNames),
      dropped: [...read.dropped, ...dropped, ...merged.dropped],
      replaced: merged.replaced,
      kept: merged.kept,
      overridden,
      ignored: read.ignored,
      axes: { added: plan.plan.added, rewritten: plan.plan.rewritten },
      notes: read.notes,
    },
  };
}

/** The tokens whose name differs from their key, in the order of the documents. */
function renamedOf(
  live: ReadonlyMap<string, Resolved>,
  names: ReadonlyMap<string, string>,
): { path: string; name: string }[] {
  const renamed: { path: string; name: string }[] = [];
  for (const [path, token] of live) {
    const name = names.get(path);
    if (name !== undefined && name !== token.key) renamed.push({ path, name });
  }
  return renamed;
}

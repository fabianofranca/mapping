// The import's tokens put into the library's `tokens`, and the library's own check run on the result until
// it passes (decisions 14 and 15 of #3088): a token the check refuses is dropped with the check's message,
// and so is what aliases it; an imported token whose replacement breaks a token the library already had is
// dropped too, and the library's own comes back. Pure, no browser or Node API.

import type { z } from 'zod';
import { BUILTIN_TOKENS } from '../components/tokens';
import { checkTokens, NAMED_VALUES_VERSION } from '../specTokens';
import { entryAsAxes, type AxisPlan, type CurrentTokens } from './axes';
import type { DroppedToken } from './readDocument';

export interface TokensJson {
  readonly modes?: readonly string[];
  readonly axes?: Readonly<Record<string, readonly string[]>>;
  readonly values: Readonly<Record<string, unknown>>;
}

/** What the import brings under a name: the entry to write and the DTCG path it came from. */
export interface Imported {
  readonly path: string;
  readonly entry: unknown;
}

export type MergeResult =
  | {
      readonly ok: true;
      readonly tokens: TokensJson;
      readonly imported: ReadonlyMap<string, Imported>;
      readonly replaced: readonly string[];
      readonly kept: number;
      readonly dropped: readonly DroppedToken[];
    }
  | { readonly ok: false; readonly message: string };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- building ----------------------------------------------------------------------------------------

/** The library's values, read under `axes` when its `modes` were rewritten. */
function currentValues(
  current: CurrentTokens | undefined,
  plan: AxisPlan,
): Record<string, unknown> {
  const values = { ...(current?.values ?? {}) };
  if (!plan.rewritten || current?.modes === undefined) return values;
  const modes = current.modes;
  return Object.fromEntries(
    Object.entries(values).map(([name, entry]) => [name, entryAsAxes(entry, modes)]),
  );
}

/** The result's `tokens`: the declared modes or axes, then the library's values with the import over them. */
function build(
  current: CurrentTokens | undefined,
  plan: AxisPlan,
  imported: ReadonlyMap<string, Imported>,
): TokensJson {
  const values = currentValues(current, plan);
  for (const [name, { entry }] of imported) values[name] = entry;
  return { ...plan.declared, values } as TokensJson;
}

// ---- the check ---------------------------------------------------------------------------------------

interface Issue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** The problems the specialization's own check finds in `tokens` (as a library of `formatVersion` 23). */
function checkIssues(tokens: TokensJson): Issue[] {
  const issues: Issue[] = [];
  const ctx = {
    addIssue: (issue: Issue) => issues.push(issue),
    value: undefined,
  } as unknown as z.RefinementCtx;
  checkTokens({ formatVersion: NAMED_VALUES_VERSION, tokens }, ctx, () => undefined);
  return issues;
}

/** The name of the token a problem is at, when it is at a named value. */
function tokenOf(issue: Issue): string | undefined {
  const name =
    issue.path[0] === 'tokens' && issue.path[1] === 'values' ? issue.path[2] : undefined;
  return typeof name === 'string' ? name : undefined;
}

/**
 * The first problem of each imported token, and of each token the library already had (a replacement can break
 * one that aliases it); or the first problem that is at neither.
 */
function attribute(
  issues: readonly Issue[],
  imported: ReadonlyMap<string, Imported>,
): { bad: Map<string, string>; library: Map<string, Issue> } | { outside: Issue } {
  const bad = new Map<string, string>();
  const library = new Map<string, Issue>();
  for (const issue of issues) {
    const name = tokenOf(issue);
    if (name === undefined) return { outside: issue };
    if (!imported.has(name)) {
      if (!library.has(name)) library.set(name, issue);
    } else if (!bad.has(name)) bad.set(name, issue.message);
  }
  return { bad, library };
}

/** The names an entry points to with `$token` (`name` or `name.field`, anywhere inside it). */
function referencesOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(referencesOf);
  if (!isObject(value)) return [];
  const own =
    typeof value.$token === 'string' ? [value.$token.split('.')[0] as string] : [];
  return [...own, ...Object.values(value).flatMap(referencesOf)];
}

// ---- the loop ----------------------------------------------------------------------------------------

interface State {
  readonly current: CurrentTokens | undefined;
  readonly plan: AxisPlan;
  imported: Map<string, Imported>;
  dropped: DroppedToken[];
}

/** Takes a token out of the import; what it replaced in the library comes back (the library's own stays). */
function drop(state: State, name: string, reason: string): void {
  const token = state.imported.get(name);
  if (token === undefined) return;
  state.imported.delete(name);
  state.dropped.push({ path: token.path, reason });
}

/** Does the name still exist: in the library or in what is left of the import (or a built-in)? */
function exists(state: State, name: string): boolean {
  return (
    state.imported.has(name) ||
    BUILTIN_TOKENS.includes(name) ||
    (state.current?.values !== undefined && name in state.current.values)
  );
}

/** Drops, until none is left, the imported tokens that point to a name that no longer exists. */
function dropDangling(state: State, gone: ReadonlyMap<string, string>): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, { entry }] of [...state.imported]) {
      const target = referencesOf(entry).find(
        (ref) => gone.has(ref) && !exists(state, ref),
      );
      if (target === undefined) continue;
      gone = new Map(gone).set(name, state.imported.get(name)?.path ?? name);
      drop(state, name, `alias to a dropped token: ${gone.get(target)}`);
      changed = true;
    }
  }
}

/** The imported tokens a token reaches through its aliases (the library's own tokens followed), in order. */
function reachedImports(state: State, name: string): string[] {
  const { values } = build(state.current, state.plan, state.imported);
  const seen = new Set([name]);
  const queue = [name];
  const found: string[] = [];
  for (const at of queue) {
    for (const ref of referencesOf(values[at])) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      queue.push(ref);
      if (state.imported.has(ref)) found.push(ref);
    }
  }
  return found;
}

/** The imported token whose replacement breaks the library's token `name`: leaving it out clears the problem. */
function culprit(state: State, name: string): string | undefined {
  return reachedImports(state, name).find((candidate) => {
    const imported = new Map(state.imported);
    imported.delete(candidate);
    return !checkIssues(build(state.current, state.plan, imported)).some(
      (issue) => tokenOf(issue) === name,
    );
  });
}

/** Drops the imported token that breaks a token of the library; the problem outside any import's reach is returned. */
function dropBreaking(state: State, library: Map<string, Issue>): Issue | undefined {
  const [name, issue] = library.entries().next().value as [string, Issue];
  const blamed = culprit(state, name);
  if (blamed === undefined) return issue;
  const path = state.imported.get(blamed)?.path ?? blamed;
  drop(state, blamed, `breaks the library's ${name}: ${issue.message}`);
  dropDangling(state, new Map([[blamed, path]]));
  return undefined;
}

/** One round: drops what the check refuses (and what points to it); `false` when the check passes. */
function round(state: State): { more: boolean } | { outside: Issue } {
  const issues = checkIssues(build(state.current, state.plan, state.imported));
  if (issues.length === 0) return { more: false };
  const found = attribute(issues, state.imported);
  if ('outside' in found) return found;
  const gone = new Map<string, string>();
  for (const [name, message] of found.bad) {
    gone.set(name, state.imported.get(name)?.path ?? name);
    drop(state, name, message);
  }
  dropDangling(state, gone);
  // What the library's own tokens suffer waits until the imported ones are right: dropping those may cure it.
  if (found.bad.size === 0) {
    const outside = dropBreaking(state, found.library);
    if (outside !== undefined) return { outside };
  }
  return { more: true };
}

/** The import merged into the library's tokens and checked, dropping what the check refuses. */
export function mergeTokens(
  current: CurrentTokens | undefined,
  plan: AxisPlan,
  candidates: ReadonlyMap<string, Imported>,
): MergeResult {
  const state: State = { current, plan, imported: new Map(candidates), dropped: [] };
  for (let turn = 0; turn <= candidates.size; turn += 1) {
    const result = round(state);
    if ('outside' in result) {
      const { path, message } = result.outside;
      return {
        ok: false,
        message: `the import breaks a token the library already has (${path.join('.')}): ${message}`,
      };
    }
    if (!result.more) return finish(state);
  }
  return { ok: false, message: 'the library check did not settle' };
}

function finish(state: State): MergeResult {
  const existing = Object.keys(state.current?.values ?? {});
  const replaced = [...state.imported.keys()].filter((name) => existing.includes(name));
  return {
    ok: true,
    tokens: build(state.current, state.plan, state.imported),
    imported: state.imported,
    replaced,
    kept: existing.length - replaced.length,
    dropped: state.dropped,
  };
}

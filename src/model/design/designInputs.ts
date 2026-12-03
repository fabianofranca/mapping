import type { SpecTokens } from '../components/tokens';
import { tokenIndex, type TokenIndexEntry } from '../tokenIndex';
import type { ScaleStep } from './resolveTypes';

// What the inference of `resolveDesign` reads from a library (stage #3585, decision 16): the tokens in
// their default selection, the walk of a component's template and the reading of a spacing number.
// Pure, no browser API. Nothing here throws on a library without tokens, components or types.

export type Obj = Readonly<Record<string, unknown>>;

export const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- Tokens ------------------------------------------------------------------------------------------

export interface TokenFact {
  readonly name: string;
  readonly kind: 'number' | 'composite' | 'other';
  /** A number token: its value in the default selection (absent when it does not resolve). */
  readonly value?: number;
  /** A composite: its fields that are numbers. */
  readonly fields: Readonly<Record<string, number>>;
  readonly group?: string;
  /** Marked `deprecated` or `removed`. */
  readonly left: boolean;
}

export interface TokenFacts {
  /** Every token of the library, in file order. */
  readonly list: readonly TokenFact[];
  readonly byName: ReadonlyMap<string, TokenFact>;
  /** `$group` → its tokens in file order, without the `deprecated` and `removed` ones. */
  readonly groups: ReadonlyMap<string, readonly TokenFact[]>;
}

const NO_TOKENS: TokenFacts = { list: [], byName: new Map(), groups: new Map() };

function numberFields(fields: TokenIndexEntry['fields']): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (typeof value === 'number') out[key] = value;
  }
  return out;
}

function kindOf(entry: TokenIndexEntry): TokenFact['kind'] {
  if (entry.kind === 'number' || entry.kind === 'composite') return entry.kind;
  return 'other';
}

function factOf(name: string, entry: TokenIndexEntry): TokenFact {
  const left = (entry.notices ?? []).some(
    (n) => n.kind === 'deprecated' || n.kind === 'removed',
  );
  return {
    name,
    kind: kindOf(entry),
    ...(typeof entry.value === 'number' ? { value: entry.value } : {}),
    fields: numberFields(entry.fields),
    ...(entry.group === undefined ? {} : { group: entry.group }),
    left,
  };
}

function groupsOf(list: readonly TokenFact[]): Map<string, TokenFact[]> {
  const groups = new Map<string, TokenFact[]>();
  for (const fact of list) {
    if (fact.left || fact.group === undefined) continue;
    const members = groups.get(fact.group);
    if (members === undefined) groups.set(fact.group, [fact]);
    else members.push(fact);
  }
  return groups;
}

/** The tokens of a library in the default selection of every axis. Malformed tokens give none. */
export function tokenFacts(tokens: SpecTokens | undefined): TokenFacts {
  if (tokens === undefined) return NO_TOKENS;
  let index: Record<string, TokenIndexEntry>;
  try {
    index = tokenIndex(tokens);
  } catch {
    return NO_TOKENS;
  }
  const list = Object.entries(index).map(([name, entry]) => factOf(name, entry));
  return { list, byName: new Map(list.map((f) => [f.name, f])), groups: groupsOf(list) };
}

// ---- Numbers -----------------------------------------------------------------------------------------

/** The step of a number token: its value and its name. */
export function stepOfFact(
  fact: TokenFact | undefined,
  allowZero = false,
): ScaleStep | undefined {
  const value = fact?.value;
  if (fact === undefined || value === undefined) return undefined;
  return value > 0 || (allowZero && value === 0)
    ? { value, token: fact.name }
    : undefined;
}

/**
 * A number literal greater than 0, or a `{ "$token": "<name>" }` of a number token (its value in the
 * default selection, with the token name kept). Any other expression is `undefined`: the inference
 * skips it.
 */
export function quantityOf(
  node: unknown,
  facts: TokenFacts,
  allowZero = false,
): ScaleStep | undefined {
  if (typeof node === 'number') {
    return node > 0 || (allowZero && node === 0) ? { value: node } : undefined;
  }
  if (!isObject(node) || Object.keys(node).length !== 1) return undefined;
  const name = node.$token;
  return typeof name === 'string'
    ? stepOfFact(facts.byName.get(name), allowZero)
    : undefined;
}

/** Steps without repeats, ascending. The first of a value wins, but one with a token beats one without. */
export function distinctSteps(steps: Iterable<ScaleStep>): ScaleStep[] {
  const byValue = new Map<number, ScaleStep>();
  for (const step of steps) {
    const kept = byValue.get(step.value);
    if (kept === undefined || (kept.token === undefined && step.token !== undefined)) {
      byValue.set(step.value, step);
    }
  }
  return [...byValue.values()].sort((a, b) => a.value - b.value);
}

export interface Tally {
  count: number;
  token?: string;
}

/** How many times each value occurs, keeping the first token name of a value. */
export function tally(quantities: Iterable<ScaleStep>): Map<number, Tally> {
  const out = new Map<number, Tally>();
  for (const q of quantities) {
    const kept = out.get(q.value);
    if (kept === undefined) {
      out.set(q.value, {
        count: 1,
        ...(q.token === undefined ? {} : { token: q.token }),
      });
      continue;
    }
    kept.count += 1;
    if (kept.token === undefined && q.token !== undefined) kept.token = q.token;
  }
  return out;
}

export const stepOfTally = (value: number, entry: Tally): ScaleStep =>
  entry.token === undefined ? { value } : { value, token: entry.token };

// ---- Templates ---------------------------------------------------------------------------------------

/** Visits every object of a template (children, repeat templates, slot fallbacks…), without recursion. */
export function walkObjects(root: unknown, visit: (node: Obj) => void): void {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    // Children are pushed in reverse, so the stack pops them in document order.
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) stack.push(node[i]);
    } else if (isObject(node)) {
      visit(node);
      const values = Object.values(node);
      for (let i = values.length - 1; i >= 0; i -= 1) stack.push(values[i]);
    }
  }
}

/** Does the template have a `slot` node? */
export function hasSlot(template: unknown): boolean {
  let found = false;
  walkObjects(template, (node) => {
    if (node.type === 'slot') found = true;
  });
  return found;
}

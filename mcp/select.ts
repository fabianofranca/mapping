import { ToolError } from './errors';

/**
 * `select` (stage #5441, workstream D, decisions 30 and 31): an optional argument of the read tools, a JSON object
 * shaped like the answer, in the spirit of GraphQL, that says which parts of it the agent wants.
 *
 * - a key with `true` keeps that key whole;
 * - a key with an object keeps only the keys selected inside it, applied to each item when the value is a list;
 * - `"*"` selects inside every entry of an object keyed by id (`{ "types": { "*": { "symbol": true } } }`);
 * - the keys that say an answer is incomplete (`truncated`, `nextOffset`, `more`, `omitted`) always stay at the top of
 *   the answer (never inside the data, where a field of a project may have such a name);
 * - without `select` the answer is unchanged.
 *
 * A top-level key the tool's answer does not document, or an empty selection, is `invalid-arguments` with `known`
 * (the tool's top-level keys); a nested key the data lacks is simply absent. No text parser: `select` is data.
 */

type Json = Record<string, unknown>;

/** The keys that say an answer is incomplete: they stay whatever `select` asks. */
export const COMPLETENESS_KEYS: readonly string[] = [
  'truncated',
  'nextOffset',
  'more',
  'omitted',
];

/** The wildcard key: selects inside every entry of an object keyed by id. */
const WILDCARD = '*';

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a (sub)selection is: `true`, or an object of subselections. */
export type Selection = true | { readonly [key: string]: Selection };

function refuse(message: string, known: readonly string[]): ToolError {
  return new ToolError('invalid-arguments', message, { known: [...known] });
}

/** Checks the shape of a selection (every value `true` or a non-empty object) and returns it typed. */
function checkSelection(
  value: unknown,
  path: string,
  known: readonly string[],
): Selection {
  if (value === true) return true;
  if (!isRecord(value))
    throw refuse(`select${path}: a value must be \`true\` or an object`, known);
  const entries = Object.entries(value);
  if (entries.length === 0)
    throw refuse(
      path === ''
        ? 'select is empty: name at least one key of the answer'
        : `select${path} is empty: use \`true\` to keep it whole`,
      known,
    );
  // Without a prototype: a `__proto__` key of the caller's JSON is an ordinary key, never the object's prototype.
  const checked: Record<string, Selection> = Object.create(null) as Record<
    string,
    Selection
  >;
  for (const [key, sub] of entries)
    checked[key] = checkSelection(sub, `${path}.${key}`, known);
  return checked;
}

/** Validates `select` against the tool's top-level keys. Throws `invalid-arguments` with `known`. */
export function parseSelect(select: unknown, known: readonly string[]): Selection {
  const checked = checkSelection(select, '', known);
  if (checked === true)
    throw refuse('select must be an object shaped like the answer', known);
  const unknown = Object.keys(checked).filter((key) => !known.includes(key));
  if (unknown.length > 0)
    throw refuse(
      `select: unknown key${unknown.length > 1 ? 's' : ''} ${unknown.map((k) => `\`${k}\``).join(', ')}; the answer has ${known.map((k) => `\`${k}\``).join(', ')}`,
      known,
    );
  return checked;
}

/** Applies a (sub)selection to a value: a list item by item, an object key by key, anything else as it is. */
function pick(value: unknown, selection: Selection): unknown {
  if (selection === true) return value;
  if (Array.isArray(value)) return value.map((item) => pick(item, selection));
  if (!isRecord(value)) return value;
  const wildcard = selection[WILDCARD];
  // Without a prototype, like the selection: a `__proto__` key of the data is kept as the key it is.
  const result: Json = Object.create(null) as Json;
  for (const [key, entry] of Object.entries(value)) {
    const sub = Object.hasOwn(selection, key) ? selection[key] : wildcard;
    if (sub !== undefined) result[key] = pick(entry, sub);
  }
  return result;
}

/**
 * The keys of the top level `select` names, for the tools that build their answer in parts: a part nobody selected
 * is not built (decision 32). Without `select` every part is wanted.
 */
export function wantedKeys(selection: Selection | undefined): (key: string) => boolean {
  if (selection === undefined || selection === true) return () => true;
  return (key) => Object.hasOwn(selection, key);
}

/**
 * The answer the agent asked for: the parsed `selection` applied to `answer`, with the completeness keys of the top
 * level kept. `undefined` returns the answer as it is.
 */
export function pickSelected(answer: Json, selection: Selection | undefined): Json {
  if (selection === undefined) return answer;
  const result = pick(answer, selection) as Json;
  for (const key of COMPLETENESS_KEYS)
    if (Object.hasOwn(answer, key)) result[key] = answer[key];
  return result;
}

/** `select` validated against `known` and applied to `answer` (for a tool that builds the whole answer first). */
export function applySelect(
  answer: Json,
  select: unknown,
  known: readonly string[],
): Json {
  return pickSelected(
    answer,
    select === undefined ? undefined : parseSelect(select, known),
  );
}

import { shortCodesFor } from './itemRef';
import { getIn, toPath } from './objectPath';
import type { RowAnyRef, RowPathStep } from './refGrammar';
import { tableRows } from './refs';
import { fieldOf, typeOfAnnotation } from './specLookup';
import { findTableRow, type TreeRow, type TreeShape } from './tableTree';
import type { Annotation, JsonValue, Project } from './types';

// The address of a table row at any level (stage #4119, decision 15): the code of each row among the rows of its own
// table, from the field's own table down to the row. A row's `_id` is unique in the whole tree of its field, so the
// address and the stored `{ annotationId, key, rowId }` name the same row. Pure.

const codeCache = new WeakMap<readonly JsonValue[], ReadonlyMap<string, string>>();
const NO_CODES: ReadonlyMap<string, string> = new Map();

/**
 * The code of each row among the rows of one table (`value` is the field's or the cell's list), unique among
 * them. Memoized per list: the project is immutable, so a list never changes.
 */
export function rowCodesOf(value: JsonValue | undefined): ReadonlyMap<string, string> {
  if (!Array.isArray(value)) return NO_CODES;
  const cached = codeCache.get(value);
  if (cached) return cached;
  const codes = shortCodesFor(tableRows(value).map((r) => r._id));
  codeCache.set(value, codes);
  return codes;
}

/**
 * The shape of the top-level field `key` that holds rows: the table itself, or the object whose tables (through nested
 * objects) hold them (stage #4557). `null` without a type, or when the field holds no rows.
 */
export function tableShapeOfField(
  p: Project,
  annotation: Annotation,
  key: string,
): TreeShape | null {
  const type = typeOfAnnotation(p, annotation)?.type;
  const field = type ? fieldOf(type, toPath(key)[0] ?? key) : null;
  return field?.type === 'table' || field?.type === 'object' ? field : null;
}

/** The row and the rows above it, outermost first. */
function chainOf(row: TreeRow): TreeRow[] {
  const chain: TreeRow[] = [];
  for (let at: TreeRow | null = row; at !== null; at = at.parent) chain.unshift(at);
  return chain;
}

/** The code of each row of the chain, each among the rows of its own table; `null` when one is missing. */
function chainCodes(
  root: JsonValue | undefined,
  chain: readonly TreeRow[],
): string[] | null {
  const codes: string[] = [];
  let list = root;
  for (const [i, step] of chain.entries()) {
    const above = chain[i - 1];
    if (above && step.column) list = getIn(above.row, toPath(step.column));
    else if (!above && step.column && !Array.isArray(root)) {
      list = getIn(root, toPath(step.column));
    }
    const code = rowCodesOf(list).get(step.row._id);
    if (code === undefined) return null;
    codes.push(code);
  }
  return codes;
}

/**
 * The address (`row` and, below level 1, `path`) of the row `rowId` in the field `key` of `annotation` (the top-level
 * key of a table, or of an object that holds tables), with the annotation's own code. `null` when the row is not in
 * the field's tree. A row of the field's own table has no `path`, so its address is the same as before nested tables;
 * the address of a row of a table inside an object has the dotted table path as its `key` (`filters.chips`).
 */
export function rowAddress(
  annotation: Annotation,
  annotationCode: string,
  key: string,
  table: TreeShape | null,
  rowId: string,
): RowAnyRef | null {
  const root = annotation.values?.[key];
  const topCode = rowCodesOf(root).get(rowId);
  // A row of the field's own table (the usual case) is a lookup, not a walk of the tree.
  if (topCode !== undefined) {
    return { type: 'row', annotation: annotationCode, key, row: topCode };
  }
  const found = findTableRow(root, table, rowId);
  const chain = found ? chainOf(found) : [];
  const codes = chainCodes(root, chain);
  if (codes === null || codes.length === 0) return null;
  const first = chain[0] as TreeRow;
  const path: RowPathStep[] = chain
    .slice(1)
    .map((step, i) => ({ column: step.column as string, row: codes[i + 1] as string }));
  return {
    type: 'row',
    annotation: annotationCode,
    // A table inside an object: the address carries the object's keys down to the table.
    key: Array.isArray(root) ? key : `${key}.${first.column as string}`,
    row: codes[0] as string,
    ...(path.length > 0 ? { path } : {}),
  };
}

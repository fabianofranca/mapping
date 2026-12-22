import { fail } from './errors';
import { findById, updateById } from './project';
import { CHILD_ALIGN_VALUES, type ChildAlign, type Marking, type Project } from './types';

// The child's own layout on a marking (stage #5491, A1, decisions 18 and 19): `align`, `justify`, `weight` and `span`, and from stage #5622 `weightFill`.
// Pure and without DOM: the store action, the MCP and the proposal apply all go through here.

/** The keys, in the order the file writes them (`weightFill` qualifies `weight`, so it follows it). */
export const CHILD_LAYOUT_KEYS = [
  'align',
  'justify',
  'weight',
  'weightFill',
  'span',
] as const;
export type ChildLayoutKey = (typeof CHILD_LAYOUT_KEYS)[number];

/** A change of the keys: a value sets one, `null` clears it, an absent key stays as it is. */
export interface ChildLayoutPatch {
  readonly align?: ChildAlign | null;
  readonly justify?: ChildAlign | null;
  readonly weight?: number | null;
  readonly weightFill?: boolean | null;
  readonly span?: number | null;
}

/** Is the value one of the alignments (`start`, `center`, `end`, `stretch`)? */
export function isChildAlign(value: unknown): value is ChildAlign {
  return CHILD_ALIGN_VALUES.some((v) => v === value);
}

/** Is it a number greater than 0 (a `weight`)? */
export function isChildWeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Is it a boolean (a `weightFill`)? */
export function isChildWeightFill(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

/** Is it an integer of at least 1 (a `span`)? */
export function isChildSpan(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

const CHECKS: Readonly<Record<ChildLayoutKey, (value: unknown) => boolean>> = {
  align: isChildAlign,
  justify: isChildAlign,
  weight: isChildWeight,
  weightFill: isChildWeightFill,
  span: isChildSpan,
};

const EXPECTED: Readonly<Record<ChildLayoutKey, string>> = {
  align: 'one of start, center, end, stretch',
  justify: 'one of start, center, end, stretch',
  weight: 'a number greater than 0',
  weightFill: 'true or false',
  span: 'an integer of at least 1',
};

/** The keys the marking carries, in the file's order. */
export function childLayoutKeys(m: Marking): readonly ChildLayoutKey[] {
  return CHILD_LAYOUT_KEYS.filter((key) => m[key] !== undefined);
}

/** The first key of the patch whose value is outside the set, or `undefined`. */
export function invalidChildLayoutKey(
  patch: ChildLayoutPatch,
): ChildLayoutKey | undefined {
  return CHILD_LAYOUT_KEYS.find((key) => {
    const value = patch[key];
    return value !== undefined && value !== null && !CHECKS[key](value);
  });
}

/** Refuses a value outside the set (`invalid-value`, the message names the key). */
function requireValid(patch: ChildLayoutPatch): void {
  const key = invalidChildLayoutKey(patch);
  if (key !== undefined) {
    fail('invalid-value', `\`${key}\` must be ${EXPECTED[key]}`, { key });
  }
}

/** The marking with the patch applied: a `null` removes the key, so nothing is stored for an unset one. */
function patched(m: Marking, patch: ChildLayoutPatch): Marking {
  const next: Record<string, unknown> = { ...m };
  for (const key of CHILD_LAYOUT_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next as unknown as Marking;
}

function changes(m: Marking, patch: ChildLayoutPatch): boolean {
  return CHILD_LAYOUT_KEYS.some((key) => {
    const value = patch[key];
    return value !== undefined && (value ?? undefined) !== m[key];
  });
}

/**
 * Sets, changes or clears the marking's own `align`, `justify`, `weight`, `weightFill` and `span` (`null` clears a key, an absent
 * key stays). A value outside the set is `invalid-value`. It is not geometry: a lock does not stop it, and it settles
 * nothing. The same project object comes back when nothing changes.
 */
export function setChildLayout(
  p: Project,
  markingId: string,
  patch: ChildLayoutPatch,
): Project {
  requireValid(patch);
  const marking = findById(p.markings, markingId);
  if (!changes(marking, patch)) return p;
  return { ...p, markings: updateById(p.markings, markingId, (m) => patched(m, patch)) };
}

/** The keys of `source` that are set, as an object (an unset key is left out, never `undefined`). */
export function childLayoutOf(source: {
  readonly align?: ChildAlign | null;
  readonly justify?: ChildAlign | null;
  readonly weight?: number | null;
  readonly weightFill?: boolean | null;
  readonly span?: number | null;
}): {
  align?: ChildAlign;
  justify?: ChildAlign;
  weight?: number;
  weightFill?: boolean;
  span?: number;
} {
  const own: Record<string, unknown> = {};
  for (const key of CHILD_LAYOUT_KEYS) {
    const value = source[key];
    if (value !== undefined && value !== null) own[key] = value;
  }
  return own;
}

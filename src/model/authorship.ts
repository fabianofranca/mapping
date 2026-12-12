import { normalizeEmail } from './threadUsers';
import { projectIndex } from './projectIndex';
import type { Arrow, Marking, Project } from './types';

// Authorship of markings and arrows (schema v31, stage #4196). Pure: no DOM and no clock (`at` is an argument). The store
// calls `stampAuthorship` after an operation (AU2); a model operation, the MCP and a proposal never write the stamps.

/** The person a stamp names: the session's effective identity (`{ name, email }`). */
export interface Signer {
  readonly name: string;
  readonly email: string;
}

/** `created` and `edited`: who did it (absent when nobody was identified) and when (ISO 8601, UTC). */
export interface AuthorStamp {
  readonly by?: Signer;
  readonly at: string;
}

export interface StampOptions {
  /** `false` records creations only (project-wide actions: a library update, a style edit, a pack deletion). */
  readonly recordEdits: boolean;
}

/** What `editedBySomeoneElse` reads: a marking or an arrow. */
export type Authored = Pick<Marking | Arrow, 'created' | 'edited'>;

const DEFAULT_OPTIONS: StampOptions = { recordEdits: true };
const NO_OWNERS: ReadonlySet<string> = new Set();

/** A signer the schema would refuse (a blank name or email) stamps like no signer, so the file stays valid. */
function stampOf(signer: Signer | null, at: string): AuthorStamp {
  if (signer === null || signer.name.trim() === '' || signer.email.trim() === '')
    return { at };
  return { by: { name: signer.name, email: signer.email }, at };
}

function sameArray(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
}

function sameObject(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (!sameValue(a[key], b[key])) return false;
  return true;
}

/** Structural equality of stored JSON values; a key whose value is `undefined` reads as absent. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
    return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && sameArray(a, b);
  }
  return sameObject(a as Record<string, unknown>, b as Record<string, unknown>);
}

/** The owners (markings and arrows) whose annotations were added, removed, moved or changed from `before` to `after`. */
function ownersOfChangedAnnotations(
  before: Project,
  after: Project,
): ReadonlySet<string> {
  const owners = new Set<string>();
  if (before.annotations === after.annotations) return owners;
  const was = projectIndex(before).annotations;
  const is = projectIndex(after).annotations;
  for (const next of after.annotations) {
    const prev = was.get(next.id);
    if (prev === next) continue;
    if (prev !== undefined && sameValue(prev, next)) continue;
    owners.add(next.markingId);
    if (prev !== undefined) owners.add(prev.markingId);
  }
  for (const prev of before.annotations) if (!is.has(prev.id)) owners.add(prev.markingId);
  return owners;
}

/** `item` with the stamps of its creation: its own `created`, and none of the `edited` a copy may carry. */
function createdItem<T extends Authored>(item: T, stamp: AuthorStamp): T {
  const { edited: _edited, ...rest } = item;
  void _edited;
  return { ...rest, created: stamp } as T;
}

/**
 * The items of `list` stamped: the new ones (absent from `known`) get `created`; the ones that exist on both sides and
 * whose content changed (`edited` decides) get `edited`. The same array comes back when none changed.
 */
function stampList<
  T extends Authored & { readonly id: string; readonly name: string | null },
>(
  list: readonly T[],
  known: ReadonlyMap<string, T>,
  edited: (item: T, previous: T) => boolean,
  createdStamp: AuthorStamp,
  editedStamp: AuthorStamp | null,
): readonly T[] {
  let out: T[] | null = null;
  list.forEach((item, i) => {
    const previous = known.get(item.id);
    const next =
      previous === undefined
        ? createdItem(item, createdStamp)
        : editedStamp !== null && edited(item, previous)
          ? { ...item, edited: editedStamp }
          : item;
    if (next === item) return;
    out ??= list.slice();
    out[i] = next;
  });
  return out ?? list;
}

/**
 * Writes the authorship of the change from `before` to `after`:
 * - a marking or arrow whose id is only in `after` gets `created` (and loses any `edited`, whatever object it came from:
 *   a paste or a duplicate spreads the original);
 * - one on both sides gets `edited` when its `name` changed or an annotation it owns was added, removed, moved to or from
 *   it, or changed in any stored key (`recordEdits: false` skips this);
 * - nothing else counts: geometry, space, parent, slot, page, lock, `floating`, `decorative`, anchor, `needsReview`,
 *   `source`, order, and what the settle or the layout changes.
 * Call it only for a forward operation (never undo, redo or a load: they restore snapshots, which already carry their
 * authorship, and every id new to `before` would read as a creation).
 * Without a signer the stamp holds only `at` (an edit then drops the previous editor's name). An unchanged marking or
 * arrow keeps its object and a change with nothing to stamp returns `after` itself.
 */
export function stampAuthorship(
  before: Project,
  after: Project,
  signer: Signer | null,
  at: string,
  options: StampOptions = DEFAULT_OPTIONS,
): Project {
  if (
    before.markings === after.markings &&
    before.arrows === after.arrows &&
    before.annotations === after.annotations
  ) {
    return after;
  }
  const stamp = stampOf(signer, at);
  const editStamp = options.recordEdits ? stamp : null;
  const owners =
    editStamp === null ? NO_OWNERS : ownersOfChangedAnnotations(before, after);
  const index = projectIndex(before);
  const edited = (item: Marking | Arrow, previous: Marking | Arrow): boolean =>
    item.name !== previous.name || owners.has(item.id);
  const markings = stampList(after.markings, index.markings, edited, stamp, editStamp);
  const arrows = stampList(after.arrows, index.arrows, edited, stamp, editStamp);
  return markings === after.markings && arrows === after.arrows
    ? after
    : { ...after, markings, arrows };
}

/**
 * Whether the last edit came from someone other than the creator: `edited` exists and is not by the creator, compared by
 * normalized email. A missing `by` on either side counts as someone else, and without `edited` it is `false`.
 */
export function editedBySomeoneElse(item: Authored): boolean {
  const { created: first, edited: last } = item;
  if (last === undefined) return false;
  if (first?.by === undefined || last.by === undefined) return true;
  return normalizeEmail(first.by.email) !== normalizeEmail(last.by.email);
}

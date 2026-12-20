import { COMPONENT_FORMAT_VERSION_LAYOUT, type FieldValues } from './componentFormat';
import { SIBLING_FIELDS, SIBLING_PREFIX } from './expressions';

// The position among siblings in the component engine (stage #5491, A4, decision 22): the `$sibling.*` pseudo-fields
// that an instance receives, like `$style.name` and `$container.*`. Pure functions, no DOM.

/** Where a child sits among the children of its parent in the same slot (the absent slot counts as one). */
export interface InstanceSibling {
  /** From 0. */
  readonly index: number;
  readonly count: number;
  readonly first: boolean;
  readonly last: boolean;
}

/**
 * The reserved values the position hands to the engine. `first` and `last` come as `1` or `0` (a number, so
 * `$field`, `$if` and a condition read them as booleans). A root has no siblings: the four are absent and an
 * expression takes its `default`. A field of the type never has such a key (`$` is not valid in a field key).
 */
export function siblingFieldValues(sibling: InstanceSibling | undefined): FieldValues {
  if (sibling === undefined) return {};
  const [index, count, first, last] = SIBLING_FIELDS;
  return {
    [index]: sibling.index,
    [count]: sibling.count,
    [first]: sibling.first ? 1 : 0,
    [last]: sibling.last ? 1 : 0,
  };
}

/** What the grouping reads of a child: a marking or a screen instance. */
interface Child {
  readonly id: string;
  readonly slot?: string | undefined;
}

/** The slot a child sits in as a group key: a child with no stored slot shares one group (the absent slot counts as one). */
function slotGroup(m: Child): string {
  return m.slot ?? '';
}

/** The positions of one parent's children, by marking id: the siblings share the parent and the slot, in array order. */
function positionsOfChildren(children: readonly Child[]): Map<string, InstanceSibling> {
  const groups = new Map<string, Child[]>();
  for (const child of children) {
    const key = slotGroup(child);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [child]);
    else group.push(child);
  }
  const result = new Map<string, InstanceSibling>();
  for (const group of groups.values()) {
    group.forEach((m, index) =>
      result.set(m.id, {
        index,
        count: group.length,
        first: index === 0,
        last: index === group.length - 1,
      }),
    );
  }
  return result;
}

/** The positions of a list of children that share one parent (a screen's instances, a marking's children), by id, in list order. */
export function siblingPositionsOfList(
  kids: readonly Child[],
): ReadonlyMap<string, InstanceSibling> {
  return positionsOfChildren(kids);
}

const usesCache = new WeakMap<object, boolean>();

function mentionsSibling(node: unknown): boolean {
  if (typeof node === 'string') return node.includes(SIBLING_PREFIX);
  if (node === null || typeof node !== 'object') return false;
  const items: unknown[] = Array.isArray(node) ? node : Object.values(node);
  return items.some(mentionsSibling);
}

/**
 * Does the component cite a `$sibling.*` pseudo-field anywhere (template, sizing, weight)? Memoized by the component, so
 * the drawing only hands the position to a component that reads it: the others keep their values (and their cache)
 * when a sibling comes or goes.
 */
export function usesSibling(component: object): boolean {
  const known = usesCache.get(component);
  if (known !== undefined) return known;
  // `$sibling.*` is only valid from formatVersion 5: an older component is never scanned.
  const { formatVersion } = component as { formatVersion?: unknown };
  const uses =
    typeof formatVersion === 'number' && formatVersion < COMPONENT_FORMAT_VERSION_LAYOUT
      ? false
      : mentionsSibling(component);
  usesCache.set(component, uses);
  return uses;
}

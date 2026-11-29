import type { Project } from '../model/types';

// Whether two projects hold the same content, for a layout that put everything back: the collections of a
// project share their items between neighbors, so only the items that are not identical are compared in depth.

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [keysA, keysB] = [Object.keys(a), Object.keys(b)];
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (key) =>
      Object.hasOwn(b, key) &&
      same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

/** Structural equality of two projects (an identical item is skipped without looking inside it). */
export function sameProject(a: Project, b: Project): boolean {
  return a === b || same(a, b);
}

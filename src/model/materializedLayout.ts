import { arrangeMarking, plainNoneOffsets, type NoneOffsets } from './componentArrange';
import {
  componentMinSize,
  markingComponent,
  type ComponentCatalog,
} from './componentCatalog';
import type { TextMeasurer } from './components/instantiate';
import { fail } from './errors';
import type { SettleOptions } from './hierarchySettle';
import { layoutDelta } from './layoutDelta';
import { treeRootOf, treeRoots } from './materializedTrees';
import type { ModelMessage } from './modelMessage';
import { natureOf } from './nature';
import { projectIndex } from './projectIndex';
import type { Project } from './types';

// The continuous layout of the materialized trees (stage #3136, decisions 9 to 18): a materialized marking is
// always the size of its materialization. `layoutTrees` lays out whole trees, `layoutChanged` only the trees whose
// inputs changed between two projects (`layoutDelta`), and `fitToMaterialization` the tree of one marking. The
// model's operations do not lay out (they have no catalog or measurer): the store, the batch and the previews do.
// A layout is a pure function of its inputs and idempotent: laying out a laid-out tree returns the same `Project`.

export interface LayoutResult {
  readonly project: Project;
  /** What did not fit or was clamped, one warning per line, without repeats (of equal text). */
  readonly warnings: readonly ModelMessage[];
}

/** Lays out the trees with these roots (default: every tree), one after the other. */
export function layoutTrees(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  roots: readonly string[] = treeRoots(p),
  options?: SettleOptions & { readonly noneOffsets?: NoneOffsets },
): LayoutResult {
  let project = p;
  const warnings = new Map<string, ModelMessage>();
  for (const root of roots) {
    // An earlier tree's layout (a followed anchor) may have changed what the root is: read it again.
    if (treeRootOf(project, root) !== root) continue;
    const laid = arrangeMarking(project, catalog, root, measure, options);
    project = laid.project;
    for (const warning of laid.warnings) warnings.set(warning.text, warning);
  }
  return { project, warnings: [...warnings.values()] };
}

/**
 * Lays out only the trees whose inputs changed between `before` (laid out) and `after`, in full: the result
 * equals `layoutTrees(after)` of those trees. A child of a plain `none` slot keeps its offset from the slot box
 * (decision 16), read from `before`. The same `Project` when no tree changed.
 */
export function layoutChanged(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  options?: SettleOptions,
): LayoutResult {
  const roots = [...layoutDelta(before, after)];
  if (roots.length === 0) return { project: after, warnings: [] };
  const noneOffsets = plainNoneOffsets(before, after, catalog, measure, roots);
  return layoutTrees(after, catalog, measure, roots, { ...options, noneOffsets });
}

/**
 * The layout that follows an operation (decision 10): the trees whose inputs changed between `before` (the project the
 * operation started from) and `after` (its result), with the settle options of an operation (`before` for the
 * perspectives, the components' minimum sizes). The store's hook, the MCP batch and the previews all lay out
 * through this one. The same `Project` when no tree changed or the catalog is empty.
 */
export function layoutAfterOperation(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  settle = true,
): LayoutResult {
  if (catalog.size === 0) return { project: after, warnings: [] };
  return layoutChanged(before, after, catalog, measure, {
    settle,
    before,
    minSizeOf: (id) => componentMinSize(after, catalog, id),
  });
}

/**
 * Fit to materialization (decision 20): lays out the tree of the marking, writing the empty `$field` values.
 * Fails with `not-found` and `not-fittable` (an observation marking: nothing materializes it). A lock does not
 * stop it (decision 18). The same `Project` when the tree already is what its materialization gives.
 */
export function fitToMaterialization(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  measure: TextMeasurer,
  options?: SettleOptions,
): LayoutResult {
  if (!projectIndex(p).markings.has(markingId)) fail('not-found', markingId);
  const root =
    natureOf(p, markingId) === 'materialized' ? treeRootOf(p, markingId) : null;
  if (root === null || markingComponent(p, catalog, markingId) === null)
    fail('not-fittable', markingId);
  return layoutTrees(p, catalog, measure, [root], options);
}

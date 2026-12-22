import { arrangeMarking, plainNoneOffsets, type NoneOffsets } from './componentArrange';
import type { PeopleLookup } from './mentions';
import {
  componentMinSize,
  markingComponent,
  markingHugAxes,
  type ComponentCatalog,
} from './componentCatalog';
import type { TextMeasurer } from './components/instantiate';
import { TEXT_SIZE_SHARE } from './components/textTolerance';
import { mayLieOutside } from './edgeRule';
import { containsRect, imagePixelRect } from './geometry';
import { fail } from './errors';
import { settleFrom, type SettleOptions } from './hierarchySettle';
import { layoutDelta } from './layoutDelta';
import { treeMembers, treeRootOf, treeRoots } from './materializedTrees';
import type { ModelMessage } from './modelMessage';
import { natureOf } from './nature';
import { projectIndex } from './projectIndex';
import type { Marking, Project, Rect } from './types';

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

/**
 * What a layout generator yields after each tree: the project so far (the warnings come with the final result). It is
 * **not settled**: the pass settles once, at its end, so only the generator's return value is a settled project.
 */
export interface LayoutStep {
  readonly project: Project;
  /** The root of the tree this step laid out, and the warnings that tree's layout gave (stage #4002, decision 27). */
  readonly root: string;
  readonly warnings: readonly ModelMessage[];
}

/** A layout one tree at a time: a step per tree, and the whole result as the return value. */
export type LayoutSteps = Generator<LayoutStep, LayoutResult, void>;

/**
 * Lays out the trees with these roots, one after the other, and yields the layout so far after each tree (stage #3560,
 * decision 11): a caller that must give the event loop back or stop between two trees (the MCP batch) drives this one.
 * The generator returns the whole result, which is what `layoutTrees` gives. A synchronous generator with no browser or
 * Node API.
 *
 * The pass settles once, at its end (stage #3750, decision 2): each tree is laid out with `settle: false` and the
 * settle runs from `p`, the project the pass started from, so what the steps yield is not settled and the result is.
 * A settle after every tree reconciled the perspectives against a delta that grew with each tree (O(trees × project)).
 * Nothing settles when the pass changed nothing or `options.settle` is `false`. `arrangeMarking` on its own still
 * settles at its end.
 */
export function* layoutTreeSteps(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  roots: readonly string[] = treeRoots(p),
  options?: SettleOptions & { readonly noneOffsets?: NoneOffsets },
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutSteps {
  let project = p;
  const warnings = new Map<string, ModelMessage>();
  const arrangeOptions = { ...options, settle: false };
  for (const root of roots) {
    // An earlier tree's layout (a followed anchor) may have changed what the root is: read it again.
    if (treeRootOf(project, root) !== root) continue;
    const laid = arrangeMarking(project, catalog, root, measure, arrangeOptions, people);
    project = laid.project;
    for (const warning of laid.warnings) warnings.set(warning.text, warning);
    yield { project, root, warnings: laid.warnings };
  }
  if (project !== p) project = settleFrom(p, project, options);
  return { project, warnings: [...warnings.values()] };
}

/** Runs a layout generator to its end: the result its steps lead to. */
function drain(steps: LayoutSteps): LayoutResult {
  let next = steps.next();
  while (next.done !== true) next = steps.next();
  return next.value;
}

/** Lays out the trees with these roots (default: every tree), one after the other. */
export function layoutTrees(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  roots: readonly string[] = treeRoots(p),
  options?: SettleOptions & { readonly noneOffsets?: NoneOffsets },
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutResult {
  return drain(layoutTreeSteps(p, catalog, measure, roots, options, people));
}

/**
 * The steps of `layoutChanged` (stage #3560, decision 11): it yields after each tree it lays out, so the MCP batch can
 * check for a cancellation between two trees, and returns the result `layoutChanged` gives. Nothing is yielded when no
 * tree changed.
 */
export function* layoutChangedSteps(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  options?: SettleOptions,
  beforeCatalog?: ComponentCatalog,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutSteps {
  const roots = [
    ...layoutDelta(before, after, { before: beforeCatalog, after: catalog }),
  ];
  if (roots.length === 0) return { project: after, warnings: [] };
  const noneOffsets = plainNoneOffsets(before, after, catalog, measure, roots, people);
  return yield* layoutTreeSteps(
    after,
    catalog,
    measure,
    roots,
    {
      ...options,
      noneOffsets,
    },
    people,
  );
}

/**
 * Lays out only the trees whose inputs changed between `before` (laid out) and `after`, in full: the result
 * equals `layoutTrees(after)` of those trees. With `beforeCatalog` (the catalog `before` was laid out with), a library
 * whose specialization changed lays out only the trees of the types its new version changes (stage #3883); without it,
 * every tree of that library. Either way, a change to a library's `tokens` or `fonts` also lays out the trees of the
 * other libraries that read them (stage #2966). A child of a plain `none` slot keeps its offset from the slot box
 * (decision 16), read from `before`. The same `Project` when no tree changed.
 */
export function layoutChanged(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  options?: SettleOptions,
  beforeCatalog?: ComponentCatalog,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutResult {
  return drain(
    layoutChangedSteps(before, after, catalog, measure, options, beforeCatalog, people),
  );
}

/** The settle options of the layout that follows an operation (see `layoutAfterOperation`). */
function operationOptions(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  settle: boolean,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): SettleOptions {
  return {
    settle,
    before,
    minSizeOf: (id) => componentMinSize(after, catalog, id, undefined, people),
  };
}

/**
 * The steps of `layoutAfterOperation` (stage #3560, decision 11): one per tree it lays out, the result as the return
 * value. The MCP batch's flush drives it to check for a cancellation between two trees.
 */
export function* layoutAfterOperationSteps(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  settle = true,
  beforeCatalog?: ComponentCatalog,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutSteps {
  if (catalog.size === 0) return { project: after, warnings: [] };
  return yield* layoutChangedSteps(
    before,
    after,
    catalog,
    measure,
    operationOptions(before, after, catalog, settle, people),
    beforeCatalog,
    people,
  );
}

/**
 * The steps of a layout of **every** tree after an operation, for a flush whose measurer changed (stage #2966, decision
 * 6): the delta (`layoutDelta`) compares projects and catalogs, and a font book is neither, so a batch whose fonts
 * changed lays out every tree of `after` with the settle options of an operation and the `none` offsets read from
 * `before` (with `beforeMeasure`, the measurer `before` was laid out with), as `layoutAfterOperationSteps` gives them. One step per tree; the result is the one of `layoutTrees`.
 */
export function* layoutAllAfterOperationSteps(
  before: Project,
  after: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  settle = true,
  beforeMeasure: TextMeasurer = measure,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutSteps {
  if (catalog.size === 0) return { project: after, warnings: [] };
  const roots = treeRoots(after);
  if (roots.length === 0) return { project: after, warnings: [] };
  // The slots of `before` are drawn with the measurer `before` was laid out with, not the new one.
  const noneOffsets = plainNoneOffsets(
    before,
    after,
    catalog,
    beforeMeasure,
    roots,
    people,
  );
  return yield* layoutTreeSteps(
    after,
    catalog,
    measure,
    roots,
    {
      ...operationOptions(before, after, catalog, settle, people),
      noneOffsets,
    },
    people,
  );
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
  beforeCatalog?: ComponentCatalog,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutResult {
  return drain(
    layoutAfterOperationSteps(
      before,
      after,
      catalog,
      measure,
      settle,
      beforeCatalog,
      people,
    ),
  );
}

/**
 * Fit to materialization (decision 20): lays out the tree of each marking, writing the empty `$field` values.
 * Several markings of one tree lay it out once. Fails with `not-found` and `not-fittable` (an observation marking:
 * nothing materializes it). A lock does not stop it (decision 18). The same `Project` when the trees already are
 * what their materialization gives.
 */
export function fitToMaterialization(
  p: Project,
  catalog: ComponentCatalog,
  markingIds: string | readonly string[],
  measure: TextMeasurer,
  options?: SettleOptions,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): LayoutResult {
  const roots = new Set<string>();
  for (const markingId of typeof markingIds === 'string' ? [markingIds] : markingIds) {
    if (!projectIndex(p).markings.has(markingId)) fail('not-found', markingId);
    const root =
      natureOf(p, markingId) === 'materialized' ? treeRootOf(p, markingId) : null;
    if (root === null || markingComponent(p, catalog, markingId) === null)
      fail('not-fittable', markingId);
    roots.add(root);
  }
  return layoutTrees(p, catalog, measure, [...roots], options, people);
}

/** The most an image pixel of gap a stored size may have from the layout (the measurers' gap with a library font). */
export const SIZE_TOLERANCE = 1;

/**
 * The share of the layout's size that a `hug` axis tolerates besides `SIZE_TOLERANCE` (decision 12 of #3248): the text
 * that sizes it measures a little differently on another machine. The text overflow checks of the drawing engine share it.
 */
export { TEXT_SIZE_SHARE };

/**
 * Memo of `sizeDifferences` per tree (decision 20), keyed by the tree's inputs by identity (the markings, annotations,
 * specializations and containers it reads), like the drawing cache: an edit lays out only the trees it changed.
 * It starts over when the catalog, the measurer or the names are another.
 */
export interface LayoutCache {
  catalog: ComponentCatalog | null;
  measure: TextMeasurer | null;
  /** The names the layout read (compared by identity, like the measurer). */
  people: PeopleLookup | undefined;
  readonly trees: Map<string, TreeEntry>;
}

interface TreeEntry {
  readonly inputs: readonly unknown[];
  /** The marking id → component annotation id of each member whose size differs. */
  readonly differing: ReadonlyMap<string, string>;
}

export function createLayoutCache(): LayoutCache {
  return { catalog: null, measure: null, people: undefined, trees: new Map() };
}

const NO_DIFFERENCES: ReadonlyMap<string, string> = new Map();

/** What the layout of the tree rooted at `root` reads, as objects compared by identity. */
function treeInputs(p: Project, root: string): readonly unknown[] {
  const index = projectIndex(p);
  const rootMarking = index.markings.get(root) as Marking;
  const { containerId, parentId } = rootMarking;
  const inputs: unknown[] = [
    p.direction,
    p.drawingMode,
    containerId === null ? null : index.containers.get(containerId),
    parentId === null ? null : index.markings.get(parentId),
  ];
  for (const id of treeMembers(p, root)) {
    const marking = index.markings.get(id) as Marking;
    const annotations = index.annotationsByMarking.get(id) ?? [];
    // The child's own layout (decision 20 of #5491) is read by the parent's slot; the marking's identity already moves
    // with it, and the five keys (`weightFill` included, decision 18 of #5622) are named so the dependency stays visible.
    inputs.push(
      marking,
      marking.align,
      marking.justify,
      marking.weight,
      marking.weightFill,
      marking.span,
    );
    inputs.push(annotations.length);
    for (const a of annotations)
      inputs.push(a, a.type === null ? null : index.specializations.get(a.type.specId));
    // An anchored marking snaps to its target, which may be outside the tree.
    if (marking.anchor != null) inputs.push(index.markings.get(marking.anchor.to));
  }
  return inputs;
}

function sameInputs(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** The tolerance (px) of one axis: `max(SIZE_TOLERANCE, TEXT_SIZE_SHARE × the layout's size)` on a `hug` axis. */
function axisTolerance(hug: boolean, wanted: number): number {
  return hug ? Math.max(SIZE_TOLERANCE, TEXT_SIZE_SHARE * wanted) : SIZE_TOLERANCE;
}

/**
 * The two rectangles differ in width or height by more than the axis tolerance (the position is not compared): 1 px,
 * and on a `hug` axis (`hug`) up to 5% of the layout's size (`wanted`), which absorbs the text measurers' gap.
 */
function sizeGap(
  stored: Rect,
  wanted: Rect,
  hug: { readonly width: boolean; readonly height: boolean } | null,
): boolean {
  return (
    Math.abs(stored.width - wanted.width) >
      axisTolerance(hug?.width === true, wanted.width) ||
    Math.abs(stored.height - wanted.height) >
      axisTolerance(hug?.height === true, wanted.height)
  );
}

/**
 * A laid-out child (the edge rule, D1) that the layout puts past its container's edge while the stored rectangle was
 * pushed back inside it (what the layout did before the rule): it lists as differing, and Fit puts it back outside.
 */
function pushedInside(
  p: Project,
  laid: Project,
  stored: Marking,
  target: Marking,
): boolean {
  if (!mayLieOutside(laid, target) || stored.containerId === null) return false;
  const image = projectIndex(p).containers.get(stored.containerId);
  if (image === undefined) return false;
  const bounds = imagePixelRect(image);
  return containsRect(bounds, stored.rect) && !containsRect(bounds, target.rect);
}

/** Does the member's stored rectangle differ from the layout's (a size gap, or a child pushed back inside)? */
function memberDiffers(
  p: Project,
  laid: Project,
  catalog: ComponentCatalog,
  id: string,
  stored: Marking,
  target: Marking,
  people: PeopleLookup | undefined,
): boolean {
  if (pushedInside(p, laid, stored, target)) return true;
  // Within 1 px nothing differs on any axis: only a gap past it reads the sizing for the `hug` tolerance.
  return (
    sizeGap(stored.rect, target.rect, null) &&
    sizeGap(stored.rect, target.rect, markingHugAxes(p, catalog, id, people))
  );
}

/**
 * The members of the tree whose stored size is not the layout's (more than 1 px on an axis, or more than 5% on a `hug`
 * one).
 */
function differingMembers(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  root: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ReadonlyMap<string, string> {
  const laid = layoutTrees(
    p,
    catalog,
    measure,
    [root],
    { settle: false },
    people,
  ).project;
  if (laid === p) return NO_DIFFERENCES;
  const [was, wanted] = [projectIndex(p).markings, projectIndex(laid).markings];
  const found = new Map<string, string>();
  for (const id of treeMembers(p, root)) {
    const [stored, target] = [was.get(id), wanted.get(id)];
    if (stored === undefined || target === undefined) continue;
    if (!memberDiffers(p, laid, catalog, id, stored, target, people)) continue;
    const annotation = markingComponent(p, catalog, id)?.annotation.id;
    if (annotation !== undefined) found.set(id, annotation);
  }
  return found.size === 0 ? NO_DIFFERENCES : found;
}

/** The memo starts over when the catalog or the measurer is another. */
function prepareCache(
  cache: LayoutCache,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  people: PeopleLookup | undefined,
): void {
  if (cache.catalog === catalog && cache.measure === measure && cache.people === people)
    return;
  cache.trees.clear();
  cache.catalog = catalog;
  cache.measure = measure;
  cache.people = people;
}

/** The memo entry of the tree: the cached one while its inputs are the same objects, else laid out again. */
function treeEntry(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  cache: LayoutCache,
  root: string,
  people: PeopleLookup | undefined,
): TreeEntry {
  const inputs = treeInputs(p, root);
  const cached = cache.trees.get(root);
  if (cached !== undefined && sameInputs(cached.inputs, inputs)) return cached;
  const entry = {
    inputs,
    differing: differingMembers(p, catalog, measure, root, people),
  };
  cache.trees.set(root, entry);
  return entry;
}

/**
 * "Size differs from its materialization" (decision 20, `size-differs`): the materialized markings whose stored
 * size is not what the layout of their tree gives (more than `SIZE_TOLERANCE` px on an axis, or more than
 * `TEXT_SIZE_SHARE` of the layout's size on a `hug` one), each with the id of
 * its component annotation. A tree whose component the catalog lacks is not laid out, so it has none. The model does
 * not make the pending item from it: `src/store/derived.ts` and the MCP do, like `component-overflow`. With a
 * `cache`, a tree whose inputs did not change since the last call is not laid out again.
 */
export function sizeDifferences(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  cache: LayoutCache = createLayoutCache(),
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ReadonlyMap<string, string> {
  if (catalog.size === 0) return NO_DIFFERENCES;
  prepareCache(cache, catalog, measure, people);
  const seen = new Set<string>();
  const found = new Map<string, string>();
  for (const root of treeRoots(p)) {
    seen.add(root);
    for (const [id, annotation] of treeEntry(p, catalog, measure, cache, root, people)
      .differing)
      found.set(id, annotation);
  }
  for (const root of cache.trees.keys()) if (!seen.has(root)) cache.trees.delete(root);
  return found;
}

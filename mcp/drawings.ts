import {
  accessibilityAudit,
  createDrawingCache,
  projectIssues,
  sizeDifferences,
  type AccessibilityAudit,
  type AnnotationIssue,
  type ComponentDrawings,
} from '../src/model';
import { builtinFontBook, measurerFor } from './image/textMeasurer';
import { drawingKeyOfLoaded, type LoadedProject } from './projects';

// One plumbing (stage #1080, SL4, decision 7): the drawing cache feeds the app (`src/store/derived.ts`) and the
// MCP reads (views, lists, counts) alike. Here the drawings of a loaded project are instantiated once per
// content key (revision, specializations, component texts and fonts: `LoadedProject.drawingKey`), because each
// call reloads the project and its `catalog` and `fonts` are new objects: identity would never hit.

interface Entry {
  readonly key: string;
  readonly drawings: ComponentDrawings;
  /** The model's issues plus the drawing's, built on first use. */
  issues?: ReadonlyMap<string, readonly AnnotationIssue[]>;
  /** The markings whose size differs from their materialization (stage #3136), built on first use. */
  sizeDiffers?: ReadonlyMap<string, string>;
  /** The accessibility audit (stage #1128), built on first use with this entry's drawings. */
  audit?: AccessibilityAudit;
}

/** How many projects the memo keeps (the oldest one leaves first). */
const MAX_ENTRIES = 4;
const entries = new Map<string, Entry>();
/** A project without a valid key (P3): one entry per loaded object, so a list does not instantiate per row. */
const unkeyed = new WeakMap<LoadedProject, Entry>();

function instantiate(loaded: LoadedProject, containerId?: string): ComponentDrawings {
  const fonts = loaded.fonts ?? builtinFontBook();
  return createDrawingCache()(
    loaded.project,
    loaded.catalog,
    measurerFor(fonts),
    0,
    undefined,
    containerId,
    loaded.people,
  );
}

function entryOf(loaded: LoadedProject): Entry {
  const key = drawingKeyOfLoaded(loaded);
  if (key === undefined) {
    const own = unkeyed.get(loaded) ?? { key: '', drawings: instantiate(loaded) };
    unkeyed.set(loaded, own);
    return own;
  }
  const dir = loaded.location.dir;
  const hit = entries.get(dir);
  if (hit !== undefined && hit.key === key) {
    entries.delete(dir);
    entries.set(dir, hit);
    return hit;
  }
  const entry: Entry = { key, drawings: instantiate(loaded) };
  entries.delete(dir);
  entries.set(dir, entry);
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
  return entry;
}

/**
 * One container's drawings, as `render_container` draws a container (`createDrawingCache`'s `containerId`), not memoized:
 * the design audit draws a changed container in each other drawing mode, and the whole project would be drawn once per
 * container and mode (decision 8 of #5393). A container's drawing depends only on its own markings and pin.
 */
export function containerDrawings(
  loaded: LoadedProject,
  containerId: string,
): ComponentDrawings {
  return instantiate(loaded, containerId);
}

/** The drawings of the project's component markings (memoized by content). */
export function projectDrawings(loaded: LoadedProject): ComponentDrawings {
  return entryOf(loaded).drawings;
}

/**
 * The materialized markings whose stored rectangle is not what the layout of their tree gives (`size-differs`, decision 20
 * of #3136), by marking id → component annotation id, memoized with the drawings by content key.
 */
export function projectSizeDifferences(
  loaded: LoadedProject,
): ReadonlyMap<string, string> {
  const entry = entryOf(loaded);
  entry.sizeDiffers ??= sizeDifferences(
    loaded.project,
    loaded.catalog,
    measurerFor(loaded.fonts ?? builtinFontBook()),
    undefined,
    loaded.people,
  );
  return entry.sizeDiffers;
}

/**
 * The accessibility audit of the project (`accessible-label-missing` issues and `touch-target-small`
 * findings per annotation), memoized with the drawings by content key: two reads on the same revision
 * audit once. Only the annotations that have something are in the map.
 */
export function projectAudit(loaded: LoadedProject): AccessibilityAudit {
  const entry = entryOf(loaded);
  entry.audit ??= accessibilityAudit(loaded.project, { drawings: entry.drawings });
  return entry.audit;
}

function mergeDrawingIssues(
  base: ReadonlyMap<string, readonly AnnotationIssue[]>,
  drawings: ComponentDrawings,
  differing: ReadonlyMap<string, string>,
  audit: AccessibilityAudit,
): ReadonlyMap<string, readonly AnnotationIssue[]> {
  let merged: Map<string, readonly AnnotationIssue[]> | undefined;
  const add = (annotationId: string, issue: AnnotationIssue) => {
    merged ??= new Map(base);
    merged.set(annotationId, [...(merged.get(annotationId) ?? []), issue]);
  };
  for (const d of drawings.values()) {
    if (d.overflow) add(d.annotationId, { code: 'component-overflow' });
    for (const { annotationId, ...issue } of d.slotIssues) add(annotationId, issue);
  }
  // "Size differs from its materialization" (decision 20 of #3136): the model does not produce it, the drawing's reads do.
  for (const annotationId of differing.values())
    add(annotationId, { code: 'size-differs' });
  for (const [annotationId, entry] of audit) {
    for (const issue of entry.issues) add(annotationId, issue);
  }
  return merged ?? base;
}

/**
 * The pending items of every annotation: the model's (`projectIssues`) plus the drawing's
 * (`component-overflow`, `size-differs`, `slot-not-accepted`, `slot-full`, `slot-hidden`, `slot-missing`) and the audit's (`accessible-label-missing`),
 * in the same shape and order as `derived.issues`. It is the model's own map when none of them has anything.
 */
export function projectIssuesWithDrawings(
  loaded: LoadedProject,
): ReadonlyMap<string, readonly AnnotationIssue[]> {
  const entry = entryOf(loaded);
  if (entry.issues !== undefined) return entry.issues;
  const issues = mergeDrawingIssues(
    projectIssues(loaded.project),
    entry.drawings,
    projectSizeDifferences(loaded),
    projectAudit(loaded),
  );
  entry.issues = issues;
  return issues;
}

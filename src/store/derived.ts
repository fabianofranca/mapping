import { computed, signal, untracked, type ReadonlySignal } from '@preact/signals';
import { t } from '../i18n';
import {
  EMPTY_CATALOG,
  type PeopleLookup,
  NO_DRAWINGS,
  accessibilityAudit,
  buildAuditRows,
  markingComponent,
  typeSlots,
  acceptedPending,
  buildIncompleteList,
  buildListing,
  changeStatus,
  changeType,
  checkRemoteImageUrl,
  compareProposals,
  componentTypes,
  createDrawingCache,
  filterChanges,
  layerDotsByMarking,
  liveRemovals,
  withRemovedItems,
  leftBehind,
  levelType,
  markingLockStates,
  markingVisibility,
  memoByProject,
  auditedCount,
  createLayoutCache,
  layoutAfterOperation,
  previewProject,
  withEditedValue,
  sizeFieldsOf,
  sizeDifferences,
  projectIndex,
  structuralMarkingIds,
  suggestDensities,
  projectIssues,
  reviewKey,
  canConcludeProposal,
  replacementPairs,
  replacementWarnings as replacementWarningsOf,
  decidersOf,
  reviewProgress,
  type ProposalDecider,
  reviewTree,
  sceneRemoteImageUrls,
  summarizeDecisions,
  validateAccepted,
  type AcceptedValidation,
  type AccessibilityAudit,
  type Annotation,
  type AnnotationIssue,
  type AuditFinding,
  type TouchTargetOverlapFinding,
  type TouchTargetSmallFinding,
  type AuditRow,
  type Change,
  type ChangeEntity,
  type ChangeComparison,
  type ChangeStatus,
  type ChangeType,
  type ComponentCatalog,
  type ComponentDrawings,
  type ComponentType,
  type DensitySuggestion,
  type IncompleteImage,
  type Layer,
  type LayerDot,
  type Perspective,
  type LeftBehind,
  type ModelMessage,
  type LevelSummary,
  type ListedImage,
  type Marking,
  type MarkingLockState,
  type MarkingVisibility,
  type PatchResult,
  type Project,
  type ResizeAxes,
  type ProjectContainer,
  type ProjectSpecialization,
  type Proposal,
  type ProposalApplied,
  type ProposalNote,
  type ReviewFilters,
  type ReviewProgress,
  type ProjectWithRemoved,
  type ReplacementPairs,
  type ReplacementWarning,
  type ReviewTree,
  latestRevisionSummary,
  layerIconRef,
  layerMarkers as modelLayerMarkers,
  type LayerMarkerEntry,
  type LayerMarkerMap,
  visibleRevisedChanges,
} from '../model';
import type { SceneNode } from '../model/components/scene';
import { changesByPage, NO_PAGE_CHANGES, type PageChanges } from './changePages';
import type { ProjectStore } from './history';
import type { MergeIncoming } from './mergeIncoming';
import * as imagePermissions from './imagePermissions';
import type { PackageImages } from '../storage/packageImages';
import { annotationsHoldingTags } from './tagActions';
import { NO_PERSPECTIVE, projectInPerspective } from './perspectiveShown';
import { showComponentsOnPhotos } from './settings';
import { memoizedTextMeasurer, textMeasurer } from './textMeasure';
import {
  NO_THREAD_SOURCES,
  createThreadDerived,
  type ThreadDerived,
  type ThreadSources,
} from './threadDerived';
import { RESTORE_PROPOSAL_PREFIX } from './historyRestore';
import type { EditorUi } from './ui';
import { withViewDrawingMode } from './viewDrawingMode';

// Derived editor state (docs/ARCHITECTURE.md, "Performance"): computed once from the project
// and the UI and read by the canvas, panel and list. Nothing here depends on the viewport, so
// pan and zoom recompute none of it.

export interface EditorDerived {
  /** The open perspective (`null` = the Main one): the interface reads its name and layers. */
  readonly perspective: ReadonlySignal<Perspective | null>;
  /** Pending items per annotation (only the incomplete ones). */
  readonly issues: ReadonlySignal<ReadonlyMap<string, readonly AnnotationIssue[]>>;
  /**
   * The materialized markings whose stored size is not what the layout of their tree gives (`size-differs`, stage
   * #3136, decision 20), each with its component annotation. Memoized per tree: an edit lays out only the trees it
   * changed. The same map while nothing changes.
   */
  readonly sizeDiffers: ReadonlySignal<ReadonlyMap<string, string>>;
  /** Annotations of each marking, in project order. */
  readonly annotationsByMarking: ReadonlySignal<
    ReadonlyMap<string, readonly Annotation[]>
  >;
  /**
   * The markings of the project in view by space (the container id; `null` = the canvas), in
   * project order: the candidates for a marking's anchor are those of the same space (`canAnchorTo`).
   * The same map while the project does not change.
   */
  readonly markingsBySpace: ReadonlySignal<
    ReadonlyMap<string | null, readonly Marking[]>
  >;
  /** Indicators (dots) of each marking, over every layer. */
  readonly layerDots: ReadonlySignal<ReadonlyMap<string, readonly LayerDot[]>>;
  /** Visibility of each marking: `full`, or `hidden` (only View mode hides one). */
  readonly markingVisibility: ReadonlySignal<ReadonlyMap<string, MarkingVisibility>>;
  /** Markings with an incomplete annotation in any layer (alert on the canvas). */
  readonly incompleteMarkings: ReadonlySignal<ReadonlySet<string>>;
  /** Markings with locked geometry (own or inherited from the parent); free ones do not appear. */
  readonly markingLocks: ReadonlySignal<ReadonlyMap<string, MarkingLockState>>;
  /** Whether any image or marking has locked geometry (shortcut to avoid computing needlessly). */
  readonly hasLocks: ReadonlySignal<boolean>;
  /** List View data, with its filters. */
  readonly listing: ReadonlySignal<readonly ListedImage[]>;
  /** Pending items grouped by image, for the Incomplete window (B5). */
  readonly incompleteList: ReadonlySignal<readonly IncompleteImage[]>;
  /** How many annotations are incomplete in the project (all layers). */
  readonly incompleteCount: ReadonlySignal<number>;
  /**
   * How many annotations have an accessibility warning (`touch-target-small` or `touch-target-overlap`; Notices window tab and status bar;
   * without filters).
   */
  readonly auditedCount: ReadonlySignal<number>;
  /**
   * The accessibility audit's warnings (`touch-target-small`, `touch-target-overlap`) by marking (stage #1127); only the
   * markings with a warning appear. The same map while the warnings do not change. The pending
   * `accessible-label-missing` is not here: it is in `issues`.
   */
  readonly auditFindings: ReadonlySignal<ReadonlyMap<string, readonly AuditFinding[]>>;
  /** The rows of the Notices window's Accessibility section . */
  readonly auditList: ReadonlySignal<readonly AuditRow[]>;
  /** Anchored threads (Comments stage): window rows, counts and threads per item. */
  readonly threads: ThreadDerived;
  /**
   * Density suggestion for each container from the ready-made sizes of the applied specializations
   * (`suggestDensity`; only containers with a suggestion appear). It depends only on the containers and
   * specializations, never on the viewport: pan and zoom do not recompute it, and the same table
   * comes back
   * while none of that changes.
   */
  readonly densitySuggestions: ReadonlySignal<ReadonlyMap<string, DensitySuggestion>>;
  /** Components of the specializations applied to the project (empty while they load). */
  readonly catalog: ReadonlySignal<ComponentCatalog>;
  /**
   * Drawings of the components of the project in view, per marking, in drawing order. An edit
   * re-instantiates only the changed marking; the others keep the same object (the canvas compares by
   * identity). It follows undo, external reload and the review's Proposed view.
   */
  readonly componentScenes: ReadonlySignal<ComponentDrawings>;
  /**
   * The default-content fields that mean nothing now (#1080, decision 14): per annotation that
   * draws a component, each field of a slot that holds children, with the slot's name. Read from the
   * drawing cache (`ComponentDrawing.inactiveFields` and `slots`), never recomputed by the panel;
   * the same map while nothing changed.
   */
  readonly inactiveFields: ReadonlySignal<InactiveFields>;
  /**
   * Drawings of `p` (the canvas draws the project with the gesture preview). The project in view
   * returns `componentScenes`; another project uses the same cache, and only the marking that changed
   * is re-instantiated. It reads the same signals: it can be called inside a `computed`.
   */
  drawingsOf(p: Project | null): ComponentDrawings;
  /** Drawings of the alone project (`stockProject`, the instances a design finding names, drawn alone): its own cache, so the audit never evicts the canvas's. */
  stockDrawingsOf(p: Project | null): ComponentDrawings;
  /**
   * Drawings of `p` as the person sees them (stage #4347, decisions 15 and 17): `p` with the person's
   * drawing mode (`ui.viewDrawingMode`) over the project's. With no choice of their own it is
   * `drawingsOf(p)` itself (the same `Map`, zero extra work); with one it uses a second cache, so the
   * project-mode drawings that the audit and the pending items read do not thrash. Only the canvas, the
   * previews and the image export call it; reads the same signals.
   */
  viewDrawingsOf(p: Project | null): ComponentDrawings;
  /**
   * What the canvas paints: `viewDrawingsOf(p)` with each field's `placeholder` drawn for `$placeholder` (decision 7 of
   * #5100). Nothing else reads it: exports, audits, pending items and placement use `drawingsOf`/`viewDrawingsOf`, which
   * carry no placeholder, so no size or finding depends on one.
   */
  paintDrawingsOf(p: Project | null): ComponentDrawings;
  /**
   * Markings whose drawing is visible: they have a drawing, the image is a container without a file
   * or the person
   * turned on "draw over photos", and their visibility is not `hidden`.
   */
  readonly drawnMarkings: ReadonlySignal<ReadonlySet<string>>;
  /**
   * Layers of the project that draw: those with some type with a component (`componentTypes`),
   * in project order. Free and data-only ones do not enter. List of the view mode panel.
   */
  readonly drawingLayers: ReadonlySignal<readonly Layer[]>;
  /**
   * The specializations that have a layer in `drawingLayers`, one entry each, in the order of their first
   * drawing layer; `color` is that layer's color. The eye panel's list. The same array while they do not change.
   */
  readonly drawingSpecs: ReadonlySignal<readonly DrawingSpec[]>;
  /**
   * The layers with a resolved icon (`layerIconRef`), in the project's layer order: the "Layer markers" group of the
   * "Show on canvas" panel (stage #5127, decision 26). The same array while they do not change.
   */
  readonly markerLayers: ReadonlySignal<readonly Layer[]>;
  /**
   * The layer markers to draw (stage #5127, LM5, decision 30): by marking id, the layers with an icon that have items
   * on it, without the layers unchecked in "Layer markers" (`hiddenMarkers`) and without the markings that are not
   * shown (visibility). Pan and zoom never recompute it.
   */
  readonly layerMarkers: ReadonlySignal<LayerMarkerMap>;
  /**
   * The axes of each marking that draws a component that are resized by a number field (stage #3136, decision 19):
   * only those have handles, and dragging one writes the field. A marking with no field axis has an entry with both
   * `false` (no handles); an observation marking has no entry (four corners). The same map while no axis changes.
   */
  readonly resizableAxes: ReadonlySignal<ReadonlyMap<string, ResizeAxes>>;
  /**
   * Floating markings of the project in view (v13): drawn above everything. The same set
   * while none changes, so the canvas does not rebuild the components layer needlessly.
   */
  readonly floatingMarkings: ReadonlySignal<ReadonlySet<string>>;
  /**
   * Origins of the remote images used by the components of the project in view (the URL policy
   * with the current switches already applied). It follows the review's Proposed view.
   */
  readonly remoteImageOrigins: ReadonlySignal<readonly RemoteImageOrigin[]>;
  /** The origins of `remoteImageOrigins` that still ask for consent and were not dismissed. */
  readonly pendingImageOrigins: ReadonlySignal<readonly RemoteImageOrigin[]>;
  /** Types with a component from the applied specializations, for the palette. */
  readonly componentTypes: ReadonlySignal<readonly ComponentType[]>;
  /** Drawing notices of each marking that has any (Diagnostics). */
  readonly componentWarnings: ReadonlySignal<
    readonly {
      readonly markingId: string;
      readonly warnings: readonly ModelMessage[];
    }[]
  >;
}

/** A remote image origin used by the project. */
export interface RemoteImageOrigin {
  readonly origin: string;
  /** Local network: always asks for its own consent. */
  readonly local: boolean;
  /** `http:` (unencrypted). */
  readonly insecure: boolean;
}

const NO_IMAGE_ORIGINS: readonly RemoteImageOrigin[] = [];

/** Remote URLs per drawing (the scene is immutable): avoids sweeping the project on every edit. */
const sceneUrls = new WeakMap<object, readonly string[]>();
function urlsOfScene(root: SceneNode): readonly string[] {
  let urls = sceneUrls.get(root);
  if (urls === undefined) {
    urls = sceneRemoteImageUrls(root);
    sceneUrls.set(root, urls);
  }
  return urls;
}

/** What the session hands to the derived state about the components (`session.components`). */
export interface ComponentSources {
  readonly catalog: ReadonlySignal<ComponentCatalog>;
  /**
   * The catalog the proposal preview is laid out with when it differs from `catalog` (the Proposed view's, in
   * either view): absent = `catalog`.
   */
  readonly layoutCatalog?: ReadonlySignal<ComponentCatalog>;
  /** Rises on every font registration: the drawings are remeasured. */
  readonly fontsEpoch: ReadonlySignal<number>;
  /** The package images of the applied libraries (absent = every package image is the placeholder). */
  readonly images?: PackageImages;
  /**
   * The people's names the drawings and the layout use (`session.peopleLookup`, stage #4149): a mention draws `@Name`
   * and a `person` field its names. Absent = nobody is known, so the emails show.
   */
  readonly people?: ReadonlySignal<PeopleLookup>;
}

const NO_SIZE_DIFFERS: ReadonlyMap<string, string> = new Map();
const NO_ISSUES: ReadonlyMap<string, readonly AnnotationIssue[]> = new Map();

/** The inactive default-content fields of each annotation that draws a component: field → slot name. */
export type InactiveFields = ReadonlyMap<string, ReadonlyMap<string, string>>;
const NO_INACTIVE: InactiveFields = new Map();

function sameInactiveFields(a: InactiveFields, b: InactiveFields): boolean {
  if (a.size !== b.size) return false;
  for (const [id, fields] of a) {
    const other = b.get(id);
    if (other === undefined || fields.size !== other.size) return false;
    for (const [field, slot] of fields) if (other.get(field) !== slot) return false;
  }
  return true;
}
const NO_ANNOTATIONS: ReadonlyMap<string, readonly Annotation[]> = new Map();
const NO_DOTS: ReadonlyMap<string, readonly LayerDot[]> = new Map();
const NO_VISIBILITY: ReadonlyMap<string, MarkingVisibility> = new Map();

/** All the whole markings, once per project version (view mode). */
export const fullVisibility = memoByProject(
  (p: Project): ReadonlyMap<string, MarkingVisibility> =>
    new Map(p.markings.map((m) => [m.id, 'full' as const])),
);
const NO_LAYER_IDS: ReadonlySet<string> = new Set();
const NO_REMOVED_KEYS: ReadonlySet<string> = new Set();
const NO_REPLACEMENTS: ReplacementPairs = { pairs: [], of: new Map() };
const NO_REPLACEMENT_WARNINGS: readonly ReplacementWarning[] = [];

/** A specialization with drawings, for the canvas filter's list. */
export interface DrawingSpec {
  readonly specId: string;
  readonly name: string;
  readonly color: string;
}

function sameSpecs(a: readonly DrawingSpec[], b: readonly DrawingSpec[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return (
        y !== undefined &&
        x.specId === y.specId &&
        x.name === y.name &&
        x.color === y.color
      );
    })
  );
}

/** One entry per specialization of the layers, in the order of its first layer. */
function specsOfLayers(
  layers: readonly Layer[],
  specializations: ReadonlyMap<string, ProjectSpecialization>,
): readonly DrawingSpec[] {
  const result = new Map<string, DrawingSpec>();
  for (const l of layers) {
    if (l.spec === null || result.has(l.spec.specId)) continue;
    const specId = l.spec.specId;
    const name = specializations.get(specId)?.spec?.name ?? specId;
    result.set(specId, { specId, name, color: l.color });
  }
  return [...result.values()];
}

/** The project's layers from which any of the component types came (in project order). */
function layersWithDrawing(
  layers: readonly Layer[],
  types: readonly ComponentType[],
): readonly Layer[] {
  const keys = new Set(types.map((t) => `${t.specId}\u0000${t.layerId}`));
  return layers.filter(
    (l) => l.spec !== null && keys.has(`${l.spec.specId}\u0000${l.spec.layerId}`),
  );
}

/**
 * Markings whose drawing may appear: the canvas's (no photo underneath) always; that of a container
 * without a file always; that of a photo only with the option on. `hiddenDrawingLayers`: layers whose
 * specialization has its drawings unchecked in the canvas filter.
 */
export function drawnIds(
  all: ComponentDrawings,
  containers: ReadonlyMap<string, ProjectContainer>,
  onPhotos: boolean,
  hiddenDrawingLayers: ReadonlySet<string>,
): ReadonlySet<string> {
  const result = new Set<string>();
  for (const [id, drawing] of all) {
    if (hiddenDrawingLayers.has(drawing.layerId)) continue;
    // Canvas marking (v13): no photo under its space, the drawing always appears
    // (the floating one, in particular, "over everything, including over photos").
    if (drawing.containerId === null) {
      result.add(id);
      continue;
    }
    const image = containers.get(drawing.containerId);
    if (image && (image.file === null || onPhotos)) result.add(id);
  }
  return result;
}
const NO_LAYERS: readonly Layer[] = [];
const NO_SPECS: readonly DrawingSpec[] = [];
const NO_MARKINGS: ReadonlySet<string> = new Set();
const NO_LOCKS: ReadonlyMap<string, MarkingLockState> = new Map();
const NO_DRAWN: ReadonlySet<string> = new Set();
const NO_RESIZE_AXES: ReadonlyMap<string, ResizeAxes> = new Map();
const NO_COMPONENT_TYPES: readonly ComponentType[] = [];
const NO_DENSITY_SUGGESTIONS: ReadonlyMap<string, DensitySuggestion> = new Map();

function sameDensitySuggestions(
  a: ReadonlyMap<string, DensitySuggestion>,
  b: ReadonlyMap<string, DensitySuggestion>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [id, suggestion] of a) {
    const other = b.get(id);
    if (
      other === undefined ||
      other.density !== suggestion.density ||
      other.specId !== suggestion.specId ||
      other.preset !== suggestion.preset
    ) {
      return false;
    }
  }
  return true;
}

const NO_COMPONENT_WARNINGS: readonly {
  readonly markingId: string;
  readonly warnings: readonly ModelMessage[];
}[] = [];
const NO_COMPONENTS: ComponentSources = {
  catalog: signal<ComponentCatalog>(EMPTY_CATALOG),
  fontsEpoch: signal(0),
};

function sameIssue(x: AnnotationIssue, y: AnnotationIssue): boolean {
  return (
    x.code === y.code &&
    x.key === y.key &&
    x.rowId === y.rowId &&
    x.column === y.column &&
    samePart(x, y) &&
    sameSlotIssue(x, y) &&
    sameContainerClassIssue(x, y)
  );
}

/** The set, the class and the allowed classes of `outside-container-class`, as one comparable text. */
const containerClassKey = (i: AnnotationIssue): string =>
  [i.set?.id, i.class?.id, ...(i.allowed ?? []).map((c) => c.id)].join('/');

const sameContainerClassIssue = (x: AnnotationIssue, y: AnnotationIssue): boolean =>
  containerClassKey(x) === containerClassKey(y);

/** The part of `accessible-label-missing` (its id and name). */
function samePart(x: AnnotationIssue, y: AnnotationIssue): boolean {
  return x.part?.id === y.part?.id && x.part?.name === y.part?.name;
}

/** The row is the same one (same objects, and a finding that says the same). */
function sameAuditRow(a: AuditRow, b: AuditRow | undefined): boolean {
  return (
    b !== undefined &&
    a.annotation === b.annotation &&
    a.marking === b.marking &&
    a.layer === b.layer &&
    a.arrow === b.arrow &&
    sameItems(a.path, b.path) &&
    sameFinding(a.finding, b.finding)
  );
}

/** The slot, owner and max of `slot-not-accepted`, `slot-full`, `slot-hidden` and `slot-missing`. */
function sameSlotIssue(x: AnnotationIssue, y: AnnotationIssue): boolean {
  return (
    x.slot?.id === y.slot?.id &&
    x.slot?.name === y.slot?.name &&
    x.owner === y.owner &&
    x.max === y.max
  );
}

function sameIssueList(
  a: readonly AnnotationIssue[],
  b: readonly AnnotationIssue[],
): boolean {
  return (
    a.length === b.length && a.every((x, i) => sameIssue(x, b[i] as AnnotationIssue))
  );
}

function sameIssues(
  a: ReadonlyMap<string, readonly AnnotationIssue[]>,
  b: ReadonlyMap<string, readonly AnnotationIssue[]>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [id, list] of a) {
    const other = b.get(id);
    if (other === undefined || !sameIssueList(list, other)) return false;
  }
  return true;
}

const NO_AUDIT: AccessibilityAudit = new Map();
const NO_FINDINGS: ReadonlyMap<string, readonly AuditFinding[]> = new Map();
const NO_AUDIT_ROWS: readonly AuditRow[] = [];

function sameSize(
  a: { readonly width: number; readonly height: number },
  b: { readonly width: number; readonly height: number },
): boolean {
  return a.width === b.width && a.height === b.height;
}

function sameSmall(a: TouchTargetSmallFinding, b: TouchTargetSmallFinding): boolean {
  const x = a.spacing?.other;
  const y = b.spacing?.other;
  const sameSpacing =
    x === undefined || y === undefined
      ? x === y
      : x.annotationId === y.annotationId && x.markingId === y.markingId;
  return (
    sameSize(a.actual, b.actual) &&
    sameSize(a.min, b.min) &&
    sameSize(a.minPx, b.minPx) &&
    sameSpacing
  );
}

function sameOverlap(
  a: TouchTargetOverlapFinding,
  b: TouchTargetOverlapFinding,
): boolean {
  return (
    a.other.annotationId === b.other.annotationId &&
    a.other.markingId === b.other.markingId &&
    sameSize(a.overlap, b.overlap) &&
    sameSize(a.overlapPx, b.overlapPx)
  );
}

/** The two findings say the same thing: the same code, annotation, marking, numbers and (an overlap) neighbor. */
export function sameFinding(a: AuditFinding, b: AuditFinding): boolean {
  const same =
    a.annotationId === b.annotationId &&
    a.markingId === b.markingId &&
    a.density === b.density;
  if (!same) return false;
  if (a.code === 'touch-target-overlap') {
    return b.code === 'touch-target-overlap' && sameOverlap(a, b);
  }
  return b.code === 'touch-target-small' && sameSmall(a, b);
}

function sameFindings(
  a: ReadonlyMap<string, readonly AuditFinding[]>,
  b: ReadonlyMap<string, readonly AuditFinding[]>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [id, list] of a) {
    const other = b.get(id);
    if (
      other === undefined ||
      list.length !== other.length ||
      !list.every((f, i) => sameFinding(f, other[i] as AuditFinding))
    ) {
      return false;
    }
  }
  return true;
}

function sameComponentTypes(
  a: readonly ComponentType[],
  b: readonly ComponentType[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.specId === b[i]?.specId &&
        x.typeId === b[i]?.typeId &&
        x.name === b[i]?.name &&
        x.layerId === b[i]?.layerId &&
        x.container === b[i]?.container &&
        x.component === b[i]?.component,
    )
  );
}

/** Same items in the same order. */
function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

/**
 * The model's pending items of the project in view. They resolve against the project with every
 * page (`across`), so a `ref` to an annotation on another page is not broken (stage #883, CL1),
 * and only those of annotations of the page in view count.
 */
function pageIssues(
  shown: Project | null,
  across: Project | null | undefined,
): ReadonlyMap<string, readonly AnnotationIssue[]> {
  if (!shown) return NO_ISSUES;
  if (!across || across === shown) return projectIssues(shown);
  const { annotations } = projectIndex(shown);
  const all = projectIssues(across);
  if (all.size === 0) return all;
  const kept = new Map<string, readonly AnnotationIssue[]>();
  for (const [id, list] of all) if (annotations.has(id)) kept.set(id, list);
  return kept.size === all.size ? all : kept;
}

/**
 * `shown`: the project in view (`review.derived.shownProject`): in the review's Proposed view,
 * the "as it would be"; otherwise, the confirmed one. Without it (editor tests without a review), the
 * confirmed one. Never the project with the gesture preview: nothing here depends on geometry,
 * so dragging/resizing recomputes nothing (`drawingsOf` is the exception: the canvas asks for the
 * drawings of the project with the gesture preview). `components`: catalog and fonts epoch of the
 * session; without it, the catalog is empty and no marking has a drawing. `perspective`: the open
 * perspective (`null` = the Main one); without it, the Main one. The project in view (`shown`)
 * already comes clipped
 * by it (`review.derived.shownProject`); here it decides the hidden layers.
 */
/**
 * What the List's "Mentions me" and "I'm responsible" filters read of the mention inbox (stage #4149, MN7, decision
 * 23): the annotations with a `text` or an `assigned` item of the current person.
 */
export interface MentionFilters {
  readonly textAnnotations: ReadonlySignal<ReadonlySet<string>>;
  readonly assignedAnnotations: ReadonlySignal<ReadonlySet<string>>;
}

const NO_ANNOTATION_IDS: ReadonlySet<string> = new Set();
const NO_MENTION_FILTERS: MentionFilters = {
  textAnnotations: signal(NO_ANNOTATION_IDS),
  assignedAnnotations: signal(NO_ANNOTATION_IDS),
};

/** The ids every given set holds; `null` filters (off) do not count, and with none the result is `undefined` (no filter). */
function intersectOnly(
  sets: readonly (ReadonlySet<string> | null)[],
): ReadonlySet<string> | undefined {
  const on = sets.filter((set): set is ReadonlySet<string> => set !== null);
  const [first, ...rest] = on;
  if (first === undefined) return undefined;
  return new Set([...first].filter((id) => rest.every((set) => set.has(id))));
}

const placeholderDeclared = new WeakMap<Project, boolean>();

/** Does any specialization of the project declare a `placeholder` on a field? (Memoized per project object.) */
function declaresPlaceholder(p: Project | null): boolean {
  if (p === null) return false;
  let found = placeholderDeclared.get(p);
  if (found === undefined) {
    found = p.specializations.some((s) =>
      s.spec?.layers.some((layer) =>
        layer.annotationTypes.some((type) =>
          type.fields.some((f) => f.type === 'string' && f.placeholder !== undefined),
        ),
      ),
    );
    placeholderDeclared.set(p, found);
  }
  return found;
}

export function createEditorDerived(
  store: ProjectStore,
  ui: EditorUi,
  shown: ReadonlySignal<Project | null> = store.committed,
  components: ComponentSources = NO_COMPONENTS,
  threadSources: ThreadSources = NO_THREAD_SOURCES,
  perspective: ReadonlySignal<Perspective | null> = NO_PERSPECTIVE,
  mentions: MentionFilters = NO_MENTION_FILTERS,
): EditorDerived {
  const project = shown;

  // A single cache for the drawings of the project in view and those of the project with the
  // gesture preview:
  // the dragged marking is the only one re-instantiated, and the others keep the same object.
  const drawingCache = createDrawingCache();
  const drawingsWith =
    (cache: ReturnType<typeof createDrawingCache>, placeholders = false) =>
    (p: Project | null): ComponentDrawings => {
      const catalog = components.catalog.value;
      // Without components (most projects) there is nothing to traverse on every edit.
      if (catalog.size === 0) return NO_DRAWINGS;
      return cache(
        p,
        catalog,
        memoizedTextMeasurer(textMeasurer.value, components.fontsEpoch.value),
        components.fontsEpoch.value,
        t('annotation.untitled'),
        undefined,
        components.people?.value,
        placeholders,
      );
    };
  const drawings = drawingsWith(drawingCache);
  const scenes = computed((): ComponentDrawings => drawings(project.value));
  const drawingsOf = (p: Project | null): ComponentDrawings =>
    p === project.value ? scenes.value : drawings(p);
  // The person's view of the drawing mode (decisions 15 and 17): its own cache, so switching the view
  // never re-instantiates what the project-mode cache holds. No choice of their own is the identity.
  const viewDrawings = drawingsWith(createDrawingCache());
  const stockDrawingsOf = drawingsWith(createDrawingCache());
  const viewDrawingsOf = (p: Project | null): ComponentDrawings => {
    const seen = withViewDrawingMode(p, ui.viewDrawingMode.value);
    return seen === p ? drawingsOf(p) : viewDrawings(seen);
  };
  // What the canvas paints (decision 7 of #5100): the person's view with each field's `placeholder` drawn for
  // `$placeholder`. Its own cache, so the exports, the audit, the pending items and the placement read drawings
  // without it (no size, finding or output depends on a placeholder). A project that declares none shares the view's.
  const paintDrawings = drawingsWith(createDrawingCache(), true);
  const paintDrawingsOf = (p: Project | null): ComponentDrawings =>
    declaresPlaceholder(p)
      ? paintDrawings(withViewDrawingMode(p, ui.viewDrawingMode.value))
      : viewDrawingsOf(p);

  // Model pending items plus what only the drawing knows: "the component does not fit" and the
  // children a slot does not accept or that go past its `max` (decisions 7 and 10 of #1080). Without a
  // drawing that has any of them, it is the model's map; with one, the previous map if nothing changed.
  // The accessibility audit (stage #1127, decision 13 of #1081): one memoized computed from the project,
  // the specializations (inside the project) and the drawings (the parts a slot's child replaces are
  // skipped). Pan and zoom never reach it, and an edit audits the project once, whoever reads it.
  const audit = computed((): AccessibilityAudit => {
    const p = project.value;
    return p ? accessibilityAudit(p, { drawings: scenes.value }) : NO_AUDIT;
  });

  // The audit's pending items (`accessible-label-missing`), the same map while they do not change.
  let lastAuditIssues: ReadonlyMap<string, readonly AnnotationIssue[]> = NO_ISSUES;
  const auditIssues = computed(() => {
    const next = new Map<string, readonly AnnotationIssue[]>();
    for (const [id, entry] of audit.value) {
      if (entry.issues.length > 0) next.set(id, entry.issues);
    }
    if (sameIssues(next, lastAuditIssues)) return lastAuditIssues;
    lastAuditIssues = next.size === 0 ? NO_ISSUES : next;
    return lastAuditIssues;
  });

  let lastFindings: ReadonlyMap<string, readonly AuditFinding[]> = NO_FINDINGS;
  const auditFindings = computed(() => {
    const next = new Map<string, AuditFinding[]>();
    for (const entry of audit.value.values()) {
      for (const finding of entry.findings) {
        const list = next.get(finding.markingId);
        if (list) list.push(finding);
        else next.set(finding.markingId, [finding]);
      }
    }
    if (sameFindings(next, lastFindings)) return lastFindings;
    lastFindings = next.size === 0 ? NO_FINDINGS : next;
    return lastFindings;
  });

  // "Size differs from its materialization" (decision 20 of #3136): the stored rectangles against the layout of each
  // tree, memoized per tree by its inputs (the cache), and the same map while the answer does not change.
  const layoutCache = createLayoutCache();
  let lastDiffers: ReadonlyMap<string, string> = NO_SIZE_DIFFERS;
  const sizeDiffers = computed((): ReadonlyMap<string, string> => {
    const p = project.value;
    const catalog = components.catalog.value;
    if (p === null || catalog.size === 0) return NO_SIZE_DIFFERS;
    const next = sizeDifferences(
      p,
      catalog,
      memoizedTextMeasurer(textMeasurer.value, components.fontsEpoch.value),
      layoutCache,
      components.people?.value,
    );
    const same =
      next.size === lastDiffers.size &&
      [...next].every(([id, annotation]) => lastDiffers.get(id) === annotation);
    if (same) return lastDiffers;
    lastDiffers = next.size === 0 ? NO_SIZE_DIFFERS : next;
    return lastDiffers;
  });

  let lastIssues: ReadonlyMap<string, readonly AnnotationIssue[]> = NO_ISSUES;
  const issues = computed(() => {
    const base = pageIssues(project.value, threadSources.project?.value);
    const drawn = [...scenes.value.values()].filter(
      (d) => d.overflow || d.slotIssues.length > 0,
    );
    const accessibility = auditIssues.value;
    const differing = sizeDiffers.value;
    if ([drawn.length, accessibility.size, differing.size].every((n) => n === 0))
      return base;
    const merged = new Map(base);
    const add = (annotationId: string, ...more: AnnotationIssue[]) =>
      merged.set(annotationId, [...(merged.get(annotationId) ?? []), ...more]);
    for (const d of drawn) {
      if (d.overflow) add(d.annotationId, { code: 'component-overflow' });
      for (const { annotationId, ...issue } of d.slotIssues) add(annotationId, issue);
    }
    for (const annotationId of differing.values())
      add(annotationId, { code: 'size-differs' });
    for (const [annotationId, list] of accessibility) add(annotationId, ...list);
    if (sameIssues(merged, lastIssues)) return lastIssues;
    lastIssues = merged;
    return merged;
  });

  let lastInactive: InactiveFields = NO_INACTIVE;
  const inactiveFields = computed((): InactiveFields => {
    const next = new Map<string, ReadonlyMap<string, string>>();
    const p = project.value;
    for (const drawing of scenes.value.values()) {
      if (p === null || drawing.inactiveFields.size === 0) continue;
      // The slot's name as the type calls it (the one `slot-full` and `slot-not-accepted` show), else the scene's label.
      const mc = markingComponent(p, components.catalog.value, drawing.markingId);
      const names = new Map([
        ...drawing.slots.map((slot) => [slot.id, slot.name] as const),
        ...(mc ? typeSlots(p, mc.specId, mc.typeId, mc.component) : []).map(
          (slot) => [slot.id, slot.name] as const,
        ),
      ]);
      next.set(
        drawing.annotationId,
        new Map(
          [...drawing.inactiveFields].map(([field, slotId]) => [
            field,
            names.get(slotId) ?? slotId,
          ]),
        ),
      );
    }
    if (sameInactiveFields(next, lastInactive)) return lastInactive;
    lastInactive = next.size === 0 ? NO_INACTIVE : next;
    return lastInactive;
  });

  const annotationsByMarking = computed(() => {
    const p = project.value;
    return p ? projectIndex(p).annotationsByMarking : NO_ANNOTATIONS;
  });

  const markingsBySpace = computed((): ReadonlyMap<string | null, readonly Marking[]> => {
    const spaces = new Map<string | null, Marking[]>();
    for (const marking of project.value?.markings ?? []) {
      const list = spaces.get(marking.containerId);
      if (list) list.push(marking);
      else spaces.set(marking.containerId, [marking]);
    }
    return spaces;
  });

  const layerDots = computed(() => {
    const p = project.value;
    return p ? layerDotsByMarking(p, p.layers) : NO_DOTS;
  });

  // Layers of the specializations whose drawings are unchecked in the canvas filter (View and Edit).
  // The same set object while neither the unchecked specializations nor the layers change:
  // changing outline, name or arrows does not recompute `drawn`.
  const hiddenSpecs = computed(() => ui.canvasFilter.value.hiddenDrawings);
  const layersOnly = computed(() => project.value?.layers);
  let lastHiddenLayers: ReadonlySet<string> = NO_LAYER_IDS;
  const hiddenDrawingLayers = computed((): ReadonlySet<string> => {
    const specs = hiddenSpecs.value;
    const layers = layersOnly.value;
    const next = new Set<string>();
    if (specs.size > 0 && layers) {
      for (const l of layers)
        if (l.spec !== null && specs.has(l.spec.specId)) next.add(l.id);
    }
    if (
      next.size === lastHiddenLayers.size &&
      [...next].every((id) => lastHiddenLayers.has(id))
    ) {
      return lastHiddenLayers;
    }
    lastHiddenLayers = next.size === 0 ? NO_LAYER_IDS : next;
    return lastHiddenLayers;
  });

  // Markings whose drawing may appear: container without a file, or a photo with the option on. It
  // does not depend
  // on visibility: on the contrary, the "no annotation" filter does not hide what draws. The specializations
  // unchecked in the canvas filter remove their drawings (the cache does not change).
  const drawn = computed((): ReadonlySet<string> => {
    const all = scenes.value;
    const p = project.value;
    const hiddenDrawingIds = hiddenDrawingLayers.value;
    if (!p) return NO_DRAWN;
    // Structural-type marking (v15): it does not draw, but counts as drawn for the outline
    // (only with mouse or selection) and for the name (without a header); the rest of the canvas
    // does not change.
    const structural = structuralMarkingIds(p);
    if (all.size === 0 && structural.size === 0) return NO_DRAWN;
    const ids = drawnIds(
      all,
      projectIndex(p).containers,
      showComponentsOnPhotos.value,
      hiddenDrawingIds,
    );
    if (structural.size === 0) return ids;
    const withStructural = new Set(ids);
    for (const id of structural) withStructural.add(id);
    return withStructural;
  });

  let lastFloating: ReadonlySet<string> = NO_DRAWN;
  const floatingMarkings = computed((): ReadonlySet<string> => {
    const next = new Set<string>();
    for (const m of project.value?.markings ?? []) if (m.floating) next.add(m.id);
    if (
      next.size === lastFloating.size &&
      [...next].every((id) => lastFloating.has(id))
    ) {
      return lastFloating;
    }
    lastFloating = next.size === 0 ? NO_DRAWN : next;
    return lastFloating;
  });

  let lastDrawn: ReadonlySet<string> = NO_DRAWN;
  const drawnMarkings = computed(() => {
    const next = drawn.value;
    if (next.size === lastDrawn.size && [...next].every((id) => lastDrawn.has(id))) {
      return lastDrawn;
    }
    lastDrawn = next;
    return next;
  });

  const visibility = computed(() => {
    const p = project.value;
    if (!p) return NO_VISIBILITY;
    return markingVisibility(p);
  });

  const incompleteMarkings = computed(() => {
    const p = project.value;
    if (!p) return NO_MARKINGS;
    const { annotations } = projectIndex(p);
    const result = new Set<string>();
    for (const id of issues.value.keys()) {
      const a = annotations.get(id);
      if (a) result.add(a.markingId);
    }
    return result;
  });

  const markingLocks = computed(() => {
    const p = project.value;
    return p ? markingLockStates(p) : NO_LOCKS;
  });

  const hasLocks = computed(() => {
    const p = project.value;
    return markingLocks.value.size > 0 || (p?.containers.some((i) => i.locked) ?? false);
  });

  const listing = computed((): readonly ListedImage[] => {
    const p = project.value;
    if (!p) return [];
    return buildListing(p, p.layers, {
      showEmpty: ui.listShowEmpty.value,
      onlyAnnotations: intersectOnly([
        ui.listIncompleteOnly.value ? new Set(issues.value.keys()) : null,
        ui.listMentionsMe.value ? mentions.textAnnotations.value : null,
        ui.listResponsible.value ? mentions.assignedAnnotations.value : null,
        ui.listTags.value.size > 0 ? annotationsHoldingTags(p, ui.listTags.value) : null,
      ]),
    });
  });

  const incompleteList = computed((): readonly IncompleteImage[] => {
    const p = project.value;
    if (!p) return [];
    return buildIncompleteList(p, issues.value);
  });

  const incompleteCount = computed(() => issues.value.size);

  // The Notices window's count (stage #2085): the annotations with an accessibility warning.
  const auditedCountSignal = computed(() => auditedCount(audit.value));
  let lastAuditRows = NO_AUDIT_ROWS;
  const auditList = computed((): readonly AuditRow[] => {
    const p = project.value;
    if (!p || audit.value.size === 0) return NO_AUDIT_ROWS;
    const next = buildAuditRows(p, audit.value);
    if (next.length === 0) return NO_AUDIT_ROWS;
    const same =
      next.length === lastAuditRows.length &&
      next.every((row, i) => sameAuditRow(row, lastAuditRows[i]));
    if (same) return lastAuditRows;
    lastAuditRows = next;
    return next;
  });

  let lastOrigins = NO_IMAGE_ORIGINS;
  const remoteImageOrigins = computed((): readonly RemoteImageOrigin[] => {
    const policy = {
      allowHttp: imagePermissions.allowHttp.value,
      allowLocalNetwork: imagePermissions.allowLocalNetwork.value,
    };
    const found = new Map<string, RemoteImageOrigin>();
    for (const drawing of scenes.value.values()) {
      for (const url of urlsOfScene(drawing.root)) {
        const check = checkRemoteImageUrl(url, policy);
        if (!check.ok || found.has(check.origin)) continue;
        found.set(check.origin, {
          origin: check.origin,
          local: check.local,
          insecure: check.origin.startsWith('http:'),
        });
      }
    }
    const next = [...found.values()];
    const same =
      next.length === lastOrigins.length &&
      next.every(
        (o, i) =>
          o.origin === lastOrigins[i]?.origin &&
          o.local === lastOrigins[i]?.local &&
          o.insecure === lastOrigins[i]?.insecure,
      );
    if (same) return lastOrigins;
    lastOrigins = next.length === 0 ? NO_IMAGE_ORIGINS : next;
    return lastOrigins;
  });

  let lastPending = NO_IMAGE_ORIGINS;
  const pendingImageOrigins = computed((): readonly RemoteImageOrigin[] => {
    const permitted = new Set(imagePermissions.allowedOrigins.value);
    const any = imagePermissions.allowAnyOrigin.value;
    const skipped = imagePermissions.dismissedOrigins.value;
    const next = remoteImageOrigins.value.filter(
      (o) => !permitted.has(o.origin) && !(any && !o.local) && !skipped.has(o.origin),
    );
    const same =
      next.length === lastPending.length && next.every((o, i) => o === lastPending[i]);
    if (same) return lastPending;
    lastPending = next.length === 0 ? NO_IMAGE_ORIGINS : next;
    return lastPending;
  });

  let lastAxes = NO_RESIZE_AXES;
  const resizableAxes = computed(() => {
    const p = project.value;
    const all = scenes.value;
    if (!p || all.size === 0) return NO_RESIZE_AXES;
    const next = new Map<string, ResizeAxes>();
    for (const id of all.keys()) {
      const fields = sizeFieldsOf(
        p,
        components.catalog.value,
        id,
        components.people?.value,
      );
      next.set(id, {
        width: fields.width !== undefined,
        height: fields.height !== undefined,
      });
    }
    const same =
      next.size === lastAxes.size &&
      [...next].every(([id, axes]) => {
        const before = lastAxes.get(id);
        return (
          before !== undefined &&
          before.width === axes.width &&
          before.height === axes.height
        );
      });
    if (same) return lastAxes;
    lastAxes = next.size === 0 ? NO_RESIZE_AXES : next;
    return lastAxes;
  });

  let lastTypes = NO_COMPONENT_TYPES;
  const types = computed(() => {
    const p = project.value;
    const next = p ? componentTypes(p, components.catalog.value) : NO_COMPONENT_TYPES;
    if (sameComponentTypes(next, lastTypes)) return lastTypes;
    lastTypes = next.length === 0 ? NO_COMPONENT_TYPES : next;
    return lastTypes;
  });

  // Project layers with some type with a component (free and data-only ones are left out). The
  // previous list comes back while they are the same layers: the mode panel does not redraw needlessly.
  let lastDrawingLayers = NO_LAYERS;
  const drawingLayers = computed((): readonly Layer[] => {
    const p = project.value;
    const next =
      p && types.value.length > 0 ? layersWithDrawing(p.layers, types.value) : NO_LAYERS;
    if (sameItems(next, lastDrawingLayers)) return lastDrawingLayers;
    lastDrawingLayers = next.length === 0 ? NO_LAYERS : next;
    return lastDrawingLayers;
  });

  let lastDrawingSpecs = NO_SPECS;
  const drawingSpecs = computed((): readonly DrawingSpec[] => {
    const layers = drawingLayers.value;
    const p = project.value;
    const next =
      layers.length > 0 && p
        ? specsOfLayers(layers, projectIndex(p).specializations)
        : NO_SPECS;
    if (sameSpecs(next, lastDrawingSpecs)) return lastDrawingSpecs;
    lastDrawingSpecs = next.length === 0 ? NO_SPECS : next;
    return lastDrawingSpecs;
  });

  let lastMarkerLayers = NO_LAYERS;
  const markerLayers = computed((): readonly Layer[] => {
    const p = project.value;
    const catalog = components.catalog.value;
    const next = p ? p.layers.filter((l) => layerIconRef(p, catalog, l) !== null) : [];
    if (sameItems(next, lastMarkerLayers)) return lastMarkerLayers;
    lastMarkerLayers = next.length === 0 ? NO_LAYERS : next;
    return lastMarkerLayers;
  });

  const NO_MARKERS: LayerMarkerMap = new Map();
  const layerMarkers = computed((): LayerMarkerMap => {
    const p = project.value;
    if (!p) return NO_MARKERS;
    const all = modelLayerMarkers(p, components.catalog.value);
    if (all.size === 0) return NO_MARKERS;
    const hidden = ui.canvasFilter.value.hiddenMarkers;
    const seen = visibility.value;
    const out = new Map<string, readonly LayerMarkerEntry[]>();
    for (const [id, entries] of all) {
      if (seen.get(id) === 'hidden') continue;
      const kept =
        hidden.size === 0 ? entries : entries.filter((e) => !hidden.has(e.layerId));
      if (kept.length > 0) out.set(id, kept);
    }
    return out.size === 0 ? NO_MARKERS : out;
  });

  // The two lists in their own computeds: an edit that changes neither of them (most) does not
  // recompute anything. The previous table comes back while the suggestions are the same: the
  // Details panel does not redraw on every edit that does not touch the containers.
  const containersOnly = computed(() => project.value?.containers);
  const specializationsOnly = computed(() => project.value?.specializations);
  let lastSuggestions = NO_DENSITY_SUGGESTIONS;
  const densitySuggestions = computed((): ReadonlyMap<string, DensitySuggestion> => {
    const containers = containersOnly.value;
    const specializations = specializationsOnly.value;
    const next =
      containers && specializations
        ? suggestDensities({ containers, specializations })
        : NO_DENSITY_SUGGESTIONS;
    if (sameDensitySuggestions(next, lastSuggestions)) return lastSuggestions;
    lastSuggestions = next.size === 0 ? NO_DENSITY_SUGGESTIONS : next;
    return lastSuggestions;
  });

  let lastComponentWarnings = NO_COMPONENT_WARNINGS;
  const componentWarnings = computed(() => {
    const next: { markingId: string; warnings: readonly ModelMessage[] }[] = [];
    for (const [markingId, drawing] of scenes.value) {
      if (drawing.warnings.length > 0)
        next.push({ markingId, warnings: drawing.warnings });
    }
    const same =
      next.length === lastComponentWarnings.length &&
      next.every(
        (item, i) =>
          item.markingId === lastComponentWarnings[i]?.markingId &&
          item.warnings === lastComponentWarnings[i]?.warnings,
      );
    if (same) return lastComponentWarnings;
    lastComponentWarnings = next.length === 0 ? NO_COMPONENT_WARNINGS : next;
    return lastComponentWarnings;
  });

  return {
    perspective,
    issues,
    sizeDiffers,
    annotationsByMarking,
    markingsBySpace,
    layerDots,
    markingVisibility: visibility,
    incompleteMarkings,
    markingLocks,
    hasLocks,
    listing,
    incompleteList,
    incompleteCount,
    auditedCount: auditedCountSignal,
    auditFindings,
    auditList,
    threads: createThreadDerived(project, ui, threadSources),
    densitySuggestions,
    catalog: components.catalog,
    componentScenes: scenes,
    inactiveFields,
    floatingMarkings,
    drawingsOf,
    stockDrawingsOf,
    viewDrawingsOf,
    paintDrawingsOf,
    drawnMarkings,
    drawingLayers,
    drawingSpecs,
    markerLayers,
    layerMarkers,
    resizableAxes,
    remoteImageOrigins,
    pendingImageOrigins,
    componentTypes: types,
    componentWarnings,
  };
}

// ---------------------------------------------------------------------------
// Proposal review (stage 4)

/**
 * Canvas (and Tree) view in the review (stage #3206): Both (the proposal drawn over what it
 * changes), Before (the project as it is) or After ("as it would be").
 */
export type ReviewView = 'both' | 'before' | 'after';

/**
 * Which project a view shows: Before the committed one (`'current'`), Both and After the one "as it
 * would be" (`'proposed'`). The only test for "which project is shown"; only the canvas marks read the three.
 */
export function reviewSide(view: ReviewView): 'current' | 'proposed' {
  return view === 'before' ? 'current' : 'proposed';
}

/**
 * Where the review's derived state reads from: the session's proposals and what the interface
 * chose (open proposal, view, filters, proposals this device has already opened).
 */
export interface ReviewSources {
  /** What the open merge review brings in with no conflict (`review.incoming`). */
  readonly incoming?: ReadonlySignal<MergeIncoming | null>;
  readonly proposals: ReadonlySignal<readonly Proposal[]>;
  readonly proposalId: ReadonlySignal<string | null>;
  readonly view: ReadonlySignal<ReviewView>;
  readonly filters: ReadonlySignal<ReviewFilters>;
  /** Proposals already opened on this device (ids), for the "New" mark. */
  readonly seen: ReadonlySignal<ReadonlySet<string>>;
  /**
   * Id of the open perspective (`session.perspective.id`; `null` = the Main one). Without it, the
   * Main one. The review opens on the Main one with the switch free (stage #2802).
   */
  readonly perspectiveId?: ReadonlySignal<string | null>;
  /**
   * Id of the open page (`session.page.id`). The project in view is cut by it before the
   * perspective (stage #883, decision 16). Without it (editor tests), the whole project.
   */
  readonly pageId?: ReadonlySignal<string>;
  /**
   * The catalog (that of the Proposed view: the applied libraries plus the packages the proposal creates) and the
   * fonts epoch the previewed project is laid out with (stage #3136, decision 10): the Proposed view shows each
   * materialized tree at its materialization, as the apply will leave it. Without it, the plain preview.
   */
  readonly components?: ComponentSources;
  /**
   * The catalog the settles of the preview and the validation read (stage #2335): the session's, the one Apply
   * uses. It is not `components.catalog`, which is built from the preview itself (reading it there is a cycle).
   */
  readonly settleCatalog?: ReadonlySignal<ComponentCatalog>;
  /** The people's names the settles measure a component with (stage #4752): `session.peopleLookup`, beside `settleCatalog`. */
  readonly settlePeople?: ReadonlySignal<PeopleLookup>;
}

/** Counts of the open proposal (the review strip and the Proposals window). */
export interface ReviewCounts {
  readonly total: number;
  /** Undecided. */
  readonly undecided: number;
  /** Accepted (includes those already applied). */
  readonly accepted: number;
  readonly rejected: number;
  readonly applied: number;
  /** Accepted and awaiting application ("5 accepted awaiting application"). */
  readonly acceptedPending: number;
  readonly conflicts: number;
  /** Conflicts decided as ours (`rejected`) and as theirs (`accepted`): the sides of a merge review. */
  readonly ours: number;
  readonly theirs: number;
  /** Conflicts the person edited (an accepted decision with its own `value`, formatVersion 21): not in `theirs`. */
  readonly edited: number;
  /** Reviewed by the agent and still undecided (the "Reviewed" mark). */
  readonly revised: number;
}

/** What a change is in the current project, without the decision (which changes on every click). */
export type ChangeSituation = Omit<ChangeStatus, 'decision'>;

/** A superseded proposal: who superseded it, what was left behind and how it compares. */
export interface Supersession {
  /** The proposal that supersedes it; `null` if it is no longer in the folder. */
  readonly by: Proposal | null;
  readonly leftBehind: LeftBehind;
  /**
   * Each change of the old one relative to the new one (equal, different or absent); `null` without
   * the new one.
   */
  readonly comparison: ReadonlyMap<string, ChangeComparison> | null;
}

/** A row of the Proposals window. */
export interface ProposalRow {
  readonly proposal: Proposal;
  readonly progress: ReviewProgress;
  readonly conflicts: number;
  /** Open and still without decisions, notes or opening on this device: the one that just arrived. */
  readonly fresh: boolean;
  /** Changes with the "Reviewed" mark and without a decision in an open proposal (stage #644). */
  readonly revised: number;
  /** Superseded: what was left behind (`null` for the others). */
  readonly leftBehind: LeftBehind | null;
  /**
   * The proposal that `supersedes` points to this one, if it is in the folder: derived from the new one,
   * whatever this one's status is (an applied one is history and does not change status).
   */
  readonly supersededBy: Proposal | null;
  /** The people who decided (`decidersOf`: the decisions' `by`, formatVersion 19), most decisions first; empty without any. */
  readonly deciders: readonly ProposalDecider[];
}

/**
 * Changes of an entity (marking, image, annotation or layer), for the markers of the
 * Details in the review: the creation or removal of the whole entity and the per-field changes.
 */
export interface EntityChanges {
  readonly entity: ChangeEntity;
  /** Creation or removal of the whole entity; `null` if there are only field changes. */
  readonly whole: Change | null;
  /**
   * Per-field changes, as in `Change.field`: `name`, `rect`, `parentId`, `file`,
   * `markingColor`, `parentAnnotationId`, `markingId`, `layerId`, `type`,
   * `values.<key>` (typed annotation field) and `entries.<id>` (free annotation pair).
   */
  readonly fields: ReadonlyMap<string, Change>;
}

/**
 * "Changes by entity and field" index of the open proposal (phase 9.5): it only depends on the
 * changes, so deciding does not recompute it. Specialization and repository (no panel in the
 * Details) are left out.
 */
export interface FieldChangeIndex {
  /** By entity id. */
  readonly entities: ReadonlyMap<string, EntityChanges>;
  /** Annotation changes of each marking they appear in (`Change.markingId`), in proposal order. */
  readonly annotationsOf: ReadonlyMap<string, readonly Change[]>;
  /**
   * Annotations leaving each marking (by the id of the marking before): the removal and the swap
   * of marking (`markingId`). They are the "ghosts" of the Proposed view.
   */
  readonly leaving: ReadonlyMap<string, readonly Change[]>;
}

const PANEL_ENTITIES: ReadonlySet<ChangeEntity> = new Set([
  'marking',
  'arrow',
  'image',
  'annotation',
  'layer',
]);

const NO_FIELD_INDEX: FieldChangeIndex = {
  entities: new Map(),
  annotationsOf: new Map(),
  leaving: new Map(),
};

/** Adds `item` to the `key` list in the map. */
function pushTo<K, V>(map: Map<K, V[]>, key: K, item: V): void {
  const list = map.get(key);
  if (list) list.push(item);
  else map.set(key, [item]);
}

/** Builds the "changes by entity and field" index (a pure function of the changes). */
export function fieldChangeIndex(changes: readonly Change[]): FieldChangeIndex {
  const entities = new Map<
    string,
    { entity: ChangeEntity; whole: Change | null; fields: Map<string, Change> }
  >();
  const annotationsOf = new Map<string, Change[]>();
  const leaving = new Map<string, Change[]>();
  for (const c of changes) {
    if (!PANEL_ENTITIES.has(c.entity)) continue;
    let entry = entities.get(c.entityId);
    if (!entry) {
      entry = { entity: c.entity, whole: null, fields: new Map() };
      entities.set(c.entityId, entry);
    }
    if (c.kind === 'update' && c.field !== null) {
      // One field, one change: the first one counts (a hand-edited proposal may repeat).
      if (!entry.fields.has(c.field)) entry.fields.set(c.field, c);
    } else if (entry.whole === null) {
      entry.whole = c;
    }
    if (c.entity !== 'annotation') continue;
    if (c.markingId !== null) pushTo(annotationsOf, c.markingId, c);
    if (c.kind === 'remove' && c.markingId !== null) pushTo(leaving, c.markingId, c);
    if (c.kind === 'update' && c.field === 'markingId' && typeof c.from === 'string') {
      pushTo(leaving, c.from, c);
    }
  }
  return { entities, annotationsOf, leaving };
}

export interface ReviewDerived {
  /** Proposal open in the review (the session's newest version). */
  readonly proposal: ReadonlySignal<Proposal | null>;
  /** All the proposals with counts, for the Proposals window, newest first. */
  readonly rows: ReadonlySignal<readonly ProposalRow[]>;
  /** New proposals (still without a decision, note or opening): the badge and the notice. */
  readonly freshIds: ReadonlySignal<readonly string[]>;
  /** Levels Project → Image → Item (memoized by the changes and the project, not by the decisions). */
  readonly tree: ReadonlySignal<ReviewTree | null>;
  /** Position of each change in the proposal. */
  readonly order: ReadonlySignal<ReadonlyMap<string, number>>;
  /** Kind of each change. */
  readonly changeTypes: ReadonlySignal<ReadonlyMap<string, ChangeType>>;
  /** Dominant kind of each level (`reviewKey`), for the Tree and list badges. */
  readonly levelTypes: ReadonlySignal<ReadonlyMap<string, ChangeType>>;
  /** Conflict, current value and locked-item warning of each change. */
  readonly situation: ReadonlySignal<ReadonlyMap<string, ChangeSituation>>;
  readonly conflictIds: ReadonlySignal<ReadonlySet<string>>;
  /** Changes with the "Reviewed" mark and without a decision (`visibleRevisedChanges`). */
  readonly revisedIds: ReadonlySignal<ReadonlySet<string>>;
  /** The newest review of the open proposal (for the strip), or `null`. */
  readonly revisionSummary: ReadonlySignal<ReturnType<
    typeof latestRevisionSummary
  > | null>;
  /** Three-state decisions with "partial" and counts, per level (`reviewKey`, includes `proposal:`). */
  readonly levels: ReadonlySignal<ReadonlyMap<string, LevelSummary>>;
  readonly progress: ReadonlySignal<ReviewProgress | null>;
  readonly counts: ReadonlySignal<ReviewCounts>;
  /** Check of the accepted set (what blocks "Apply accepted"); `null` without a proposal. */
  readonly validation: ReadonlySignal<AcceptedValidation | null>;
  /** Accepted changes that cause the problem and the undecided ones that may resolve it. */
  readonly invalid: ReadonlySignal<{
    readonly changeIds: ReadonlySet<string>;
    readonly related: ReadonlySet<string>;
  }>;
  /**
   * Can be applied now: there are pending accepted ones, the set is valid, the project is not
   * read-only and no apply of this proposal is in progress.
   */
  readonly canApply: ReadonlySignal<boolean>;
  /**
   * The review can be concluded (stage #2085): the open proposal has nothing undecided and nothing
   * accepted but unapplied. The button becomes **Conclude review**.
   */
  readonly canConclude: ReadonlySignal<boolean>;
  /** An apply of the open proposal is in progress (`hold`): the review does not reevaluate. */
  readonly applying: ReadonlySignal<boolean>;
  /**
   * Holds the reevaluation of the open proposal while its apply runs: `validation`,
   * `conflictIds` and `situation` (and what derives from them) keep the current value, only
   * while it is the open proposal. Returns the function that releases (calls add up).
   */
  hold(): () => void;
  /**
   * The "as it would be" project (current + changes not rejected and not applied); read only when
   * the interface asks.
   */
  readonly preview: ReadonlySignal<PatchResult | null>;
  /**
   * The project the interface shows: the "as it would be" in the review's Proposed view; the
   * current one (`store.committed`) in the Current view and outside the review. The Tree and the
   * empty state
   * of the canvas read from here (a new import has images only in the preview).
   */
  readonly shownProject: ReadonlySignal<Project | null>;
  /**
   * What the Tree lists (stage #3206, RV4, decision 7): `shownProject` and, in the Both view, the live
   * removed markings and containers read from the committed project, each in its place; `removed` says
   * which rows they are (`marking:<id>`, `image:<id>`). In Before and After, `shownProject` itself.
   */
  readonly shownTree: ReadonlySignal<ProjectWithRemoved | null>;
  /**
   * The committed project (`store.committed`), in every view: what a live removed item is resolved
   * by in the Both view, where the "as it would be" no longer has it (stage #3206, RV4).
   */
  readonly committedProject: ReadonlySignal<Project | null>;
  /**
   * `shownProject` before the page cut (stage #883): the same project in view, with every page. The
   * conversations resolve their anchors against it, so a conversation on another page is not an
   * orphan and going to it can switch the page (`ThreadSources.project`).
   */
  readonly shownAcrossPages: ReadonlySignal<Project | null>;
  /**
   * The "as it would be" while the Proposed view of an open proposal is shown; `null` in the Current
   * view, with no proposal open or with a proposal that does not apply. The page state reads its pages
   * (`PageState.setProposed`), so the review can open a page the proposal creates (stage #2177, PF3).
   */
  readonly proposedProject: ReadonlySignal<Project | null>;
  /**
   * The open proposal's preview before it is laid out, in either view: what the proposal's catalog reads the versions
   * of the specializations from (the layout needs that catalog, so it cannot depend on the layout).
   */
  readonly proposedBase: ReadonlySignal<Project | null>;
  /**
   * The "as it would be" with all the changes not yet applied, ignoring the decisions: what
   * a rejected creation proposed (the Details show it even outside the two views).
   * Memoized by the changes, the applied ones and the project; read only when the interface asks.
   */
  readonly fullPreview: ReadonlySignal<Project | null>;
  /**
   * The open proposal's changes by page (stage #4338, HC1, decision 3): every change, whatever the
   * filters and decisions, memoized by the changes, the committed project and `fullPreview`.
   * Empty outside the review.
   */
  readonly changePages: ReadonlySignal<PageChanges>;
  /** Changes by entity and field (the Details markers); memoized by the changes. */
  readonly fieldIndex: ReadonlySignal<FieldChangeIndex>;
  /**
   * The same index over what a merge brought in with no conflict (stage #5731, decision 89); empty outside a merge
   * review and with no History connected.
   */
  readonly incomingIndex: ReadonlySignal<FieldChangeIndex>;
  /**
   * The replacement pairs of the open proposal (stage #3206, RV7, decision 11): geometry only, computed once
   * per proposal and project version (a decision does not recompute them). Empty with no proposal open.
   */
  readonly replacements: ReadonlySignal<ReplacementPairs>;
  /**
   * The pairs whose creation is accepted and whose removal is rejected, with the new marking ending
   * inside the old one in the project the accepted set gives (decision 13). They never block Apply.
   */
  readonly replacementWarnings: ReadonlySignal<readonly ReplacementWarning[]>;
  /** Changes that pass the filters, in proposal order. */
  readonly visibleIds: ReadonlySignal<readonly string[]>;
  /** Undecided (all, in proposal order). */
  readonly pendingIds: ReadonlySignal<readonly string[]>;
  /** Notes per target (`reviewKey`). */
  readonly notes: ReadonlySignal<ReadonlyMap<string, readonly ProposalNote[]>>;
  /** Whether the open proposal was superseded: what was left behind. */
  readonly supersession: ReadonlySignal<Supersession | null>;
}

const NO_SITUATIONS: ReadonlyMap<string, ChangeSituation> = new Map();

/** The snapshot of a proposal's review while its apply runs (`hold`). */
interface HeldReview {
  readonly count: number;
  readonly situation: ReadonlyMap<string, ChangeSituation>;
  readonly conflictIds: ReadonlySet<string>;
  readonly validation: AcceptedValidation | null;
}
const NO_HOLDS: ReadonlyMap<string, HeldReview> = new Map();
const NO_IDS: readonly string[] = [];
const NO_ID_SET: ReadonlySet<string> = new Set();
const NO_ORDER: ReadonlyMap<string, number> = new Map();
const NO_TYPES: ReadonlyMap<string, ChangeType> = new Map();
const NO_LEVELS: ReadonlyMap<string, LevelSummary> = new Map();
const NO_NOTES: ReadonlyMap<string, readonly ProposalNote[]> = new Map();
const NO_COUNTS: ReviewCounts = {
  total: 0,
  undecided: 0,
  accepted: 0,
  rejected: 0,
  applied: 0,
  acceptedPending: 0,
  conflicts: 0,
  ours: 0,
  theirs: 0,
  edited: 0,
  revised: 0,
};
const NO_INVALID = { changeIds: NO_ID_SET, related: NO_ID_SET };
const NO_DECISIONS: Proposal['decisions'] = {};

/** Conflicts of each proposal by (changes, applied, project): deciding does not recompute them. */
const conflictCache = new WeakMap<
  readonly Change[],
  { project: Project; applied: ProposalApplied; ids: ReadonlySet<string> }
>();

/**
 * Open proposal that nobody decided on, annotated or saw. A merge proposal is never new: it is reached from
 * the merge notice and History, not from the Proposals window (stage #5229, D27); nor is a restore (#5290, D19).
 */
function isFresh(p: Proposal, seen: ReadonlySet<string>): boolean {
  return (
    p.merge === undefined &&
    !p.id.startsWith(RESTORE_PROPOSAL_PREFIX) &&
    p.status === 'open' &&
    Object.keys(p.decisions).length === 0 &&
    p.notes.length === 0 &&
    !seen.has(p.id)
  );
}

function conflictsOf(p: Proposal, project: Project): ReadonlySet<string> {
  const cached = conflictCache.get(p.changes);
  if (cached && cached.project === project && cached.applied === p.applied) {
    return cached.ids;
  }
  const stub: Proposal = { ...p, decisions: NO_DECISIONS };
  const ids = new Set<string>();
  for (const c of p.changes) {
    if (changeStatus(stub, c, project).conflict) ids.add(c.id);
  }
  conflictCache.set(p.changes, { project, applied: p.applied, ids });
  return ids;
}

/** How many conflicts are decided as ours (`rejected`) and as theirs (`accepted`). */
function conflictSides(
  p: Proposal | null,
  conflicts: ReadonlySet<string>,
): { readonly ours: number; readonly theirs: number; readonly edited: number } {
  let ours = 0;
  let theirs = 0;
  let edited = 0;
  for (const id of conflicts) {
    const decision = p?.decisions[id];
    if (decision?.state === 'rejected') ours += 1;
    else if (decision?.state === 'accepted') {
      if (decision.value === undefined) theirs += 1;
      else edited += 1;
    }
  }
  return { ours, theirs, edited };
}

/** The `people` option of the settles (stage #4752): the session's names, or nothing without them. */
function settlePeopleOption(sources: ReviewSources): { people?: PeopleLookup } {
  const people = sources.settlePeople?.value;
  return people === undefined ? {} : { people };
}

/**
 * Derived state of the proposal review: levels, counts, conflicts, "as it would be",
 * accepted awaiting application and superseded proposal. Memoized by the project version
 * (`store.committed`) and the proposal's: what only depends on the changes and the project (levels,
 * conflicts, kinds) is not recomputed on every decision. Nothing here depends on the viewport.
 */
export function createReviewDerived(
  store: ProjectStore,
  sources: ReviewSources,
): ReviewDerived {
  const project = store.committed;

  const proposal = computed(() => {
    const id = sources.proposalId.value;
    return id === null
      ? null
      : (sources.proposals.value.find((p) => p.id === id) ?? null);
  });
  // Derived signals only notify when the value changes: deciding does not swap `changes` or `applied`.
  const changesOf = computed(() => proposal.value?.changes ?? null);
  const appliedOf = computed(() => proposal.value?.applied ?? null);

  const supersededBy = computed(() => {
    const map = new Map<string, Proposal>();
    for (const p of sources.proposals.value) {
      if (p.supersedes !== null && !map.has(p.supersedes)) map.set(p.supersedes, p);
    }
    return map;
  });

  const rows = computed((): readonly ProposalRow[] => {
    const current = project.value;
    const successors = supersededBy.value;
    const seen = sources.seen.value;
    return sources.proposals.value.map((p) => ({
      proposal: p,
      progress: reviewProgress(p),
      conflicts: current ? conflictsOf(p, current).size : 0,
      fresh: isFresh(p, seen),
      revised: p.status === 'open' ? visibleRevisedChanges(p).length : 0,
      leftBehind: p.status === 'superseded' ? leftBehind(p) : null,
      supersededBy: successors.get(p.id) ?? null,
      deciders: decidersOf(p),
    }));
  });

  // Without `rows`: it computes the conflicts of all proposals, and `freshIds` is read
  // (strip, status bar) with the Proposals window closed, on every edit.
  const freshIds = computed(() => {
    const seen = sources.seen.value;
    return sources.proposals.value.filter((p) => isFresh(p, seen)).map((p) => p.id);
  });

  const tree = computed((): ReviewTree | null => {
    const changes = changesOf.value;
    const current = project.value;
    const p = untracked(() => proposal.value);
    return changes && current && p ? reviewTree(p, current) : null;
  });

  const order = computed(() => {
    const changes = changesOf.value;
    return changes ? new Map(changes.map((c, i) => [c.id, i])) : NO_ORDER;
  });

  const changeTypes = computed(() => {
    const changes = changesOf.value;
    return changes ? new Map(changes.map((c) => [c.id, changeType(c)])) : NO_TYPES;
  });

  // Kind of each level (the rule is `levelType`, from the model); memoized by the tree.
  const levelTypes = computed((): ReadonlyMap<string, ChangeType> => {
    const t = tree.value;
    const changes = changesOf.value;
    const result = new Map<string, ChangeType>();
    if (!t || !changes) return result;
    const byId = new Map(changes.map((c) => [c.id, c]));
    for (const [key, node] of t.nodes) {
      const own = t
        .changeIdsOf({ level: node.level, id: node.id })
        .map((id) => byId.get(id))
        .filter((c): c is Change => c !== undefined);
      const type = levelType(node.level, node.id, own);
      if (type !== null) result.set(key, type);
    }
    return result;
  });

  const liveSituation = computed((): ReadonlyMap<string, ChangeSituation> => {
    const changes = changesOf.value;
    void appliedOf.value;
    const current = project.value;
    const p = untracked(() => proposal.value);
    if (!changes || !current || !p) return NO_SITUATIONS;
    const stub: Proposal = { ...p, decisions: NO_DECISIONS };
    const result = new Map<string, ChangeSituation>();
    for (const c of changes) {
      const {
        applied,
        conflict,
        current: value,
        locked,
      } = changeStatus(stub, c, current);
      result.set(c.id, { applied, conflict, current: value, locked });
    }
    return result;
  });

  const liveConflictIds = computed((): ReadonlySet<string> => {
    const changes = changesOf.value;
    void appliedOf.value;
    const current = project.value;
    const p = untracked(() => proposal.value);
    return changes && current && p ? conflictsOf(p, current) : NO_ID_SET;
  });

  // Apply in progress (return of the 8.2 gate): between `store.apply` and the publication of
  // `proposal.json` with `applied`, the project already has the accepted ones and the proposal does
  // not yet give them
  // as applied. Reevaluating in that window would report conflicts and an invalid set that
  // do not exist. `hold()` keeps the earlier snapshot, tied to the open proposal: the exported
  // values only use it while it is the open one, and the snapshot goes away on release (none of it
  // stays stored), so a real conflict that arose in the window appears on release.
  const held = signal<ReadonlyMap<string, HeldReview>>(NO_HOLDS);
  const heldNow = computed((): HeldReview | null => {
    const id = sources.proposalId.value;
    return id === null ? null : (held.value.get(id) ?? null);
  });
  const applying = computed(() => heldNow.value !== null);
  const situation = computed(
    (): ReadonlyMap<string, ChangeSituation> =>
      heldNow.value?.situation ?? liveSituation.value,
  );
  const conflictIds = computed(
    (): ReadonlySet<string> => heldNow.value?.conflictIds ?? liveConflictIds.value,
  );

  const levels = computed((): ReadonlyMap<string, LevelSummary> => {
    const p = proposal.value;
    const t = tree.value;
    if (!p || !t) return NO_LEVELS;
    const result = new Map<string, LevelSummary>();
    for (const [key, node] of t.nodes) {
      result.set(
        key,
        summarizeDecisions(p, t.changeIdsOf({ level: node.level, id: node.id })),
      );
    }
    return result;
  });

  const progress = computed(() => {
    const p = proposal.value;
    return p ? reviewProgress(p) : null;
  });

  const revisedIds = computed((): ReadonlySet<string> => {
    const p = proposal.value;
    return p ? new Set(visibleRevisedChanges(p)) : NO_ID_SET;
  });
  const revisionSummary = computed(() => {
    const p = proposal.value;
    return p ? latestRevisionSummary(p) : null;
  });

  const counts = computed((): ReviewCounts => {
    const p = progress.value;
    if (!p) return NO_COUNTS;
    const sides = conflictSides(proposal.value, conflictIds.value);
    return {
      ...sides,
      total: p.total,
      undecided: p.undecided,
      accepted: p.accepted,
      rejected: p.rejected,
      applied: p.applied,
      acceptedPending: p.acceptedPending,
      conflicts: conflictIds.value.size,
      revised: revisedIds.value.size,
    };
  });

  const liveValidation = computed((): AcceptedValidation | null => {
    const p = proposal.value;
    const current = project.value;
    if (!p || !current) return null;
    // Without pending accepted ones there is nothing to validate (and `validateProject` is costly).
    if (
      acceptedPending(p).length === 0 &&
      (p.status === 'open' || p.status === 'superseded')
    ) {
      return { ok: true, changeIds: NO_IDS, issues: [], project: current };
    }
    return validateAccepted(current, p, {
      catalog: sources.settleCatalog?.value,
      ...settlePeopleOption(sources),
    });
  });

  const validation = computed((): AcceptedValidation | null => {
    const frozen = heldNow.value;
    return frozen ? frozen.validation : liveValidation.value;
  });

  const hold = (): (() => void) => {
    const id = sources.proposalId.peek();
    if (id === null) return () => undefined;
    const current = held.peek().get(id);
    const next = new Map(held.peek());
    next.set(
      id,
      current
        ? { ...current, count: current.count + 1 }
        : {
            count: 1,
            situation: liveSituation.peek(),
            conflictIds: liveConflictIds.peek(),
            validation: liveValidation.peek(),
          },
    );
    held.value = next;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const entry = held.peek().get(id);
      if (!entry) return;
      const rest = new Map(held.peek());
      if (entry.count > 1) rest.set(id, { ...entry, count: entry.count - 1 });
      else rest.delete(id);
      held.value = rest;
    };
  };

  const invalid = computed(() => {
    const v = validation.value;
    if (!v || v.ok) return NO_INVALID;
    return {
      changeIds: new Set(v.issues.flatMap((i) => i.changeIds)),
      related: new Set(v.issues.flatMap((i) => i.related)),
    };
  });

  const canApply = computed(() => {
    // While applying, the snapshot says "valid": it does not allow applying again.
    if (applying.value) return false;
    const v = validation.value;
    return v !== null && v.ok && v.changeIds.length > 0 && !store.readOnly.value;
  });

  const canConclude = computed(() => {
    const p = proposal.value;
    const progressNow = progress.value;
    return (
      p !== null &&
      progressNow !== null &&
      canConcludeProposal(p, progressNow) &&
      !applying.value
    );
  });

  // The review preview (stage #3750, decisions 4 to 6). `previewIds` and `unappliedIds` are the ids of the changes
  // the preview patches (not rejected and not applied) and the ones the full preview patches (not applied): a
  // new decision map that leaves the set as it was gives the same array, so what is keyed on it does not run.
  const stableIds = (): ((ids: readonly string[]) => readonly string[]) => {
    let last: readonly string[] = NO_IDS;
    return (ids) => {
      const same = ids.length === last.length && ids.every((id, i) => id === last[i]);
      if (!same) last = ids;
      return last;
    };
  };
  const stablePreviewIds = stableIds();
  const previewIds = computed((): readonly string[] => {
    const p = proposal.value;
    if (!p) return NO_IDS;
    return stablePreviewIds(
      p.changes
        .filter(
          (c) =>
            p.decisions[c.id]?.state !== 'rejected' && !Object.hasOwn(p.applied, c.id),
        )
        .map((c) => c.id),
    );
  });
  const stableUnappliedIds = stableIds();
  const unappliedIds = computed((): readonly string[] => {
    const p = proposal.value;
    if (!p) return NO_IDS;
    return stableUnappliedIds(
      p.changes.filter((c) => !Object.hasOwn(p.applied, c.id)).map((c) => c.id),
    );
  });
  const formatVersionOf = computed(() => proposal.value?.formatVersion ?? null);

  // While the open proposal's apply runs, a derived value keeps the one it last had (the project already has
  // the accepted changes and the proposal does not yet give them as applied: recomputing in that window would
  // patch and lay out every accepted change again). One never read is computed as usual, and the value kept goes
  // away on release.
  // `key` is what the value is keyed on in the set of changes (identity-stable): a snapshot taken before a decision
  // that changed the set is not kept (it would show the earlier set), and the set does not change inside the window.
  const whileApplying = <T>(
    compute: () => T,
    key: () => readonly unknown[],
  ): ReadonlySignal<T> => {
    let last: {
      readonly id: string | null;
      readonly key: readonly unknown[];
      readonly value: T;
    } | null = null;
    return computed((): T => {
      const id = sources.proposalId.value;
      const now = key();
      if (
        applying.value &&
        last !== null &&
        last.id === id &&
        last.key.every((k, i) => k === now[i])
      ) {
        return last.value;
      }
      const value = compute();
      last = { id, key: now, value };
      return value;
    });
  };

  // The merge review's edited values (decision 59): a text, so that the previews only recompute when one changes.
  const editedValues = computed((): string =>
    JSON.stringify(
      Object.entries(proposal.value?.decisions ?? {}).flatMap(([id, d]) =>
        // An applied edit is already in the project: the previews no longer patch it.
        d.value === undefined || Object.hasOwn(proposal.value?.applied ?? {}, id)
          ? []
          : [[id, d.value]],
      ),
    ),
  );
  const NO_EDITS = '[]';

  const unlaidPreview = whileApplying(
    (): PatchResult | null => {
      const p = untracked(() => proposal.value);
      const ids = previewIds.value;
      const changes = changesOf.value;
      void appliedOf.value;
      void formatVersionOf.value;
      void editedValues.value;
      const current = project.value;
      const catalog = sources.settleCatalog?.value;
      const people = settlePeopleOption(sources);
      if (!p || !changes || !current) return null;
      // Nothing to preview: the committed project itself, with no patch and no layout.
      if (ids.length === 0) return { project: current, problems: [] };
      const chosen = new Set(ids);
      return previewProject(
        current,
        {
          ...p,
          changes: changes.filter((c) => chosen.has(c.id)).map(withEditedValue(p)),
          decisions: NO_DECISIONS,
        },
        { catalog, ...people },
      );
    },
    () => [previewIds.value, editedValues.value],
  );
  // The previewed project laid out as the apply will leave it (decision 10 of #3136). The base is the
  // confirmed project, which is laid out where its inputs did not change.
  const preview = whileApplying(
    (): PatchResult | null => {
      const raw = unlaidPreview.value;
      const current = project.value;
      const components = sources.components;
      if (!raw || !current || !components || raw.project === current) return raw;
      const laid = layoutAfterOperation(
        current,
        raw.project,
        (components.layoutCatalog ?? components.catalog).value,
        memoizedTextMeasurer(textMeasurer.value, components.fontsEpoch.value),
        true,
        undefined,
        components.people?.value,
      ).project;
      return laid === raw.project ? raw : { ...raw, project: laid };
    },
    () => [previewIds.value, editedValues.value],
  );

  // The project in view: the confirmed one or the proposal's "as it would be", clipped by the open
  // page and then by the open perspective (decision 3; pages, decision 16). `projectInPerspective` is memoized by project and perspective, and nothing
  // here reads the viewport: pan and zoom do not recompute.
  const viewBase = computed((): Project | null =>
    sources.proposalId.value === null || reviewSide(sources.view.value) === 'current'
      ? project.value
      : (preview.value?.project ?? project.value),
  );
  const shownProject = computed((): Project | null =>
    projectInPerspective(
      viewBase.value,
      sources.perspectiveId?.value ?? null,
      sources.pageId?.value,
    ),
  );
  const shownTree = computed((): ProjectWithRemoved | null => {
    const shown = shownProject.value;
    if (!shown) return null;
    const p = proposal.value;
    if (sources.proposalId.value === null || sources.view.value !== 'both' || !p) {
      return { project: shown, removed: NO_REMOVED_KEYS };
    }
    // The committed project cut as the shown one (the same page and perspective).
    const before = projectInPerspective(
      project.value,
      sources.perspectiveId?.value ?? null,
      sources.pageId?.value,
    );
    return before
      ? withRemovedItems(shown, before, liveRemovals(p))
      : { project: shown, removed: NO_REMOVED_KEYS };
  });
  const shownAcrossPages = computed((): Project | null =>
    projectInPerspective(viewBase.value, sources.perspectiveId?.value ?? null),
  );
  const proposedProject = computed((): Project | null =>
    sources.proposalId.value === null || reviewSide(sources.view.value) === 'current'
      ? null
      : (preview.value?.project ?? null),
  );
  const proposedBase = computed((): Project | null =>
    sources.proposalId.value === null ? null : (unlaidPreview.value?.project ?? null),
  );

  // The full preview patches every change that is not applied and ignores the decisions (decision 5 of #3750).
  // When nothing is rejected its set is the preview's, so it is the preview's laid-out project, computed once. Its
  // own result is keyed on its inputs: a reject does not recompute it, and a result the preview already computed
  // for the same inputs is reused.
  // Every input of the preview (and of the full preview's own result) belongs in this key: `sharedFull` below hands
  // the preview's project to `ownFull` only while this array is the same one.
  const fullInputs = computed((): readonly unknown[] => [
    changesOf.value,
    project.value,
    unappliedIds.value,
    formatVersionOf.value,
    sources.settleCatalog?.value,
    sources.settlePeople?.value,
    sources.components
      ? (sources.components.layoutCatalog ?? sources.components.catalog).value
      : null,
    sources.components?.fontsEpoch.value,
    sources.components?.people?.value,
    textMeasurer.value,
  ]);
  let sharedFull: { inputs: readonly unknown[]; project: Project | null } | null = null;
  const ownFull = computed((): Project | null => {
    const inputs = fullInputs.value;
    if (sharedFull !== null && sharedFull.inputs === inputs) return sharedFull.project;
    const p = untracked(() => proposal.value);
    const current = project.value;
    if (!p || !current) return null;
    const full = previewProject(
      current,
      { ...p, decisions: NO_DECISIONS },
      { catalog: sources.settleCatalog?.value, ...settlePeopleOption(sources) },
    ).project;
    const components = sources.components;
    return components
      ? layoutAfterOperation(
          current,
          full,
          (components.layoutCatalog ?? components.catalog).value,
          memoizedTextMeasurer(textMeasurer.value, components.fontsEpoch.value),
          true,
          undefined,
          components.people?.value,
        ).project
      : full;
  });
  const fullPreview = whileApplying(
    (): Project | null => {
      const changes = changesOf.value;
      const applied = appliedOf.value;
      const current = project.value;
      const p = untracked(() => proposal.value);
      if (!changes || !applied || !current || !p) return null;
      // The preview's set is inside the full one: the same size is the same set. A preview with an edited value is
      // not shared: the full one is theirs.
      if (
        editedValues.value === NO_EDITS &&
        previewIds.value.length === unappliedIds.value.length
      ) {
        const shared = preview.value?.project ?? null;
        sharedFull = { inputs: fullInputs.value, project: shared };
        return shared;
      }
      return ownFull.value;
    },
    () => [previewIds.value, unappliedIds.value, editedValues.value],
  );

  const changePages = computed((): PageChanges => {
    const changes = changesOf.value;
    const current = project.value;
    if (!changes || !current) return NO_PAGE_CHANGES;
    return changesByPage(current, fullPreview.value, changes);
  });

  const fieldIndex = computed((): FieldChangeIndex => {
    const changes = changesOf.value;
    return changes ? fieldChangeIndex(changes) : NO_FIELD_INDEX;
  });

  const incomingIndex = computed((): FieldChangeIndex => {
    const changes = sources.incoming?.value?.changes;
    return changes ? fieldChangeIndex(changes) : NO_FIELD_INDEX;
  });

  const replacements = computed((): ReplacementPairs => {
    const changes = changesOf.value;
    const applied = appliedOf.value;
    const current = project.value;
    const p = untracked(() => proposal.value);
    if (!changes || !applied || !current || !p) return NO_REPLACEMENTS;
    return replacementPairs(p, current, fullPreview.value);
  });

  const replacementWarnings = computed((): readonly ReplacementWarning[] => {
    const p = proposal.value;
    const pairs = replacements.value;
    const accepted = validation.value;
    if (!p || pairs.pairs.length === 0 || !accepted) return NO_REPLACEMENT_WARNINGS;
    const warnings = replacementWarningsOf(pairs, p, accepted.project);
    return warnings.length === 0 ? NO_REPLACEMENT_WARNINGS : warnings;
  });

  const visibleIds = computed((): readonly string[] => {
    const p = proposal.value;
    const current = project.value;
    if (!p || !current) return NO_IDS;
    return filterChanges(
      p,
      current,
      sources.filters.value,
      conflictIds.value,
      revisedIds.value,
      sources.perspectiveId?.value ?? null,
    ).map((c) => c.id);
  });

  const pendingIds = computed((): readonly string[] => {
    const p = proposal.value;
    if (!p) return NO_IDS;
    return p.changes.filter((c) => p.decisions[c.id] === undefined).map((c) => c.id);
  });

  const notes = computed((): ReadonlyMap<string, readonly ProposalNote[]> => {
    const p = proposal.value;
    if (!p || p.notes.length === 0) return NO_NOTES;
    const result = new Map<string, ProposalNote[]>();
    for (const note of p.notes) {
      const key = reviewKey(note.target);
      const list = result.get(key);
      if (list) list.push(note);
      else result.set(key, [note]);
    }
    return result;
  });

  const supersession = computed((): Supersession | null => {
    const p = proposal.value;
    if (!p || p.status !== 'superseded') return null;
    const by = supersededBy.value.get(p.id) ?? null;
    return {
      by,
      leftBehind: leftBehind(p),
      comparison: by ? compareProposals(p, by) : null,
    };
  });

  return {
    proposal,
    rows,
    freshIds,
    tree,
    order,
    changeTypes,
    levelTypes,
    situation,
    conflictIds,
    revisedIds,
    revisionSummary,
    levels,
    progress,
    counts,
    validation,
    invalid,
    canApply,
    canConclude,
    applying,
    hold,
    preview,
    shownProject,
    shownTree,
    committedProject: project,
    shownAcrossPages,
    proposedProject,
    proposedBase,
    fullPreview,
    changePages,
    fieldIndex,
    incomingIndex,
    replacements,
    replacementWarnings,
    visibleIds,
    pendingIds,
    notes,
    supersession,
  };
}

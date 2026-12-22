import { checkAnchorTarget, setMarkingAnchor, setNewMarkingAnchor } from './anchors';
import { setChildLayout, type ChildLayoutPatch } from './childLayout';
import type { BatchColumns } from './batchAnnotations';
import {
  ignoredSizeNote,
  ignoredSlotRectNote,
  positionOnly,
} from './batchMaterializedRect';
import {
  creationAnchorValues,
  markingAnchorDefaults,
  typeAnchorDefaults,
} from './anchorDefaults';
import { renameAnnotation } from './annotations';
import { fitMarking, snapToAnchor } from './componentArrange';
import { layoutTrees } from './materializedLayout';
import { treeRootOf } from './materializedTrees';
import {
  componentFileMinSize,
  componentMinSize,
  componentTypeName,
  markingComponent,
  type ComponentCatalog,
} from './componentCatalog';
import {
  addComponentMarking,
  componentAnchoredPlacement,
  componentPlacement,
  componentSize,
  childrenOutOfTheirSlot,
  hasComponentSlot,
  placementIsFree,
  type ComponentType,
} from './componentMarkings';
import type { TextMeasurer } from './components/instantiate';
import { addBackgroundContainer } from './containers';
import { effectiveDensity, setContainerDensity } from './density';
import { setContainerDirection } from './direction';
import { drawingModeText, setContainerDrawingMode } from './drawingMode';
import { ModelError } from './errors';
import { setMarkingLocked } from './locks';
import {
  confirmMarkingReview,
  createMarking,
  moveMarking,
  placeFloatingNear,
  renameMarking,
  setMarkingDecorative,
  setMarkingFloating,
  setMarkingRect,
  setMarkingSpace,
  type FloatingNearTarget,
} from './markings';
import type { Size } from './geometry';
import { placedByLayout } from './fieldResize';
import { natureOf } from './nature';
import { projectIndex } from './projectIndex';
import type { PeopleLookup } from './mentions';
import { setImageSource, setMarkingSource } from './sources';
import { findSpecType } from './specLookup';
import { setMarkingParent } from './structure';
import { typeSlots } from './specSlots';
import type {
  AnnotationTypeRef,
  ChildAlign,
  ContainerBackground,
  ExternalSource,
  JsonValue,
  Layer,
  Marking,
  MarkingAnchor,
  Project,
  Rect,
} from './types';

// The marking rules of the MCP batch: `add_container` with a background only, `create_marking` (`rect`,
// `inside`/`slot`, `anchor`, `near`, the component's placement and size, the typed annotation, `layer`,
// `source`, `name`) and `update_marking`. Pure functions over the project, the component catalog, the text
// measurer and a reference resolver: no DOM and no I/O, so the app, the MCP batch and the format applier
// can all use them. What stays with the caller: references and aliases (the resolver), the notes' order,
// the step descriptions and the annotation values (the `annotate` hooks, until they move to the model too).

/** The codes a broken rule of the batch carries: the batch's own, unchanged. */
export type BatchRuleCode =
  | 'invalid-arguments'
  | 'invalid-ref-value'
  | 'invalid-value'
  | 'invalid-alias'
  | 'duplicate-alias'
  | 'layer-required'
  | 'not-found'
  | 'wrong-kind'
  | 'invalid-ref'
  | 'project-mismatch'
  | 'ambiguous-ref'
  | 'ambiguous-layer'
  | 'ambiguous-type'
  | 'unknown-type'
  | 'page-not-found'
  | 'unknown-alias'
  | 'rect-too-small';

/** A broken rule of the batch: the code and the English message the MCP reports unchanged. */
export class BatchRuleError extends Error {
  constructor(
    readonly code: BatchRuleCode,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'BatchRuleError';
  }
}

/** The text of an `ExternalSource` operation argument (`url` omitted = no link). */
export function toExternalSource(
  input: { system: string; id: string; url?: string | null | undefined } | null,
): ExternalSource | null {
  return input === null
    ? null
    : { system: input.system, id: input.id, url: input.url ?? null };
}

/** Short label of the source in the summaries: `source design-tool:3f2a` or `no source`. */
export function externalSourceLabel(source: ExternalSource | null): string {
  return source === null ? 'no source' : `source ${source.system}:${source.id}`;
}

/** The name in quotes, or `(unnamed)`. */
export function quotedLabel(text: string | null): string {
  return text === null ? '(unnamed)' : `"${text}"`;
}

/** The anchor of an operation: the target is still a reference the resolver turns into an id. */
export interface AnchorArgs {
  readonly to: string;
  readonly side?: MarkingAnchor['side'];
  readonly align?: MarkingAnchor['align'];
  readonly offset?: MarkingAnchor['offset'];
}

/** What the rules need from the caller to turn references into items (it throws its own errors). */
export interface MarkingResolver {
  /** Id of a marking: alias, reference or id. */
  marking(ref: string): string;
  /** Id of a container: alias, reference, name or id. */
  container(ref: string, p?: Project): string;
  layer(ref: string): Layer;
  type(ref: string): AnnotationTypeRef;
  /** Target of `near`: a container or a marking (never an arrow). */
  nearTarget(ref: string): FloatingNearTarget;
  /**
   * `page` of a new canvas root: the page the target of `near`, `inside` or the anchor implies, or the
   * one asked for; `undefined` leaves the choice to the model. A marking in a container has none.
   */
  pageFor(
    p: Project,
    containerId: string | null,
    args: {
      readonly page: string | undefined;
      readonly near: string | undefined;
      readonly inside: string | null;
      readonly anchor: string | null;
      readonly nearUsed: boolean;
    },
  ): string | undefined;
  /** The type with a component of `type` in the applied specializations (cached by the caller), or `null`. */
  componentType(p: Project, type: AnnotationTypeRef): ComponentType | null;
  /** `Container › Name` of a marking, as the caller's summaries write it. */
  markingLabel(p: Project, id: string): string;
  containerLabel(p: Project, id: string): string;
  /** Runs `run` and, when the rectangle ends below the component's minimum, reports what the minimum is. */
  guardMinSize<T>(minSize: Size | null, what: string, run: () => T): T;
}

/** The annotation part of `create_marking`, which stays with the caller (aliases, `ref` values and table rows). */
export interface AnnotateHooks {
  /** A new typed annotation on the marking: the type's layer (or the one given), name and values. */
  typed(
    p: Project,
    id: string,
    markingId: string,
    args: {
      readonly type: AnnotationTypeRef;
      readonly layer: string | undefined;
      readonly name: string | null | undefined;
      readonly values: Readonly<Record<string, JsonValue>> | undefined;
      readonly columns?: BatchColumns | undefined;
    },
  ): Project;
  /** Sets the custom columns of a typed annotation (before its values). */
  setColumns?(p: Project, annotationId: string, columns: BatchColumns): Project;
  /** Sets the values of a typed annotation, field by field. */
  setValues(
    p: Project,
    annotationId: string,
    values: Readonly<Record<string, JsonValue>>,
  ): Project;
}

export interface MarkingContext {
  readonly catalog: ComponentCatalog;
  readonly measurer: TextMeasurer;
  readonly refs: MarkingResolver;
  readonly annotate: AnnotateHooks;
  /**
   * The `rect` comes from a format plugin's result, whose size is the source file's, not an argument the user
   * gave: the note about the ignored width and height is not made (CL1, R32.14).
   */
  readonly fromFormat?: boolean;
  /**
   * The names the drawing reads (`drawingValues`): every size and layout read of the rules measures a mention as
   * `@Name` and a person as the name, as the drawing shows them. None = the emails.
   */
  readonly people?: PeopleLookup | undefined;
}

export interface CreateMarkingArgs {
  readonly container?: string | undefined;
  /** The old name of `container`. */
  readonly image?: string | undefined;
  readonly inside?: string | undefined;
  readonly slot?: string | undefined;
  readonly anchor?: AnchorArgs | undefined;
  readonly near?: string | undefined;
  readonly rect?: Rect | undefined;
  /**
   * The position of a component instance and nothing else: a root of an intent tree asks for no size, so it gets no
   * note about an ignored one (`rect` always carries a width and a height). Ignored inside a component with a
   * slot, whose layout decides. Not with `rect`.
   */
  readonly at?: { readonly x: number; readonly y: number } | undefined;
  readonly name?: string | null | undefined;
  readonly page?: string | undefined;
  readonly source?: Parameters<typeof toExternalSource>[0] | undefined;
  /**
   * Decorative (a child that is never a parent, born at the back). Absent: the annotation type's value
   * (`false` without a type).
   */
  readonly decorative?: boolean | undefined;
  /** The child's own layout (stage #5491): stored only when given; read by the layout on a child of a laid-out slot. */
  readonly align?: ChildAlign | undefined;
  readonly justify?: ChildAlign | undefined;
  readonly weight?: number | undefined;
  readonly weightFill?: boolean | undefined;
  readonly span?: number | undefined;
  readonly annotation?:
    | {
        readonly type: string;
        readonly layer?: string | undefined;
        readonly name?: string | null | undefined;
        readonly values?: Readonly<Record<string, JsonValue>> | undefined;
        readonly columns?: BatchColumns | undefined;
      }
    | undefined;
  readonly annotationAs?: string | undefined;
}

/**
 * A creation inside a slot of a materialized marking (stage #3596): the batch does not read the slot's siblings now. It
 * decides at its end, from the laid-out project, whether the child fit (`childrenOutOfTheirSlot`) and what size to quote.
 */
export interface SlotChildFit {
  /** The marking whose slot holds the child. */
  readonly targetId: string;
  /** The slot the creation asked for (`undefined`: the placement chose); the stored one is read at the end. */
  readonly slot: string | undefined;
  readonly typeId: string;
}

/**
 * The "did not fit" warning of each child of a slot that ended outside it, read from the laid-out project `p` (stage #3596,
 * decision 3): the marking's id and its message. A child that is no longer in `p`, or whose target is, is not listed. Each
 * target's slot is read once, whatever the number of its children.
 */
export function slotChildWarnings(
  ctx: Pick<MarkingContext, 'catalog' | 'measurer' | 'refs' | 'people'>,
  p: Project,
  children: readonly { readonly markingId: string; readonly fit: SlotChildFit }[],
): ReadonlyMap<string, string> {
  const { markings } = projectIndex(p);
  const byTarget = new Map<
    string,
    { id: string; slot: string | undefined; typeId: string }[]
  >();
  for (const { markingId, fit } of children) {
    const marking = markings.get(markingId);
    if (marking === undefined || !markings.has(fit.targetId)) continue;
    const entry = { id: markingId, slot: marking.slot ?? fit.slot, typeId: fit.typeId };
    const group = byTarget.get(fit.targetId);
    if (group === undefined) byTarget.set(fit.targetId, [entry]);
    else group.push(entry);
  }
  const warnings = new Map<string, string>();
  for (const [targetId, group] of byTarget) {
    const out = childrenOutOfTheirSlot(
      p,
      ctx.catalog,
      targetId,
      ctx.measurer,
      group,
      ctx.people,
    );
    if (out.size === 0) continue;
    const target = ctx.refs.markingLabel(p, targetId);
    for (const id of out) {
      warnings.set(
        id,
        `the marking did not fit in the slot of ${target}: enlarge the component`,
      );
    }
  }
  return warnings;
}

export interface CreatedBatchMarking {
  readonly project: Project;
  readonly notes: readonly string[];
  readonly markingId: string;
  readonly annotationId: string | null;
  /** The marking as stored (after settling). */
  readonly marking: Marking;
  readonly typeRef: AnnotationTypeRef | null;
  /** The name of the type's component, for the summary. */
  readonly componentName: string | null;
  /** Set when the creation is a child of a slot: its size and its "did not fit" warning are decided at the end of the batch. */
  readonly slotChild: SlotChildFit | null;
}

function refuse(message: string, details?: Readonly<Record<string, unknown>>): never {
  throw new BatchRuleError('invalid-arguments', message, details);
}

// ---------------------------------------------------------------------------
// add_container with a background only

/** The keys of `value` that are not `undefined` (the model's creators tell an absent key from `undefined`). */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

/** `width`, `height` and `background` of a container without a file are all needed. */
function backgroundSize(args: {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly background?: ContainerBackground | undefined;
}): { width: number; height: number; background: ContainerBackground } {
  const { width, height, background } = args;
  if (width !== undefined && height !== undefined && background !== undefined) {
    return { width, height, background };
  }
  const missing = [
    width === undefined ? '`width`' : null,
    height === undefined ? '`height`' : null,
    background === undefined ? '`background`' : null,
  ].filter((m) => m !== null);
  return refuse(
    `add_container needs \`file\` (or \`base64\`), or \`width\`, \`height\` and \`background\`; missing: ${missing.join(', ')}`,
  );
}

/** `add_container` without a file: `width`, `height` and `background` are all needed. */
export function addBatchBackgroundContainer(
  p: Project,
  args: {
    readonly name?: string | undefined;
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly background?: ContainerBackground | undefined;
    readonly center?: { readonly x: number; readonly y: number } | undefined;
    readonly source?: Parameters<typeof toExternalSource>[0] | undefined;
  },
  /** The reference container and the page, resolved only after the arguments are checked. */
  place: () => {
    readonly beside?: string | undefined;
    readonly pageId?: string | undefined;
  },
): {
  readonly project: Project;
  readonly id: string;
  readonly size: { width: number; height: number; background: ContainerBackground };
} {
  const size = backgroundSize(args);
  const where = place();
  const id = crypto.randomUUID();
  const project = addBackgroundContainer(
    p,
    defined({
      id,
      name: args.name,
      ...size,
      center: args.center,
      beside: where.beside,
      pageId: where.pageId,
    }),
  );
  return {
    project:
      args.source === undefined
        ? project
        : setImageSource(project, id, toExternalSource(args.source)),
    id,
    size,
  };
}

// ---------------------------------------------------------------------------
// create_marking

type InitialValues = {
  values?: Record<string, JsonValue>;
  preview: 'required';
};

/**
 * What the model needs to measure the size of the new instance: the simple values (text, number, empty)
 * of `annotation.values` (a table and a reference stay on the `default`) and `preview: 'required'`: only
 * the required fields without a `default` that the batch does not give come from the component's `preview`.
 */
export function initialValuesArg(
  values: Readonly<Record<string, JsonValue>> | undefined,
): InitialValues {
  const preview = { preview: 'required' } as const;
  if (values === undefined) return preview;
  const simple = Object.entries(values).filter(
    ([, value]) =>
      value === null || typeof value === 'string' || typeof value === 'number',
  );
  return simple.length === 0
    ? preview
    : { values: Object.fromEntries(simple), ...preview };
}

/** Some value is a table (list of rows): `initialValuesArg` leaves it out of the measurement. */
function hasTableValue(values: Readonly<Record<string, JsonValue>>): boolean {
  return Object.values(values).some((value) => Array.isArray(value));
}

/**
 * Note of the step when the type declares a component in the applied specialization and the catalog does
 * not have it (missing file, unreadable or with a problem): the annotation is created without the preview
 * and without the minimum size. `null` if the type does not declare a component.
 */
export function missingComponentNote(
  p: Project,
  catalog: ComponentCatalog,
  ref: AnnotationTypeRef,
): string | null {
  const found = findSpecType(p, ref);
  if (found === null || found.type.component === undefined) return null;
  const label = `${ref.specId}/${ref.typeId}`;
  const components = catalog.get(ref.specId);
  const problem = components?.problems.find((m) => m.startsWith(`${ref.typeId}: `));
  const reason =
    problem !== undefined
      ? problem.slice(ref.typeId.length + 2)
      : 'the batch did not find the component files of that specialization';
  return `type ${label} declares a component, but ${reason}: the annotation was created without the preview and without the minimum size`;
}

function resolveAnchor(refs: MarkingResolver, anchor: AnchorArgs): MarkingAnchor {
  return {
    to: refs.marking(anchor.to),
    ...(anchor.side === undefined ? {} : { side: anchor.side }),
    ...(anchor.align === undefined ? {} : { align: anchor.align }),
    ...(anchor.offset === undefined ? {} : { offset: anchor.offset }),
  };
}

/** Rules about the arguments alone, before anything is resolved. */
function checkCreateArgs(args: CreateMarkingArgs): void {
  if (args.annotation === undefined && args.annotationAs !== undefined) {
    refuse('`annotationAs` only applies with `annotation` in the same operation');
  }
  if (args.container !== undefined && args.image !== undefined) {
    refuse('provide `container` (the old `image` is also accepted), not both');
  }
  if (args.slot !== undefined && args.inside === undefined) {
    refuse(
      '`slot` only applies with `inside` (the component whose slot receives the child)',
    );
  }
  if (args.at !== undefined && args.rect !== undefined) {
    refuse('`at` and `rect` both give the position: provide only one');
  }
}

/** The `slot` of `create_marking` is one of the target's slots with an `id` (the others go in `detail`). */
function checkInsideSlot(
  ctx: MarkingContext,
  p: Project,
  slot: string | undefined,
  targetId: string,
): void {
  if (slot === undefined) return;
  const drawn = markingComponent(p, ctx.catalog, targetId);
  const slots =
    drawn === null
      ? []
      : typeSlots(p, drawn.specId, drawn.typeId, drawn.component).filter(
          (candidate) => candidate.id !== '',
        );
  if (slots.some((candidate) => candidate.id === slot)) return;
  refuse(
    `the target has no slot "${slot}"; use one of its slots (see \`slots\` in get_marking)`,
    {
      detail: { slots: slots.map((s) => ({ id: s.id, name: s.name })) },
    },
  );
}

/** The target of `inside`: where it is, and whether it is an observation marking (no slot) or a component with slots. */
interface InsideTarget {
  readonly id: string;
  readonly containerId: string | null;
  readonly observation: boolean;
}

/**
 * Target of the `inside` of `create_marking` (stage #3087, decision 14): a marking (from the batch or the
 * project) that is either a materialized one that draws a component with a slot (`slot` picks the slot) or an
 * observation marking (`slot` is refused). The stored parent is the target. `container`, if given, must be the
 * target's.
 */
function insideTarget(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  containerRef: string | undefined,
): InsideTarget {
  if (args.near !== undefined) {
    refuse('`inside` and `near` are two placements: provide only one');
  }
  if (args.annotation === undefined) {
    refuse(
      '`inside` only applies with `annotation` of a type with a component (see list_components)',
    );
  }
  const id = ctx.refs.marking(args.inside!);
  const target = projectIndex(p).markings.get(id);
  const observation = target !== undefined && natureOf(p, id) === 'observation';
  if (
    target === undefined ||
    (!observation &&
      !hasComponentSlot(p, ctx.catalog, id, ctx.measurer, undefined, ctx.people))
  ) {
    throw new ModelError(
      'invalid-parent',
      '`inside` must be an observation marking or a marking that draws a component with a slot (see list_components: only a component with a slot, such as Column or Row, receives children)',
      { explained: true },
    );
  }
  checkInsideKind(target);
  checkInsideContainer(ctx, p, containerRef, target.containerId);
  if (observation && args.slot !== undefined) {
    refuse(
      '`slot` only applies when `inside` is a marking that draws a component with slots: an observation marking has none',
    );
  }
  checkInsideSlot(ctx, p, args.slot, id);
  return { id, containerId: target.containerId, observation };
}

/** A floating or decorative marking never holds children: refused before a placement is computed. */
function checkInsideKind(target: {
  readonly floating: boolean;
  readonly decorative: boolean;
}): void {
  if (!target.floating && !target.decorative) return;
  throw new ModelError(
    'invalid-parent',
    '`inside` cannot be a floating or decorative marking: neither holds children',
    { explained: true },
  );
}

/** `container`, if given with `inside`, must be the target's own. */
function checkInsideContainer(
  ctx: MarkingContext,
  p: Project,
  containerRef: string | undefined,
  targetContainerId: string | null,
): void {
  if (containerRef === undefined) return;
  if (ctx.refs.container(containerRef, p) === targetContainerId) return;
  throw new ModelError(
    'invalid-parent',
    '`container` is not the container of the `inside` target: omit `container` (it comes from the target)',
    { explained: true },
  );
}

/** What `create_marking` resolves before it creates anything. */
interface Target {
  readonly markingId: string;
  readonly inside: InsideTarget | null;
  readonly containerId: string | null;
  readonly typeRef: AnnotationTypeRef | null;
  readonly component: ComponentType | null;
  readonly anchor: MarkingAnchor | null;
  readonly pageId: string | undefined;
  /** The minimum: the component's `minSize` or 1×1; `null` without a component (the marking's 8 applies). */
  readonly minSize: Size | null;
}

/** The container of the new marking: the `inside` target's, `container`, or the canvas (`null`). */
function resolveSpace(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
): { inside: Target['inside']; containerId: string | null } {
  const containerRef = args.container ?? args.image;
  // `inside`: the target (a component with a slot) gives the container; the stored parent still comes from the geometry.
  const inside =
    args.inside === undefined ? null : insideTarget(ctx, p, args, containerRef);
  if (inside !== null) return { inside, containerId: inside.containerId };
  // Without `container`: canvas marking (rect in canvas units, possibly negative).
  return {
    inside,
    containerId: containerRef === undefined ? null : ctx.refs.container(containerRef, p),
  };
}

/** The annotation's type and the component it draws with (`null` when it has none). */
function resolveType(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  inside: Target['inside'],
): { typeRef: AnnotationTypeRef | null; component: ComponentType | null } {
  const typeRef = args.annotation ? ctx.refs.type(args.annotation.type) : null;
  const component = typeRef === null ? null : ctx.refs.componentType(p, typeRef);
  if (inside !== null && component === null) {
    refuse(
      '`inside` only applies with `annotation` of a type with a component (see list_components)',
    );
  }
  return { typeRef, component };
}

/** Resolves the space, the type and its component, the anchor and the page, in the batch's order of checks. */
function resolveTarget(ctx: MarkingContext, p: Project, args: CreateMarkingArgs): Target {
  const { inside, containerId } = resolveSpace(ctx, p, args);
  const markingId = crypto.randomUUID();
  const { typeRef, component } = resolveType(ctx, p, args, inside);
  const anchor = args.anchor === undefined ? null : resolveAnchor(ctx.refs, args.anchor);
  const pageId = ctx.refs.pageFor(p, containerId, {
    page: args.page,
    near: args.near,
    inside: inside?.id ?? null,
    anchor: anchor?.to ?? null,
    nearUsed: component?.floating === true,
  });
  const minSize =
    component === null
      ? null
      : componentFileMinSize(component.component, effectiveDensity(p, containerId));
  return { markingId, inside, containerId, typeRef, component, anchor, pageId, minSize };
}

/** Checks of the anchor and of the rectangle, once the target is known. */
function checkPlacement(p: Project, args: CreateMarkingArgs, target: Target): void {
  const { anchor, markingId, containerId, pageId, inside, component } = target;
  // The anchor is checked before creating (the invariant's errors); after settling, only the space
  // may have changed and then the new marking is created without an anchor, with a warning.
  if (anchor !== null) {
    checkAnchorTarget(p, markingId, containerId, anchor, pageId ?? null);
  }
  if (anchor !== null && (args.near !== undefined || inside !== null)) {
    refuse('`anchor` and `near`/`inside` are different placements: provide only one');
  }
  if (args.rect === undefined && component === null) {
    refuse(
      '`rect` is required (only an annotation type with a component dispenses with the rectangle: see list_components)',
    );
  }
}

/**
 * `near` (only a floating type): the spot comes from `placeFloatingNear` and the `rect`, if given, supplies only
 * the size. In the other cases the argument is ignored, with a note. `null` when there is no `near`.
 */
function nearRectOf(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
  notes: string[],
): Rect | null {
  if (args.near === undefined) return null;
  if (target.component?.floating !== true || target.containerId !== null) {
    notes.push(
      '`near` only applies to a floating annotation type, without `container`: it was ignored (to place the marking in a container, use `container` and `rect`)',
    );
    return null;
  }
  const near = ctx.refs.nearTarget(args.near);
  const size =
    args.rect ??
    componentSize(
      p,
      ctx.catalog,
      {
        containerId: null,
        parentId: null,
        ...target.typeRef!,
        ...initialValuesArg(args.annotation?.values),
      },
      ctx.measurer,
      ctx.people,
    );
  return placeFloatingNear(p, near, size);
}

/**
 * The rectangle of a new instance with `anchor` and without `rect`: the measured size snapped to the target,
 * with the component's defaults; `null` when there is no `anchor` or the `rect` rules. The "clamped
 * inside the container" warning goes to the notes.
 */
function anchoredRect(
  ctx: MarkingContext,
  p: Project,
  notes: string[],
  args: CreateMarkingArgs,
  target: Target,
): Rect | null {
  const { anchor, typeRef } = target;
  if (anchor === null || args.rect !== undefined || typeRef === null) return null;
  const placed = componentAnchoredPlacement(
    p,
    ctx.catalog,
    {
      markingId: target.markingId,
      containerId: target.containerId,
      parentId: null,
      ...typeRef,
      ...initialValuesArg(args.annotation?.values),
      anchor,
      anchorDefaults: typeAnchorDefaults(
        ctx.catalog,
        typeRef.specId,
        typeRef.typeId,
        creationAnchorValues(p, typeRef, args.annotation?.values),
      ),
    },
    ctx.measurer,
    ctx.people,
  );
  notes.push(...placed.warnings.map((w) => w.text));
  return placed.rect;
}

/**
 * Rectangle of a child of an observation marking: the `rect` as given (the stored parent is the target, wherever
 * the rectangle is) or, without it, the component's size centered in the target.
 */
function observationInsideRect(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
): Rect {
  if (args.rect !== undefined) return positionedRect(ctx, p, args, target);
  const parent = projectIndex(p).markings.get(target.inside!.id)!;
  return componentPlacement(
    p,
    ctx.catalog,
    {
      containerId: target.containerId,
      parentId: null,
      ...(target.pageId === undefined ? {} : { pageId: target.pageId }),
      ...target.typeRef!,
      center: {
        x: Math.round(parent.rect.x + parent.rect.width / 2),
        y: Math.round(parent.rect.y + parent.rect.height / 2),
      },
      ...initialValuesArg(args.annotation?.values),
    },
    ctx.measurer,
    ctx.people,
  );
}

/**
 * Rectangle of the child in the target's slot: the whole `rect` is ignored (the slot's layout decides the position
 * and the size, decision 23 of #3136); the instance is born at the component's materialized size.
 */
function insideRect(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
): Rect {
  if (target.inside!.observation) return observationInsideRect(ctx, p, args, target);
  return componentPlacement(
    p,
    ctx.catalog,
    {
      containerId: target.containerId,
      parentId: target.inside!.id,
      ...(args.slot === undefined ? {} : { slot: args.slot }),
      ...target.typeRef!,
      ...initialValuesArg(args.annotation?.values),
    },
    ctx.measurer,
    ctx.people,
  );
}

/**
 * Rectangle of a loose instance given a `rect`: the position of the `rect`, with the size the component is born at
 * (decision 23 of #3136: `rect` gives the position only; `width` and `height` are ignored).
 */
function positionedRect(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
): Rect {
  const placed = componentPlacement(
    p,
    ctx.catalog,
    {
      containerId: target.containerId,
      parentId: null,
      ...(target.pageId === undefined ? {} : { pageId: target.pageId }),
      ...target.typeRef!,
      ...initialValuesArg(args.annotation?.values),
    },
    ctx.measurer,
    ctx.people,
  );
  const image =
    target.containerId === null
      ? undefined
      : projectIndex(p).containers.get(target.containerId);
  // The box starts inside the image and takes the room to its far edge; the layout then gives the final size.
  return positionOnly(args.rect!, placed, image, target.minSize);
}

/**
 * The warning of a marking created without `rect`, `inside`, `near` or `anchor` that was born over others:
 * `placementIsFree` (on the project from before, with the rectangle that was stored) says it did not find a
 * free spot at any level.
 */
function noteNoFreeSpace(
  ctx: MarkingContext,
  notes: string[],
  before: Project,
  created: {
    containerId: string | null;
    pageId: string | undefined;
    typeRef: AnnotationTypeRef;
    rect: Rect;
  },
): void {
  const free = placementIsFree(
    before,
    ctx.catalog,
    {
      containerId: created.containerId,
      parentId: null,
      ...(created.pageId === undefined ? {} : { pageId: created.pageId }),
      ...created.typeRef,
      rect: created.rect,
    },
    ctx.measurer,
    ctx.people,
  );
  if (free) return;
  notes.push(
    'no free space: the marking was born over other markings (give `rect` or make room in the container)',
  );
}

/**
 * Warnings of `inside` that need no layout: a `rect` shrunk to the slot and a stored parent that is not the target (and
 * who it ended up in). Whether the child fit in the slot depends on the laid-out siblings, so the batch decides it at
 * its end (`SlotChildFit`, `childrenOutOfTheirSlot`; stage #3596, decision 3).
 */
function noteInsideFit(
  ctx: MarkingContext,
  notes: string[],
  after: Project,
  targetId: string,
  created: { id: string; asked: Rect | undefined },
): void {
  const { asked } = created;
  if (asked !== undefined) notes.push(ignoredSlotRectNote(asked));
  const parentId = projectIndex(after).markings.get(created.id)?.parentId ?? null;
  if (parentId === targetId) return;
  const target = ctx.refs.markingLabel(after, targetId);
  const where =
    parentId === null
      ? '; it ended up outside it'
      : `; it ended up inside ${ctx.refs.markingLabel(after, parentId)}`;
  notes.push(
    `the marking was created in the slot of ${target}, but the stored parent is not it${where}`,
  );
}

/**
 * Redoes the size of a new instance after the batch's table rows have been entered (the initial size
 * is measured before them, with the table empty): `fitMarking` and, if the marking was created anchored,
 * `snapToAnchor` with the component's defaults. A component that does not fit (slot, no `sizing`)
 * stays as it is.
 */
function refitToRows(
  ctx: MarkingContext,
  p: Project,
  markingId: string,
  anchored: boolean,
): Project {
  let next = p;
  try {
    next = fitMarking(
      next,
      ctx.catalog,
      markingId,
      ctx.measurer,
      {
        minSizeOf: (id) => componentMinSize(next, ctx.catalog, id, undefined, ctx.people),
      },
      ctx.people,
    );
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    return p;
  }
  if (!anchored || projectIndex(next).markings.get(markingId)?.anchor == null)
    return next;
  try {
    return snapToAnchor(next, markingId, {
      defaults: markingAnchorDefaults(next, ctx.catalog),
    }).project;
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    return next;
  }
}

/** The rectangle of a component instance, by the placement that applies (`near`, `inside`, `rect`, `anchor` or the component's). */
function componentRect(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
  nearRect: Rect | null,
  notes: string[],
): Rect {
  const typeRef = target.typeRef!;
  return (
    nearRect ??
    (target.inside ? insideRect(ctx, p, args, target) : null) ??
    (args.rect === undefined ? null : positionedRect(ctx, p, args, target)) ??
    anchoredRect(ctx, p, notes, args, target) ??
    componentPlacement(
      p,
      ctx.catalog,
      {
        containerId: target.containerId,
        parentId: null,
        ...(target.pageId === undefined ? {} : { pageId: target.pageId }),
        ...typeRef,
        ...initialValuesArg(args.annotation!.values),
      },
      ctx.measurer,
      ctx.people,
    )
  );
}

/** The `layer` of the annotation, if given, must be the type's. */
function checkLayerOfType(
  ctx: MarkingContext,
  args: CreateMarkingArgs,
  target: Target,
): void {
  const layerRef = args.annotation?.layer;
  if (layerRef === undefined) return;
  const layer = ctx.refs.layer(layerRef);
  if (
    layer.spec?.specId !== target.typeRef!.specId ||
    layer.spec.layerId !== target.component!.layerId
  ) {
    throw new ModelError('type-not-in-layer');
  }
}

/** The part of `create_marking` of a type with a component: the instance, its name and its values. */
function createComponentMarking(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
  nearRect: Rect | null,
  notes: string[],
): { project: Project; annotationId: string; autoPlaced: boolean } {
  const typeRef = target.typeRef!;
  const annotationId = crypto.randomUUID();
  // Without `inside`, the creation rule gives the parent (once); without `rect`, the marking is in the center of the container.
  // The size came from the component (not from the request): the batch's table rows did not
  // exist yet when it was measured, so `refitToRows` redoes it after `setValues`.
  const rectFromComponent =
    nearRect === null && target.inside === null && args.rect === undefined;
  const rect = componentRect(ctx, p, args, target, nearRect, notes);
  checkLayerOfType(ctx, args, target);
  let project = ctx.refs.guardMinSize(
    target.minSize,
    `"${typeRef.specId}/${typeRef.typeId}"`,
    () =>
      addComponentMarking(
        p,
        ctx.catalog,
        {
          markingId: target.markingId,
          annotationId,
          containerId: target.containerId,
          ...(target.pageId === undefined ? {} : { pageId: target.pageId }),
          parentId: target.inside?.id ?? null,
          ...(args.slot === undefined ? {} : { slot: args.slot }),
          ...typeRef,
          rect,
          name: args.name ?? null,
          preview: 'required',
          ...(args.decorative === undefined ? {} : { decorative: args.decorative }),
          ...(target.anchor === null ? {} : { anchor: target.anchor }),
        },
        ctx.measurer,
        ctx.people,
      ),
  );
  // Automatic placement only (no rect, near, inside or anchor; not a floating type): the "no free space" check
  // runs on the stored rectangle. `inside` has its own full-slot warning.
  const autoPlaced =
    rectFromComponent &&
    target.anchor === null &&
    args.near === undefined &&
    target.component!.floating !== true;
  if (target.inside && !target.inside.observation) {
    noteInsideFit(ctx, notes, project, target.inside.id, {
      id: target.markingId,
      asked: args.rect,
    });
  }
  project = fillAnnotation(ctx, project, annotationId, args, target, rectFromComponent);
  noteIgnoredCreateRect(ctx, project, target, nearRect, args.rect, rect, notes);
  return { project, annotationId, autoPlaced };
}

/**
 * The rectangle the layout gives a marking of `p` (the one it ends the operation with), or `undefined` when no
 * materialized tree holds it. The creation rectangle is only where it was born: a `fill` or `hug` axis, or a height
 * the component fixes, changes it (CL1 F15: the plan summary and the ignored-size note quote this one).
 */
export function laidOutRect(
  ctx: MarkingContext,
  p: Project,
  markingId: string,
): Rect | undefined {
  const root = treeRootOf(p, markingId);
  if (root === null) return undefined;
  const laid = projectIndex(
    layoutTrees(p, ctx.catalog, ctx.measurer, [root], undefined, ctx.people).project,
  ).markings.get(markingId);
  return laid?.rect;
}

/** The note for the width and height of a `rect` a loose marking ignored at creation (nothing when it kept the size). */
function noteIgnoredCreateRect(
  ctx: MarkingContext,
  p: Project,
  target: Target,
  nearRect: Rect | null,
  asked: Rect | undefined,
  kept: Rect,
  notes: string[],
): void {
  // A child of a slot has its own note (`noteInsideFit`); `near` places a floating marking.
  const slotChild = target.inside !== null && !target.inside.observation;
  if (asked === undefined || slotChild || nearRect !== null) return;
  if (ctx.fromFormat === true) return;
  const markingId = target.markingId;
  // The note quotes the size the layout gives (a `fill` or `hug` axis is not the one it was born at), CL1 5.6 and 5.13.
  const laid = laidOutRect(ctx, p, markingId);
  const note = ignoredSizeNote(
    p,
    ctx.catalog,
    markingId,
    asked,
    laid ?? kept,
    ctx.people,
  );
  if (note !== null) notes.push(note);
}

/** The annotation's name and values; a table redoes the size the component measured with the table empty. */
function fillAnnotation(
  ctx: MarkingContext,
  p: Project,
  annotationId: string,
  args: CreateMarkingArgs,
  target: Target,
  rectFromComponent: boolean,
): Project {
  const annotation = args.annotation!;
  let project = p;
  if (annotation.name !== undefined) {
    project = renameAnnotation(project, annotationId, annotation.name);
  }
  if (annotation.columns !== undefined) {
    if (ctx.annotate.setColumns === undefined)
      throw new ModelError('invalid-arguments', 'columns are not supported here');
    project = ctx.annotate.setColumns(project, annotationId, annotation.columns);
  }
  if (annotation.values === undefined) return project;
  project = ctx.annotate.setValues(project, annotationId, annotation.values);
  if (rectFromComponent && hasTableValue(annotation.values)) {
    project = refitToRows(ctx, project, target.markingId, target.anchor !== null);
  }
  return project;
}

/** The type declares `decorative` (`false` without a type): the value a marking created with it takes. */
function typeIsDecorative(p: Project, typeRef: AnnotationTypeRef | null): boolean {
  return typeRef !== null && findSpecType(p, typeRef)?.type.decorative === true;
}

/** The part of `create_marking` without a component: a plain marking and, with a type, its typed annotation. */
function createPlainMarking(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
): { project: Project; annotationId: string | null } {
  let project = createMarking(p, {
    id: target.markingId,
    containerId: target.containerId,
    ...(target.pageId === undefined ? {} : { pageId: target.pageId }),
    rect: args.rect!,
    name: args.name ?? null,
    decorative: args.decorative ?? typeIsDecorative(p, target.typeRef),
  });
  if (target.anchor !== null) {
    project = setNewMarkingAnchor(project, target.markingId, target.anchor);
  }
  const { annotation } = args;
  if (!annotation || target.typeRef === null) return { project, annotationId: null };
  const annotationId = crypto.randomUUID();
  project = ctx.annotate.typed(project, annotationId, target.markingId, {
    type: target.typeRef,
    layer: annotation.layer,
    name: annotation.name,
    values: annotation.values,
    columns: annotation.columns,
  });
  return { project, annotationId };
}

/** The new marking is at the end of the array (settling does not reorder): the backward search is O(1). */
function findCreated(project: Project, markingId: string): Marking {
  for (let i = project.markings.length - 1; i >= 0; i--) {
    const candidate = project.markings[i]!;
    if (candidate.id === markingId) return candidate;
  }
  throw new ModelError('not-found', markingId);
}

/**
 * `create_marking`: a plain marking (`rect` required) or the instance of a component type (`rect` optional:
 * `near`, `inside` + `slot`, `anchor` or the component's own placement), with its typed annotation.
 * A broken rule throws `BatchRuleError` (`invalid-arguments`) or `ModelError`.
 */
export function createBatchMarking(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
): CreatedBatchMarking {
  checkCreateArgs(args);
  const target = resolveTarget(ctx, p, args);
  const { ctx: placing, args: placed } = withPosition(ctx, args, target);
  const made = createPlaced(placing, p, placed, target);
  const layout = childLayoutOf(args);
  if (layout === null) return made;
  const project = setChildLayout(made.project, made.markingId, layout);
  return { ...made, project, marking: findCreated(project, made.markingId) };
}

/** The child's own layout keys of a creation, or `null` when it carries none. */
function childLayoutOf(args: CreateMarkingArgs): ChildLayoutPatch | null {
  const layout = {
    ...(args.align === undefined ? {} : { align: args.align }),
    ...(args.justify === undefined ? {} : { justify: args.justify }),
    ...(args.weight === undefined ? {} : { weight: args.weight }),
    ...(args.weightFill === undefined ? {} : { weightFill: args.weightFill }),
    ...(args.span === undefined ? {} : { span: args.span }),
  };
  return Object.keys(layout).length === 0 ? null : layout;
}

/**
 * `at` is the position of a component instance: it becomes the `rect` the placement reads (only `x` and `y` count), and
 * the note about an ignored size is not made, as none was asked for. Inside a component with a slot it is dropped.
 */
function withPosition(
  ctx: MarkingContext,
  args: CreateMarkingArgs,
  target: Target,
): { ctx: MarkingContext; args: CreateMarkingArgs } {
  const { at, ...rest } = args;
  if (at === undefined) return { ctx, args };
  const slotChild = target.inside !== null && !target.inside.observation;
  if (target.component === null || slotChild) return { ctx, args: rest };
  return {
    ctx: { ...ctx, fromFormat: true },
    args: { ...rest, rect: { x: at.x, y: at.y, width: 1, height: 1 } },
  };
}

function createPlaced(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
): CreatedBatchMarking {
  checkPlacement(p, args, target);
  const notes: string[] = [];
  const nearRect = nearRectOf(ctx, p, args, target, notes);
  if (target.typeRef !== null && target.component === null) {
    const missing = missingComponentNote(p, ctx.catalog, target.typeRef);
    if (missing !== null) notes.push(missing);
  }
  const made = buildMarking(ctx, p, args, target, nearRect, notes);
  const created = findCreated(made.project, target.markingId);
  noteCreated(ctx, notes, p, target, made.autoPlaced, created);
  return {
    project: made.project,
    notes,
    markingId: target.markingId,
    annotationId: made.annotationId,
    marking: created,
    typeRef: target.typeRef,
    componentName: target.typeRef === null ? null : componentTypeName(p, target.typeRef),
    slotChild: slotChildOf(args, target),
  };
}

/**
 * A component instance created `inside` a materialized marking is a child of its slot: the layout decides where it
 * ends up, so the batch quotes its size and decides its fit once it is laid out (stage #3596, decisions 2 and 3).
 */
function slotChildOf(args: CreateMarkingArgs, target: Target): SlotChildFit | null {
  const { inside, typeRef, component } = target;
  if (args.annotation === undefined || typeRef === null || component === null)
    return null;
  if (inside === null || inside.observation) return null;
  return { targetId: inside.id, slot: args.slot, typeId: typeRef.typeId };
}

/** The marking itself: a component instance or a plain one, and its `source`. */
function buildMarking(
  ctx: MarkingContext,
  p: Project,
  args: CreateMarkingArgs,
  target: Target,
  nearRect: Rect | null,
  notes: string[],
): { project: Project; annotationId: string | null; autoPlaced: boolean } {
  const withComponent =
    args.annotation !== undefined && target.typeRef !== null && target.component !== null;
  const made = withComponent
    ? createComponentMarking(ctx, p, args, target, nearRect, notes)
    : { ...createPlainMarking(ctx, p, args, target), autoPlaced: false };
  if (args.source === undefined) return made;
  return {
    ...made,
    project: setMarkingSource(
      made.project,
      target.markingId,
      toExternalSource(args.source),
    ),
  };
}

/** The notes that need the stored marking: no free space and a dropped anchor. */
function noteCreated(
  ctx: MarkingContext,
  notes: string[],
  before: Project,
  target: Target,
  autoPlaced: boolean,
  created: Marking,
): void {
  if (autoPlaced && target.typeRef !== null) {
    noteNoFreeSpace(ctx, notes, before, {
      containerId: target.containerId,
      pageId: target.pageId,
      typeRef: target.typeRef,
      rect: created.rect,
    });
  }
  if (target.anchor !== null && created.anchor == null) {
    notes.push(
      'the anchor was dropped: by geometry the marking was created in a different space than the target (the container or the canvas); anchor it afterwards with `update_marking`, in the same space as the target',
    );
  }
}

// ---------------------------------------------------------------------------
// update_marking

export interface UpdateMarkingArgs {
  readonly name?: string | null | undefined;
  readonly source?: Parameters<typeof toExternalSource>[0] | undefined;
  readonly move?: { readonly dx: number; readonly dy: number } | undefined;
  readonly floating?: boolean | undefined;
  readonly decorative?: boolean | undefined;
  /** The child's own layout (stage #5491): `null` clears a key, an absent key stays. */
  readonly align?: ChildAlign | null | undefined;
  readonly justify?: ChildAlign | null | undefined;
  readonly weight?: number | null | undefined;
  readonly weightFill?: boolean | null | undefined;
  readonly span?: number | null | undefined;
  /** The new container (`null`: the canvas); it needs `rect` in the new space's pixels. */
  readonly container?: string | null | undefined;
  readonly rect?: Rect | undefined;
  /** `null` removes the anchor. */
  readonly anchor?: AnchorArgs | null | undefined;
  /**
   * The stored parent of a materialized marking (stage #3087): a marking of its space, or `null` (loose). The
   * marking goes after the last child of the slot; with a `rect`, it is the rectangle in the parent's pixels.
   */
  readonly parent?: string | null | undefined;
  /** The slot of `parent` that holds the marking (required when the parent has several; an observation parent has none). */
  readonly slot?: string | undefined;
  readonly confirmReview?: boolean | undefined;
  readonly locked?: boolean | undefined;
}

function minSizeOfAll(
  ctx: MarkingContext,
  p: Project,
): (markingId: string) => Size | null {
  return (markingId) =>
    componentMinSize(p, ctx.catalog, markingId, undefined, ctx.people);
}

/** `container` + `rect`: the marking goes to another space (or the canvas). */
function changeSpace(
  ctx: MarkingContext,
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
  label: string,
): { project: Project; change: string } {
  if (args.rect === undefined) {
    refuse(
      'changing `container` requires the `rect` in the pixels of the new container (on the canvas, in canvas units)',
    );
  }
  const target = args.container === null ? null : ctx.refs.container(args.container!, p);
  const { rect } = args;
  const minSize = componentMinSize(p, ctx.catalog, id, undefined, ctx.people);
  const project = ctx.refs.guardMinSize(minSize, `"${label}"`, () =>
    setMarkingSpace(p, id, target, rect, {
      ...(minSize ? { minSize } : {}),
      minSizeOf: minSizeOfAll(ctx, p),
    }),
  );
  const where =
    target === null
      ? 'go to the canvas'
      : `go to the container "${ctx.refs.containerLabel(project, target)}"`;
  return {
    project,
    change: `${where}, rectangle x ${rect.x}, y ${rect.y}, ${rect.width}×${rect.height}`,
  };
}

/** `rect` alone: resize or reposition inside the same space. */
function changeRect(
  ctx: MarkingContext,
  p: Project,
  id: string,
  rect: Rect,
  label: string,
): { project: Project; change: string } {
  const minSize = componentMinSize(p, ctx.catalog, id, undefined, ctx.people);
  const project = ctx.refs.guardMinSize(minSize, `"${label}"`, () =>
    setMarkingRect(p, id, rect, {
      ...(minSize ? { minSize } : {}),
      minSizeOf: minSizeOfAll(ctx, p),
    }),
  );
  return {
    project,
    change: rectChange(rect),
  };
}

/** The step text of a new rectangle. */
function rectChange(rect: Rect): string {
  return `rectangle x ${rect.x}, y ${rect.y}, ${rect.width}×${rect.height}`;
}

/** The fields of `update_marking` that change the item's own data (name, source, lock and review). */
function applyFlags(
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
  changes: string[],
  when: 'before' | 'after',
): Project {
  let project = p;
  if (when === 'before') {
    if (args.locked === false) {
      project = setMarkingLocked(project, id, false);
      changes.push('unlock');
    }
    if (args.name !== undefined) {
      project = renameMarking(project, id, args.name);
      changes.push(`name ${quotedLabel(projectIndex(project).markings.get(id)!.name)}`);
    }
    if (args.source !== undefined) {
      project = setMarkingSource(project, id, toExternalSource(args.source));
      changes.push(externalSourceLabel(projectIndex(project).markings.get(id)!.source));
    }
    return project;
  }
  if (args.confirmReview === true) {
    project = confirmMarkingReview(project, id);
    changes.push('confirm the position');
  }
  if (args.locked === true) {
    project = setMarkingLocked(project, id, true);
    changes.push('lock');
  }
  return project;
}

/** `align`, `justify`, `weight`, `weightFill` and `span` (`null` clears one): the child's own layout, not geometry. */
function applyChildLayout(
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
  changes: string[],
): Project {
  const patch: ChildLayoutPatch = {
    ...(args.align === undefined ? {} : { align: args.align }),
    ...(args.justify === undefined ? {} : { justify: args.justify }),
    ...(args.weight === undefined ? {} : { weight: args.weight }),
    ...(args.weightFill === undefined ? {} : { weightFill: args.weightFill }),
    ...(args.span === undefined ? {} : { span: args.span }),
  };
  const keys = Object.keys(patch);
  if (keys.length === 0) return p;
  const project = setChildLayout(p, id, patch);
  if (project !== p) changes.push(`own layout ${keys.join(', ')}`);
  return project;
}

/** `move` and `floating`: the geometry changes that do not need a rectangle. */
function applyMoves(
  ctx: MarkingContext,
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
  changes: string[],
): Project {
  let project = p;
  if (args.move !== undefined) {
    project = moveMarking(project, id, args.move.dx, args.move.dy, {
      minSizeOf: minSizeOfAll(ctx, project),
    });
    changes.push(`move (${args.move.dx}, ${args.move.dy}) with the children`);
  }
  if (args.floating !== undefined) {
    const minSize = componentMinSize(project, ctx.catalog, id, undefined, ctx.people);
    project = setMarkingFloating(project, id, args.floating, {
      ...(minSize ? { minSize } : {}),
      minSizeOf: minSizeOfAll(ctx, project),
    });
    changes.push(args.floating ? 'floating' : 'stop being floating');
  }
  return project;
}

/** `decorative`: turns the flag on or off (the settle releases or adopts the children). */
function applyDecorative(
  ctx: MarkingContext,
  p: Project,
  id: string,
  decorative: boolean | undefined,
  changes: string[],
): Project {
  if (decorative === undefined) return p;
  const project = setMarkingDecorative(p, id, decorative, {
    minSizeOf: minSizeOfAll(ctx, p),
  });
  if (project !== p) changes.push(decorative ? 'decorative' : 'stop being decorative');
  return project;
}

/**
 * `parent` (and `slot`): the stored parent of a materialized marking (`setMarkingParent`: one change, the
 * parent's space takes the marking and its subtree; `rect` is the new place there). `null` makes it loose.
 */
function applyParent(
  ctx: MarkingContext,
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
  changes: string[],
): Project {
  const parentRef = args.parent!;
  const parentId = parentRef === null ? null : ctx.refs.marking(parentRef);
  const project = setMarkingParent(
    p,
    ctx.catalog,
    ctx.measurer,
    id,
    parentId === null
      ? null
      : { parentId, ...(args.slot === undefined ? {} : { slot: args.slot }) },
    {
      minSizeOf: minSizeOfAll(ctx, p),
      ...(args.rect === undefined ? {} : { rect: args.rect }),
    },
    ctx.people,
  );
  changes.push(
    parentId === null
      ? 'no parent (loose)'
      : `parent "${ctx.refs.markingLabel(project, parentId)}"${
          args.slot === undefined ? '' : ` slot ${quotedLabel(args.slot)}`
        }`,
  );
  if (args.rect !== undefined) changes.push(rectChange(args.rect));
  return project;
}

/** The rules about the arguments of `parent` alone, before anything changes. */
function checkParentArgs(args: UpdateMarkingArgs): void {
  if (args.slot !== undefined && (args.parent === undefined || args.parent === null)) {
    refuse('`slot` only applies with `parent` (the marking whose slot holds this one)');
  }
  if (args.parent !== undefined && args.container !== undefined) {
    refuse(
      "`parent` and `container` are two ways to change the space: with `parent` the marking goes to the parent's space (and `rect` is its place there); with `parent: null` it stays where it is",
    );
  }
}

/** `anchor`: sets the anchor (`null` removes it). */
function applyAnchor(
  ctx: MarkingContext,
  p: Project,
  id: string,
  anchorArgs: AnchorArgs | null,
  changes: string[],
): Project {
  const anchor = anchorArgs === null ? null : resolveAnchor(ctx.refs, anchorArgs);
  const project = setMarkingAnchor(p, id, anchor);
  changes.push(
    anchor === null
      ? 'remove the anchor'
      : `anchor to "${ctx.refs.markingLabel(project, anchor.to)}"`,
  );
  return project;
}

/**
 * `update_marking`: name, source, move, floating, decorative, parent (or container) and rectangle, anchor, lock and review of one
 * marking, in that order. Returns the project and what changed (the caller writes the step's description).
 */
export function updateBatchMarking(
  ctx: MarkingContext,
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
): {
  readonly project: Project;
  readonly changes: string[];
  readonly notes: string[];
} {
  checkParentArgs(args);
  const label = ctx.refs.markingLabel(p, id);
  const changes: string[] = [];
  const notes: string[] = [];
  const asked = materializedRectArgs(ctx, p, id, args, notes);
  let project = applyFlags(p, id, asked, changes, 'before');
  // Turning the flag off goes first (a decorative marking cannot become floating); turning it on goes
  // after `floating: false` (a floating one cannot become decorative).
  if (asked.decorative === false) {
    project = applyDecorative(ctx, project, id, false, changes);
  }
  project = applyMoves(ctx, project, id, asked, changes);
  if (asked.decorative === true) {
    project = applyDecorative(ctx, project, id, true, changes);
  }
  if (asked.parent !== undefined) {
    project = applyParent(ctx, project, id, asked, changes);
  } else if (asked.container !== undefined) {
    const moved = changeSpace(ctx, project, id, asked, label);
    project = moved.project;
    changes.push(moved.change);
  } else if (asked.rect !== undefined) {
    const resized = changeRect(ctx, project, id, asked.rect, label);
    project = resized.project;
    changes.push(resized.change);
  }
  if (asked.anchor !== undefined) {
    project = applyAnchor(ctx, project, id, asked.anchor, changes);
  }
  project = applyChildLayout(project, id, asked, changes);
  project = applyFlags(project, id, asked, changes, 'after');
  return { project, changes, notes };
}

function withoutRect(args: UpdateMarkingArgs): UpdateMarkingArgs {
  const { rect, ...rest } = args;
  void rect;
  return rest;
}

/**
 * The arguments of `update_marking` for a materialized marking (decision 23 of #3136): `rect` gives only the
 * position, so the size it has stays (a `rect` that asks for another size is noted), and a child of a slot with a
 * layout drops the whole `rect`. The arguments of any other marking are as given.
 */
function materializedRectArgs(
  ctx: MarkingContext,
  p: Project,
  id: string,
  args: UpdateMarkingArgs,
  notes: string[],
): UpdateMarkingArgs {
  const { rect } = args;
  const marking = projectIndex(p).markings.get(id);
  if (rect === undefined || marking === undefined) return args;
  if (markingComponent(p, ctx.catalog, id) === null) return args;
  const rest = withoutRect(args);
  const movesSpace = args.parent !== undefined || args.container !== undefined;
  if (!movesSpace && placedByLayout(p, ctx.catalog, id, ctx.people)) {
    notes.push(ignoredSlotRectNote(rect));
    return rest;
  }
  const kept = marking.rect;
  const note = ignoredSizeNote(p, ctx.catalog, id, rect, kept, ctx.people);
  if (note !== null) notes.push(note);
  // Moved inside its own container the box takes at most the room to the image's far edge (the layout settles the rest).
  const image =
    movesSpace || marking.containerId === null
      ? undefined
      : projectIndex(p).containers.get(marking.containerId);
  return {
    ...rest,
    rect: positionOnly(
      rect,
      kept,
      image,
      componentMinSize(p, ctx.catalog, id, undefined, ctx.people),
    ),
  };
}

// ---------------------------------------------------------------------------
// the settings of a new container

export interface ContainerSettingsArgs {
  readonly drawingMode?: Parameters<typeof setContainerDrawingMode>[2] | null | undefined;
  readonly direction?: Parameters<typeof setContainerDirection>[2] | null | undefined;
  readonly density?: number | null | undefined;
}

/** The drawing mode, direction and density `add_container` may carry (`null` or absent leave the default), in this order. */
export function applyContainerSettings(
  p: Project,
  id: string,
  args: ContainerSettingsArgs,
): { readonly project: Project; readonly changes: string[] } {
  let project = p;
  const changes: string[] = [];
  if (args.drawingMode != null && Object.keys(args.drawingMode).length > 0) {
    project = setContainerDrawingMode(project, id, args.drawingMode);
    changes.push(`drawing mode ${quotedLabel(drawingModeText(args.drawingMode))}`);
  }
  if (args.direction != null) {
    project = setContainerDirection(project, id, args.direction);
    changes.push(`direction ${quotedLabel(args.direction)}`);
  }
  if (args.density != null) {
    project = setContainerDensity(project, id, args.density);
    changes.push(`density ${args.density}x`);
  }
  return { project, changes };
}

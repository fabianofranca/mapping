import * as model from '../model';
import type {
  AnnotationTypeRef,
  ArrowEnd,
  ArrowPoint,
  ArrowSide,
  ArrowStyle,
  ComponentCatalog,
  ComponentDrawings,
  EntryInput,
  JsonValue,
  LabelTexts,
  Marking,
  Perspective,
  Placement,
  PlatformRepoInput,
  Project,
  ReadingDirection,
  Rect,
  Spec,
  SpecRemovalMode,
  TextMeasurer,
} from '../model';
import type { CopyRef, CopySnapshot } from '../model/copySnapshot';
import { ModelError } from '../model/errors';
import { pathText, toPath } from '../model/objectPath';
import { crossProjectNeeds, type CrossProjectNeed } from '../model/crossProjectPaste';
import * as paste from '../model/pasteItems';
import { GEOMETRY_ONLY, PROJECT_WIDE } from './history';
import type { ActionResult, Operation, ProjectStore, StoreErrorCode } from './history';
import * as view from './perspectiveGestures';
import { openPerspectiveIn, type ArrivalInfo } from './perspectives';
import { createIconPackActions } from './iconPackActions';
import { sameProject } from './sameProject';
import { createColumnActions } from './columnActions';
import { createdFromStyle, createStyleActions } from './styleActions';
import { createTagActions } from './tagActions';
import { textMeasurer } from './textMeasure';
import { withViewDrawingMode, type ViewDrawingMode } from './viewDrawingMode';

/** Point in pixels (of the image or of the canvas, depending on the action). */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface ActionDeps {
  readonly newId?: () => string;
  /** Current component catalog (default: empty). It gives the minimum size and the instance drawing. */
  readonly components?: () => ComponentCatalog;
  /** Current text measurer (default: `textMeasurer`'s, which the canvas swaps for the real one). */
  readonly measure?: () => TextMeasurer;
  /** The people's names the drawings use (`session.peopleLookup`, read at the time of use); none = the emails. */
  readonly people?: () => model.PeopleLookup | undefined;
  /**
   * The open perspective (`null` = Main; without this function, always Main). With one
   * open, the canvas calls the actions with view coordinates and they become what actually changes
   * (`perspectiveGestures.ts`): dragging a root changes only its position in the perspective, and
   * the "Main only" commands refuse with `principal-only`.
   */
  readonly perspective?: () => string | null;
  /** Called with the arrivals in Main of an operation that created roots in a perspective. */
  readonly onArrival?: (infos: readonly ArrivalInfo[]) => void;
  /**
   * The open page (stage #883, PG2): what the actions create lands on it (containers and canvas
   * markings). Without this function, the first page, as before pages.
   */
  readonly page?: () => string;
  /** Called with the destination page when `moveRootsToPage` moved roots (the session tells the interface). */
  readonly onMoved?: (pageId: string) => void;
}

/**
 * Result of `importFormat` (stage #2035, AF4): what the import created and changed; a store refusal
 * (`read-only`, `reviewing`, `no-project`, `principal-only`, …) or `format-apply`, the first operation
 * of the result that the model's rules refused (the project stays as it was).
 */
export type ImportFormatResult =
  | {
      readonly ok: true;
      readonly value: {
        readonly created: readonly model.AppliedItem[];
        readonly updated: readonly model.AppliedItem[];
      };
    }
  | { readonly ok: false; readonly error: StoreErrorCode }
  | {
      readonly ok: false;
      readonly error: 'format-apply';
      readonly failure: model.FormatApplyError;
    };

/**
 * Result of `newScreenFromPattern` (stage #3658, A4): the ids of the containers created (the main one first), a
 * store refusal (`read-only`, `reviewing`, `no-project`, `principal-only`) or `pattern-screen`, the problems the
 * model returned (the project stays as it was).
 */
export type NewPatternScreenResult =
  | { readonly ok: true; readonly value: { readonly containerIds: readonly string[] } }
  | { readonly ok: false; readonly error: StoreErrorCode }
  | {
      readonly ok: false;
      readonly error: 'pattern-screen';
      readonly problems: readonly model.TreeProblem[];
    };

/** What the caller chooses for a screen from a pattern; the page, the placement and the ids are the store's. */
export type NewPatternScreenArgs = Omit<
  model.PatternScreenArgs,
  'pageId' | 'beside' | 'center'
>;

/**
 * Result of `moveRootsToPage`. A move that would cut arrows or anchors is refused with
 * `page-arrow-crossing` (an arrow crosses) or `page-anchor-crossing` (only anchors do), and both
 * lists (the dialog lists them, with "Go to the arrow" and "Go to the marking").
 */
export type MoveRootsResult =
  | ActionResult
  | {
      readonly ok: false;
      readonly error: 'page-arrow-crossing' | 'page-anchor-crossing';
      readonly arrows: readonly model.PageArrowCrossing[];
      readonly anchors: readonly model.PageAnchorCrossing[];
    };

/**
 * Files of a library package: path relative to the package folder
 * (`components/button.json`) → text (`.json`, `.md`) or bytes (fonts).
 */
export type SpecPackageFiles = ReadonlyMap<string, string | Blob>;

function packageSpecNameIn(spec: Spec, files?: SpecPackageFiles): string | undefined {
  return files === undefined ? undefined : model.packageSpecNameOf(files, spec.id);
}

/**
 * Joint drag in Main: `moveItems` with the offset reduced to the largest that does not overlap
 * a container that does not move (the edges touch; decision 4 of stage #764).
 */
function movedTouching(
  p: Project,
  items: readonly model.ItemRef[],
  dx: number,
  dy: number,
  options: model.SettleOptions,
): Project {
  const limited = model.limitItemsMove(p, items, dx, dy);
  return model.moveItems(p, items, limited.dx, limited.dy, options);
}

/**
 * Requested position to move a container (same scale) in Main, reduced to what touches the
 * container the pointer would cross. Resizing (different scale) goes through as it came.
 */
function touchingPlacement(
  p: Project,
  containerId: string,
  placement: Placement,
): Placement {
  const own = model.projectIndex(p).containers.get(containerId);
  if (!own || own.placement.scale !== placement.scale) return placement;
  const wantedX = placement.x - own.placement.x;
  const wantedY = placement.y - own.placement.y;
  const { dx, dy } = model.limitItemsMove(
    p,
    [{ kind: 'image', id: containerId }],
    wantedX,
    wantedY,
  );
  return dx === wantedX && dy === wantedY
    ? placement
    : { ...placement, x: own.placement.x + dx, y: own.placement.y + dy };
}

/** The `data` of a `page-arrow-crossing` or `page-anchor-crossing` error. */
function crossingOf(e: ModelError): {
  readonly arrows: readonly model.PageArrowCrossing[];
  readonly anchors: readonly model.PageAnchorCrossing[];
} {
  const { arrows, anchors } = e.data ?? {};
  return {
    arrows: Array.isArray(arrows) ? (arrows as readonly model.PageArrowCrossing[]) : [],
    anchors: Array.isArray(anchors)
      ? (anchors as readonly model.PageAnchorCrossing[])
      : [],
  };
}

/**
 * Project actions: every mutation goes through here. Each action applies a pure model
 * operation and creates a history entry. Those that create items
 * return the generated id.
 *
 * Gestures (drag/resize) use `store.beginGesture/updateGesture/commitGesture`
 * with the same operations, to produce a single history entry.
 */
export function createProjectActions(projectStore: ProjectStore, deps: ActionDeps = {}) {
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const catalog = deps.components ?? (() => model.EMPTY_CATALOG);
  /** The page that what is created lands on: the open one (the first when nobody says). */
  const pageOpt = (): { readonly pageId: string } | Record<string, never> => {
    const pageId = deps.page?.();
    return pageId === undefined ? {} : { pageId };
  };
  const measure = deps.measure ?? (() => textMeasurer.peek());
  const people = (): model.PeopleLookup | undefined => deps.people?.();
  /**
   * The nature-change options of the annotation and specialization operations (stage #3087, decision 7): with the
   * catalog and the measurer a marking that becomes materialized stores the slot the geometry gives it.
   */
  const natureOptions = (): model.NatureOptions => ({
    slotOf: model.slotReader(catalog(), measure(), people()),
  });
  /**
   * Did the new component land in free space (decision 5 of #1891)? Only automatic placement counts:
   * a floating type, `near` and `anchorTo` do not look for a spot, so they are always free. The check
   * is `placementIsFree` on the project from before, with the rectangle that was stored.
   */
  const bornInFreeSpace = (
    before: Project,
    after: Project,
    markingId: string,
    anchorTo: string | undefined,
    args: {
      readonly containerId: string | null;
      readonly parentId: string | null;
      readonly specId: string;
      readonly typeId: string;
      readonly near?: model.FloatingNearTarget;
      readonly drawings?: ComponentDrawings;
    },
  ): boolean => {
    const created = after.markings.find((m) => m.id === markingId);
    if (created === undefined || created.floating) return true;
    if (anchorTo !== undefined || args.near !== undefined) return true;
    return model.placementIsFree(
      before,
      catalog(),
      {
        containerId: args.containerId,
        parentId: args.parentId,
        specId: args.specId,
        typeId: args.typeId,
        rect: created.rect,
        ...(args.containerId === null && created.pageId !== null
          ? { pageId: created.pageId }
          : {}),
        ...(args.drawings === undefined ? {} : { drawings: args.drawings }),
      },
      measure(),
      people(),
    );
  };
  /** A perspectiva aberta em `p` (`null` = a Principal). */
  const viewFor = (p: Project): Perspective | null =>
    openPerspectiveIn(p, deps.perspective?.() ?? null);
  /** One endpoint of an arrow moved (to a marking and a side), in the open view or in Full. */
  const withEnd = (
    p: Project,
    arrowId: string,
    end: ArrowEnd,
    markingId: string,
    side: ArrowSide | null,
  ): Project =>
    view.arrowEndpointInView(p, viewFor(p), arrowId, end, markingId, side) ??
    model.setArrowEndpoint(p, arrowId, end, markingId, side);
  /** Returns `principal-only` when the operation is refused outside Main. */
  const guarded = <T>(run: () => ActionResult<T>): ActionResult<T> => {
    try {
      return run();
    } catch (e) {
      if (e instanceof view.PrincipalOnlyError) {
        return { ok: false, error: 'principal-only' };
      }
      throw e;
    }
  };
  /**
   * On while the final operation of a gesture runs on a project with materialized markings (`finishGesture`): the
   * operations ask for no settle, the layout runs, and the settle follows on the laid-out geometry (stage #3136).
   */
  let deferSettle = false;
  /** Set when an operation consulted the settle options while `deferSettle` was on: it is a geometry operation. */
  let deferUsed = false;
  const consultDeferred = (): boolean => {
    if (deferSettle) deferUsed = true;
    return deferSettle;
  };
  /** Component minimum of each marking of `p`: applies when converting the `rect` to another space. */
  const minSizeOf = (p: Project) => (id: string) =>
    model.componentMinSize(p, catalog(), id, undefined, people());
  /**
   * Settle options of the geometry operations that are not a gesture preview. `before` is the
   * earlier project (the one from the start of the gesture): perspectives reconcile with the
   * difference up to it.
   */
  const settleOptions = (p: Project): model.SettleOptions => ({
    settle: !consultDeferred(),
    before: p,
    minSizeOf: minSizeOf(p),
  });
  /**
   * Options of the operations that change the marking's rectangle: the minimum size of the
   * component that draws it (nothing for a plain marking) and the minimum of the others, for the
   * space change.
   */
  const rectOptions = (p: Project, markingId: string): model.RectOptions => {
    const minSize = model.componentMinSize(p, catalog(), markingId, undefined, people());
    const options: model.RectOptions =
      minSize === null
        ? { minSizeOf: minSizeOf(p) }
        : { minSize, minSizeOf: minSizeOf(p), sizeFromLayout: true };
    return consultDeferred() ? { ...options, settle: false } : options;
  };
  /** Snap options: the usual settle and the `anchor` defaults that the component declares. */
  const snapOptions = (p: Project): model.SnapToAnchorOptions => ({
    ...settleOptions(p),
    defaults: model.markingAnchorDefaults(p, catalog()),
  });
  /**
   * A resize of the marking to `rect` (stage #3136, decision 19). A marking that draws a component is resized by
   * editing the number field its `sizing` reads, within the floors (`resizeByField`): its rectangle is not what is
   * stored, the layout is, so nothing else applies (not the minimum clamp). One with no field axis is not resized
   * (it has no handles); an observation marking changes its rectangle, as before.
   */
  const resized = (
    p: Project,
    markingId: string,
    rect: Rect,
    options: model.RectOptions,
  ): Project =>
    model.markingComponent(p, catalog(), markingId) !== null
      ? model.resizeByField(p, catalog(), markingId, rect, options, people())
      : model.setMarkingRect(p, markingId, rect, options);
  /**
   * The resize of `setMarkingRect` in Main: by field when the store lays out (the layout would put a stored size back,
   * dropping it silently), as the perspectives do; without the layout, the rectangle as it comes.
   */
  const mainResized = projectStore.laysOut ? resized : model.setMarkingRect;
  /**
   * The fine adjustment of a rectangle field (Details). A marking that draws a component takes its Width and Height as
   * the number field the axis reads (clamped to the floors); an axis with no field changes nothing (Details shows it
   * read-only). X and Y move the marking like any other.
   */
  const adjusted = (
    p: Project,
    markingId: string,
    field: keyof Rect,
    value: number,
  ): Project => {
    const options = rectOptions(p, markingId);
    const marking = model.projectIndex(p).markings.get(markingId);
    if (marking === undefined || model.markingComponent(p, catalog(), markingId) === null)
      return model.adjustMarkingRect(p, markingId, field, value, options);
    if (field === 'x' || field === 'y')
      return model.adjustOrigin(p, markingId, field, value, options);
    if (!Number.isInteger(value)) model.fail('rect-not-integer');
    return model.resizeByField(
      p,
      catalog(),
      markingId,
      { ...marking.rect, [field]: value },
      options,
      people(),
    );
  };
  /**
   * The final move of a marking with the drop target of its drag (stage #3087, decision 12). With a target (or
   * `null`: loose) the marking first leaves its stored parent, moves as a loose one (the geometry decides its space,
   * the container snap included) and then enters the target where it was dropped: the target, not the geometry, is
   * what decides the parent. Without one (`undefined`) it is the plain move, which keeps the stored parent.
   */
  const movedAndParented = (
    base: Project,
    markingId: string,
    x: number,
    y: number,
    parent: model.ParentTarget | null | undefined,
  ): Project => {
    if (parent === undefined) {
      return model.moveMarking(base, markingId, x, y, rectOptions(base, markingId));
    }
    const options = settleOptions(base);
    const loose = model.setMarkingParent(
      base,
      catalog(),
      measure(),
      markingId,
      null,
      options,
      people(),
    );
    const moved = model.moveMarking(
      loose,
      markingId,
      x,
      y,
      rectOptions(loose, markingId),
    );
    return parent === null
      ? moved
      : model.setMarkingParent(
          moved,
          catalog(),
          measure(),
          markingId,
          parent,
          options,
          people(),
        );
  };
  /**
   * The store the actions write to: with the layout hook installed, `apply` runs each operation with the settle deferred past the layout
   * (`settledAfterLayout`), so a `fill` marking moved by an arrow key or the Details panel takes its new width
   * before the containment is decided, as a gesture's final operation does.
   */
  const store: ProjectStore = projectStore.laysOut
    ? Object.create(projectStore, {
        apply: {
          value: (op: Operation, options?: Parameters<ProjectStore['apply']>[1]) =>
            projectStore.apply((p) => settledAfterLayout(p, p, op), options),
        },
      })
    : projectStore;
  /**
   * Final operation of a gesture: repeats the operation with the final values and `settle: true` on
   * the project from the start of the gesture (`updateGesture` always starts from it). The final
   * one can never fail: if it did, `commitGesture` would record the preview without settling; so it
   * settles the last valid preview. `op` receives the starting project and the last preview.
   */
  const finishGesture = (op: (base: Project, last: Project) => Project): ActionResult => {
    const last = store.project.peek();
    if (!last) return { ok: false, error: 'no-project' };
    const result = store.updateGesture((base) => settledAfterLayout(base, last, op), {
      final: true,
      recordEdits: false,
    });
    if (result.ok) return result;
    store.updateGesture((base) => model.settleHierarchy(last, settleOptions(base)), {
      final: true,
      recordEdits: false,
    });
    return result;
  };
  /**
   * The final operation with materialized markings around: it runs with no settle, each tree it changed is laid out,
   * and only then the settle decides the spaces and the membership. A `fill` marking moved to the right still has the
   * old width when the operation settles, and that width would take it past the image's edge, out of its container.
   * Without a catalog or a materialized marking it is the operation as it comes.
   */
  const settledAfterLayout = (
    base: Project,
    last: Project,
    op: (base: Project, last: Project) => Project,
  ): Project => {
    const components = catalog();
    if (components.size === 0 || model.materializedIds(base).size === 0)
      return op(base, last);
    deferSettle = true;
    deferUsed = false;
    let raw: Project;
    try {
      raw = op(base, last);
    } finally {
      deferSettle = false;
    }
    // An operation that never asked for the settle options is not geometry (rename, lock, density…): as it comes.
    if (!deferUsed) return raw;
    const laid = model.layoutAfterOperation(
      base,
      raw,
      components,
      measure(),
      false,
      undefined,
      people(),
    ).project;
    // A root the layout slid back inside its image was dropped outside it (a move to the canvas, to another
    // container): that one is decided by the settle first, as an operation always did.
    if (slidBack(base, raw, laid)) {
      const settled = op(base, last);
      return model.layoutAfterOperation(
        base,
        settled,
        components,
        measure(),
        true,
        undefined,
        people(),
      ).project;
    }
    // `base` is settled (the committed project or the gesture's start): the settle is clipped to what changed.
    const settled = model.settleFrom(base, laid, settleOptions(base));
    // A nudge the layout put back is no change: the same project makes no undo entry.
    return sameProject(base, settled) ? base : settled;
  };
  /** Is `r` (a marking's rectangle) fully inside `b`? */
  const inside = (r: Rect, b: Rect): boolean =>
    r.x >= b.x &&
    r.y >= b.y &&
    r.x + r.width <= b.x + b.width &&
    r.y + r.height <= b.y + b.height;
  /**
   * Did the layout clamp a materialized root that the operation moved? (The image's clamp: the drop was outside it.)
   * A root that the layout repositioned for another reason (an anchor snap) stays where the layout put it.
   */
  const slidBack = (base: Project, raw: Project, laid: Project): boolean => {
    const ids = model.materializedIds(raw);
    const [was, rawAt, now] = [base, raw, laid].map(
      (p) => model.projectIndex(p).markings,
    );
    const clamped = (b: Rect, r: Marking, l: Rect): boolean => {
      const bounds = model.spaceOf(raw, r).bounds;
      const moved = r.rect.x !== b.x || r.rect.y !== b.y;
      return moved && bounds !== null && !inside(r.rect, bounds) && inside(l, bounds);
    };
    return [...ids].some((id) => {
      const [b, r, l] = [was!.get(id)?.rect, rawAt!.get(id), now!.get(id)?.rect];
      const root = r !== undefined && (r.parentId === null || !ids.has(r.parentId));
      return root && b !== undefined && l !== undefined && clamped(b, r, l);
    });
  };

  /**
   * Applies an operation that creates (containers, markings, components). With an open perspective
   * (decision 8): a new canvas marking that is not floating refuses the whole operation
   * (`principal-only`); each new root enters the perspective where it was created and arrives in
   * Main, and the arrivals go to `deps.onArrival`. In Main it is `store.apply`.
   */
  const applyCreating = (op: Operation): ActionResult =>
    guarded(() => {
      const arrivals: ArrivalInfo[] = [];
      const result = store.apply((p) => {
        // The operation may run again (the settle of a root the layout slid back): only its last run arrives.
        arrivals.length = 0;
        const next = op(p);
        const open = viewFor(p);
        if (open === null || next === p) return next;
        const created = view.creationInPerspective(p, next, open.id, catalog(), people());
        arrivals.push(...created.arrivals);
        return created.project;
      });
      if (result.ok && arrivals.length > 0) deps.onArrival?.(arrivals);
      return result;
    });

  /** The slots of a materialized parent as the paste reads them (every slot visible); `null` when it draws no component. */
  const slotsOfParent = (p: Project, parentId: string) => {
    const drawn = model.markingComponent(p, catalog(), parentId);
    return drawn === null
      ? null
      : model.typeSlots(p, drawn.specId, drawn.typeId, drawn.component);
  };
  /** The options of a paste or a duplicate (stage #3249): the settle, the nature of what changes type, and the slots. */
  const pasteOptions = (p: Project): paste.PasteOptions => ({
    ...settleOptions(p),
    ...natureOptions(),
    slotsFor: slotsOfParent,
    slotsOf: (q, parentId) => slotsOfParent(q, parentId)?.map((slot) => slot.id) ?? null,
  });
  /**
   * One creation that returns the new roots: `applyCreating` with the paste's result kept (the operation may run
   * again, so only its last run's roots count). A refusal is the store's error code.
   */
  const createRoots = (
    run: (p: Project) => paste.PasteResult,
  ): ActionResult<readonly CopyRef[]> => {
    let roots: readonly CopyRef[] = [];
    const result = applyCreating((p) => {
      const done = run(p);
      roots = done.roots;
      return done.project;
    });
    return result.ok ? { ok: true, value: roots } : result;
  };

  const create = (op: (id: string) => (p: Project) => Project): ActionResult<string> => {
    const id = newId();
    const result = applyCreating(op(id));
    return result.ok ? { ok: true, value: id } : result;
  };

  return {
    newProject(name: string, now: string, firstPageName?: string): void {
      store.load(
        model.createProject({
          name,
          now,
          ...(firstPageName === undefined ? {} : { firstPage: { name: firstPageName } }),
        }),
      );
    },
    /** Applies an operation that creates roots (see `applyCreating`): the session uses it for those that create containers. */
    applyCreating,
    /**
     * Pastes the copy (stage #3249, decisions 13 and 14): new roots with new ids from the store's generator, placed by
     * `target` and structured by the paste's rules, in one undo entry through `applyCreating`: a perspective takes the
     * new roots like any creation and refuses a new canvas marking that is not floating (`principal-only`). `files`
     * maps each carried container's file to its copy's new name (the session writes them first). Returns the new roots.
     * `foreign` (stage #3869, decision 11): the copy came from another project, so the model refuses what the target
     * lacks and maps the layers, styles and references to the target's.
     */
    pasteItems: (
      snapshot: CopySnapshot,
      target: paste.PasteTarget,
      files: ReadonlyMap<string, string>,
      foreign = false,
    ): ActionResult<readonly CopyRef[]> =>
      createRoots((p) =>
        paste.pasteItems(p, snapshot, target, { newId }, files, {
          ...pasteOptions(p),
          ...(foreign ? { foreign: true } : {}),
        }),
      ),
    /**
     * What the open project lacks to take a copy from another project (decision 11): a dry check that changes nothing,
     * `null` when nothing is missing (or no project is open: the paste itself then refuses).
     */
    pasteNeeds: (snapshot: CopySnapshot): CrossProjectNeed | null => {
      const current = store.project.peek();
      return current === null ? null : crossProjectNeeds(current, snapshot);
    },
    /**
     * The original container files a duplicate of `refs` would copy, in the order the model asks for them (the session
     * copies them before the action). A dry run on the current project that changes nothing: a refusal gives none, and
     * the action itself then refuses the same way.
     */
    filesOfDuplicate: (refs: readonly CopyRef[]): readonly string[] => {
      const current = store.project.peek();
      if (current === null) return [];
      const wanted = new Set<string>();
      let probes = 0;
      const recording: ReadonlyMap<string, string> = Object.assign(
        new Map<string, string>(),
        {
          get: (original: string) => {
            wanted.add(original);
            return original;
          },
        },
      );
      try {
        paste.duplicateItems(
          current,
          refs,
          { newId: () => `probe-${++probes}` },
          recording,
          {
            ...pasteOptions(current),
            settle: false,
          },
        );
      } catch (e) {
        if (!(e instanceof ModelError)) throw e;
        return [];
      }
      return [...wanted];
    },
    /** Duplicates the items beside themselves (decision 12), in one undo entry; returns the new roots. */
    duplicateItems: (
      refs: readonly CopyRef[],
      files: ReadonlyMap<string, string>,
    ): ActionResult<readonly CopyRef[]> =>
      createRoots((p) =>
        paste.duplicateItems(p, refs, { newId }, files, pasteOptions(p)),
      ),
    renameProject: (name: string) => store.apply((p) => model.renameProject(p, name)),
    setContainerMarkingColor: (containerId: string, color: string | null) =>
      store.apply((p) => model.setContainerMarkingColor(p, containerId, color)),
    /** One axis of the project's drawing mode (v24); `null` goes back to the first entry of that axis. One undo entry. */
    setProjectDrawingAxis: (axis: string, entry: string | null) =>
      store.apply((p) => model.setProjectDrawingAxis(p, axis, entry)),
    /** One axis the container pins; `null` goes back to following the project's in that axis. One undo entry. */
    setContainerDrawingAxis: (containerId: string, axis: string, entry: string | null) =>
      store.apply((p) => model.setContainerDrawingAxis(p, containerId, axis, entry)),
    /** Container density (v19); `null` goes back to 1. One undo entry. */
    setContainerDensity: (containerId: string, density: number | null) =>
      store.apply((p) => model.setContainerDensity(p, containerId, density)),
    /** Chosen class of one container class set (v23); `null` removes the set. One undo entry. */
    setContainerClass: (containerId: string, set: string, classId: string | null) =>
      store.apply((p) => model.setContainerClass(p, containerId, set, classId)),
    /** Project reading direction (v20); `null` goes back to `ltr`. One undo entry. */
    setProjectDirection: (direction: ReadingDirection | null) =>
      store.apply((p) => model.setProjectDirection(p, direction)),
    /** Direction the container fixes; `null` goes back to following the project's. One undo entry. */
    setContainerDirection: (containerId: string, direction: ReadingDirection | null) =>
      store.apply((p) => model.setContainerDirection(p, containerId, direction)),
    /**
     * Links two containers as variants of the same screen (v26): a new group, joining one, or merging two.
     * One undo entry. `variant-self` and `variant-already-linked` are refused.
     */
    linkVariant: (containerId: string, otherId: string) =>
      store.apply((p) => model.linkVariant(p, containerId, otherId)),
    /** Takes the container out of its variant group (the last one left alone loses its key too). One undo entry. */
    unlinkVariant: (containerId: string) =>
      store.apply((p) => model.unlinkVariant(p, containerId)),
    renameContainer: (containerId: string, name: string | null) =>
      store.apply((p) => model.renameContainer(p, containerId, name)),

    // Lock (stage 2.5): each call is one history entry, including "lock all".
    setMarkingLocked: (markingId: string, locked: boolean) =>
      store.apply((p) => model.setMarkingLocked(p, markingId, locked)),
    setImageLocked: (containerId: string, locked: boolean) =>
      store.apply((p) => model.setImageLocked(p, containerId, locked)),
    setImageMarkingsLocked: (containerId: string, locked: boolean) =>
      store.apply((p) => model.setImageMarkingsLocked(p, containerId, locked)),

    // Pages (v21, stage #883): the project's, in any perspective. Each action is one undo entry.
    /** Adds a page at the end of the list and returns its id. It does not open it. */
    addPage: (name: string) => create((id) => (p) => model.createPage(p, { id, name })),
    renamePage: (pageId: string, name: string) =>
      store.apply((p) => model.renamePage(p, pageId, name)),
    /** Moves the page to position `toIndex` in the list. */
    movePage: (pageId: string, toIndex: number) =>
      store.apply((p) => model.movePage(p, pageId, toIndex)),
    /**
     * Deletes the page: its content goes to another page (`moveTo`) or goes away with it
     * (`discard`). A single undo entry. The last page is refused (`page-last`).
     */
    deletePage: (pageId: string, how: model.PageDeletion) =>
      store.apply((p) => model.deletePage(p, pageId, how, settleOptions(p))),
    /**
     * Takes the roots to the page, with everything in them (one undo entry). A move that cuts an
     * arrow or an anchor changes nothing and comes back as `page-arrow-crossing` or
     * `page-anchor-crossing`, with both lists.
     */
    moveRootsToPage(rootIds: readonly string[], pageId: string): MoveRootsResult {
      const refused: {
        code: 'page-arrow-crossing' | 'page-anchor-crossing' | null;
        crossing: ReturnType<typeof crossingOf> | null;
      } = { code: null, crossing: null };
      const before = store.committed.peek();
      const result = store.apply((p) => {
        try {
          return model.moveRootsToPage(p, rootIds, pageId, settleOptions(p));
        } catch (e) {
          if (
            e instanceof ModelError &&
            (e.code === 'page-arrow-crossing' || e.code === 'page-anchor-crossing')
          ) {
            refused.code = e.code;
            refused.crossing = crossingOf(e);
          }
          throw e;
        }
      });
      if (!result.ok) {
        const { code, crossing } = refused;
        return code === null || crossing === null
          ? result
          : { ok: false, error: code, ...crossing };
      }
      if (store.committed.peek() !== before) deps.onMoved?.(pageId);
      return result;
    },

    // Camadas
    /** Adds a free layer and its first annotation (no name, no pairs) on the owner; one entry, returns the annotation id. */
    addLayerWithAnnotation: (ownerId: string, name: string, color: string) => {
      const layerId = newId();
      const annotationId = newId();
      const result = applyCreating((p) =>
        model.addLayerWithAnnotation(p, { layerId, name, color, annotationId, ownerId }),
      );
      return result.ok ? { ok: true, value: annotationId } : result;
    },
    renameLayer: (layerId: string, name: string) =>
      store.apply((p) => model.renameLayer(p, layerId, name)),
    setLayerColor: (layerId: string, color: string) =>
      store.apply((p) => model.setLayerColor(p, layerId, color)),
    setLayerIcon: (layerId: string, icon: model.LayerIconRef | null) =>
      store.apply((p) => model.setLayerIcon(p, layerId, icon)),

    // Imagens
    addContainer: (
      file: model.ImageFile,
      center?: { readonly x: number; readonly y: number },
    ) =>
      create(
        (id) => (p) =>
          model.addContainer(p, { ...file, id, center, ...pageOpt() }, settleOptions(p)),
      ),
    setContainerPlacement: (containerId: string, placement: Placement) =>
      guarded(() =>
        store.apply(
          (p) =>
            view.placementInView(
              p,
              viewFor(p),
              containerId,
              placement,
              settleOptions(p),
            ) ?? model.setContainerPlacement(p, containerId, placement, settleOptions(p)),
        ),
      ),
    replaceContainer: (
      containerId: string,
      file: model.ImageFile,
      options?: model.ReplaceContainerOptions,
    ) =>
      store.apply((p) =>
        model.replaceContainer(p, containerId, file, {
          ...options,
          ...settleOptions(p),
          // The replacement stores a density that follows the new width: the minimum is read at it.
          minSizeAt: (id, density) =>
            model.componentMinSize(p, catalog(), id, density, people()),
        }),
      ),
    /** In a perspective, deleting a root is refused (`principal-only`). */
    removeContainer: (containerId: string) =>
      guarded(() =>
        store.apply((p) => {
          view.refuseRootDeletion(p, viewFor(p), [containerId]);
          return model.removeContainer(p, containerId, settleOptions(p));
        }),
      ),
    /**
     * A mirror of the container (of its original, when it is a mirror) on the original's page, to its right with
     * its scale (stage #5513, decision 12). One undo entry; returns the mirror's id.
     */
    createMirror: (originalId: string) =>
      create((id) => (p) => model.createMirror(p, originalId, { id }, settleOptions(p))),
    /** Container without a file: an image without a file, with a size and a background color. */
    addBackgroundContainer: (args: {
      readonly name: string | null;
      readonly width: number;
      readonly height: number;
      readonly background: string;
      readonly center?: Point;
      /** Density (v19); absent or 1 does not write the key. In the same undo entry. */
      readonly density?: number;
      /** Chosen container classes (v23), set id → class id. */
      readonly classes?: Readonly<Record<string, string>>;
    }) => {
      const { density, ...rest } = args;
      return create((id) => (p) => {
        const next = model.addBackgroundContainer(
          p,
          { ...rest, id, ...pageOpt() },
          settleOptions(p),
        );
        return density === undefined || density === 1
          ? next
          : model.setContainerDensity(next, id, density);
      });
    },
    setBackgroundContainer: (
      containerId: string,
      patch: model.BackgroundContainerChanges,
    ) =>
      store.apply((p) =>
        model.setBackgroundContainer(p, containerId, patch, settleOptions(p)),
      ),
    /** Replaces a token background with its resolved `#RRGGBB`, read from the real project (not the review's view). */
    // Freezes the color the swatch shows: the project's mode, or the person's view of it when given.
    useFixedBackgroundColor: (containerId: string, personView?: ViewDrawingMode) =>
      store.apply((p) =>
        model.setBackgroundContainer(
          p,
          containerId,
          {
            background:
              model.containerBackgroundColor(
                personView ? withViewDrawingMode(p, personView) : p,
                containerId,
              ) ?? '#FFFFFF',
          },
          settleOptions(p),
        ),
      ),

    // Gestures: previews without history and a single entry at the end (see `ProjectStore`).
    // Previews run with `settle: false` (membership frozen while the pointer
    // moves); on release, the canvas calls the `finish…` action of the same operation, with the
    // final values (snap and absorption already applied) and `settle: true`, inside the SAME
    // gesture, and only then `commitGesture`: one undo entry with geometry, space and membership.
    beginGesture: () => store.beginGesture(),
    /**
     * Move/resize preview. If it overlaps, it stays at the last valid position. In a
     * perspective, `placement` is OF THE VIEW and moving moves only the root in the perspective.
     */
    previewImagePlacement: (containerId: string, placement: Placement) =>
      guarded(() =>
        store.updateGesture(
          (p) =>
            view.placementInView(p, viewFor(p), containerId, placement, {
              settle: false,
            }) ??
            model.setContainerPlacement(
              p,
              containerId,
              touchingPlacement(p, containerId, placement),
              {
                settle: false,
              },
            ),
        ),
      ),
    /**
     * Final of moving/resizing the container: repeats the operation with the position of the last
     * valid preview and settles (it enters or leaves a canvas marking). Never fails.
     */
    finishImagePlacement: (containerId: string): ActionResult =>
      guarded(() =>
        finishGesture((base, last) => {
          const open = viewFor(base);
          const placement =
            open === null
              ? last.containers.find((c) => c.id === containerId)?.placement
              : view.viewPlacement(last, open.id, containerId);
          return placement === undefined
            ? last
            : (view.placementInView(
                base,
                open,
                containerId,
                placement,
                settleOptions(base),
              ) ??
                model.setContainerPlacement(
                  base,
                  containerId,
                  placement,
                  settleOptions(base),
                ));
        }),
      ),
    /**
     * Move preview of the marking by the offset `dx`, `dy` (integers, in the marking's space).
     * Nothing holds the marking to the container: it can leave it; the new space is decided on
     * release.
     */
    previewMarkingMove: (markingId: string, dx: number, dy: number) =>
      guarded(() =>
        store.updateGesture((p) => {
          const [x, y] = [Math.round(dx), Math.round(dy)];
          return (
            view.markingMoveInView(p, viewFor(p), markingId, x, y) ??
            model.moveMarking(p, markingId, x, y, { settle: false })
          );
        }),
      ),
    /**
     * Final of moving the marking: `dx`, `dy` are the final offset in the marking's source
     * space (the pointer's, plus the snap the canvas computed). It settles the space (converts its
     * `rect` and its descendants', with the components' `minSize`) and the membership.
     * `parent` is the drop target of a single drag of a **materialized** marking (stage #3087, decision 12): a
     * slot or an observation marking, or `null` for released over nothing (loose); absent, the stored parent is
     * not touched (an observation marking, a joint drag). The move and the parent are one project change.
     */
    finishMarkingMove: (
      markingId: string,
      dx: number,
      dy: number,
      parent?: model.ParentTarget | null,
    ): ActionResult =>
      guarded(() =>
        finishGesture((base) => {
          const [x, y] = [Math.round(dx), Math.round(dy)];
          return (
            view.markingMoveInView(base, viewFor(base), markingId, x, y) ??
            movedAndParented(base, markingId, x, y, parent)
          );
        }),
      ),
    /**
     * Sets the parent of a materialized marking (`setMarkingParent`): a slot of another materialized marking, an
     * observation marking, or `null` (loose). One undo entry. An observation marking has no parent to choose.
     */
    setMarkingParent: (markingId: string, target: model.ParentTarget | null) =>
      guarded(() =>
        store.apply((p) =>
          model.setMarkingParent(
            p,
            catalog(),
            measure(),
            markingId,
            target,
            settleOptions(p),
            people(),
          ),
        ),
      ),
    /** Resize preview of the marking. */
    previewMarkingRect: (markingId: string, rect: Rect) =>
      guarded(() =>
        store.updateGesture((p) => {
          const options = { ...rectOptions(p, markingId), settle: false };
          return (
            view.markingRectInView(p, viewFor(p), markingId, rect, options, resized) ??
            resized(p, markingId, rect, options)
          );
        }),
      ),
    /**
     * Final of resizing the marking: `rect` is the final rectangle (with the absorption the canvas
     * computed). It settles the membership: what no longer fits leaves the parent, what now fits
     * enters.
     */
    finishMarkingRect: (markingId: string, rect: Rect): ActionResult =>
      guarded(() =>
        finishGesture((base) => {
          const options = rectOptions(base, markingId);
          return (
            view.markingRectInView(
              base,
              viewFor(base),
              markingId,
              rect,
              options,
              resized,
            ) ?? resized(base, markingId, rect, options)
          );
        }),
      ),
    /**
     * Preview of the joint drag: all items by the offset `dx`, `dy` in canvas units, each in its
     * own space (`moveItems`). All or nothing: if some item cannot go (container overlapping one
     * that does not move, marking leaving the container, locked item), the whole preview stays at
     * the last valid position.
     */
    previewItemsMove: (items: readonly model.ItemRef[], dx: number, dy: number) =>
      guarded(() =>
        store.updateGesture(
          (p) =>
            view.itemsMoveInView(p, viewFor(p), items, { dx, dy }, 'move', {
              settle: false,
            }) ?? movedTouching(p, items, dx, dy, { settle: false }),
        ),
      ),
    /**
     * Final of the joint drag: repeats the operation with the last valid offset (`dx`, `dy`,
     * kept by the canvas) and settles once over the whole result. Never fails.
     */
    finishItemsMove: (
      items: readonly model.ItemRef[],
      dx: number,
      dy: number,
    ): ActionResult =>
      guarded(() =>
        finishGesture(
          (base) =>
            view.itemsMoveInView(
              base,
              viewFor(base),
              items,
              { dx, dy },
              'move',
              settleOptions(base),
            ) ?? movedTouching(base, items, dx, dy, settleOptions(base)),
        ),
      ),
    /**
     * Preview of the arrow-key step (`nudgeItems`): `dx`, `dy` summed since the start of the
     * gesture, each item in its own space. All or nothing, like the joint drag.
     */
    previewItemsNudge: (items: readonly model.ItemRef[], dx: number, dy: number) =>
      guarded(() =>
        store.updateGesture(
          (p) =>
            view.itemsMoveInView(p, viewFor(p), items, { dx, dy }, 'nudge', {
              settle: false,
            }) ?? model.nudgeItems(p, items, dx, dy, { settle: false }),
        ),
      ),
    /** Final of the arrow-key step: repeats the operation with the last valid offset and settles. */
    finishItemsNudge: (
      items: readonly model.ItemRef[],
      dx: number,
      dy: number,
    ): ActionResult =>
      guarded(() =>
        finishGesture(
          (base) =>
            view.itemsMoveInView(
              base,
              viewFor(base),
              items,
              { dx, dy },
              'nudge',
              settleOptions(base),
            ) ?? model.nudgeItems(base, items, dx, dy, settleOptions(base)),
        ),
      ),
    commitGesture: () => store.commitGesture(),
    cancelGesture: () => store.cancelGesture(),

    // Markings
    /**
     * Creates the marking. `containerId` null = canvas marking (`rect` in canvas units);
     * otherwise, `rect` in container pixels. The space and the parent come from the settle (a
     * canvas marking that fits entirely inside a container becomes the container's).
     */
    createMarking: (containerId: string | null, rect: Rect, name?: string | null) =>
      create(
        (id) => (p) =>
          model.createMarking(
            p,
            { id, containerId, rect, name, ...(containerId === null ? pageOpt() : {}) },
            rectOptions(p, id),
          ),
      ),
    renameMarking: (markingId: string, name: string | null) =>
      store.apply((p) => model.renameMarking(p, markingId, name)),
    setMarkingRect: (markingId: string, rect: Rect) =>
      guarded(() =>
        store.apply(
          (p) =>
            view.markingRectInView(
              p,
              viewFor(p),
              markingId,
              rect,
              rectOptions(p, markingId),
              resized,
            ) ?? mainResized(p, markingId, rect, rectOptions(p, markingId)),
          GEOMETRY_ONLY,
        ),
      ),
    /** Fine adjustment from the panel: the value is limited by the rules (see `adjustMarkingRect`). */
    adjustMarkingRect: (markingId: string, field: keyof Rect, value: number) =>
      guarded(() =>
        store.apply(
          (p) =>
            view.markingAdjustInView(
              p,
              viewFor(p),
              markingId,
              field,
              value,
              rectOptions(p, markingId),
              adjusted,
            ) ?? adjusted(p, markingId, field, value),
          GEOMETRY_ONLY,
        ),
      ),
    moveMarking: (markingId: string, dx: number, dy: number) =>
      guarded(() =>
        store.apply(
          (p) =>
            view.markingMoveInView(p, viewFor(p), markingId, dx, dy) ??
            model.moveMarking(p, markingId, dx, dy, rectOptions(p, markingId)),
        ),
      ),
    /**
     * Turns the floating marking on or off (a comment over the canvas, outside membership).
     * Turning it on removes it from the container and takes it to the canvas, converted; turning it
     * off returns it to the container that contains it entirely, if any. It is geometry: the lock
     * prevents it both ways.
     */
    setMarkingFloating: (markingId: string, floating: boolean) =>
      store.apply((p) =>
        model.setMarkingFloating(p, markingId, floating, rectOptions(p, markingId)),
      ),
    /**
     * Turns the decorative flag on or off: a decorative marking is a child by geometry like any
     * marking and never a parent (turning it on releases its children). It is geometry: the lock
     * prevents it both ways, and a floating marking cannot be decorative.
     */
    setMarkingDecorative: (markingId: string, decorative: boolean) =>
      store.apply((p) =>
        model.setMarkingDecorative(p, markingId, decorative, rectOptions(p, markingId)),
      ),
    /**
     * The marking's own `align`, `justify`, `weight` and `span` in its parent's slot (stage #5491, decision 19; `null`
     * clears a key). Main only in a perspective. Not geometry (a lock does not stop it). One undo entry, none when
     * nothing changes.
     */
    setChildLayout: (markingId: string, patch: model.ChildLayoutPatch) =>
      guarded(() =>
        store.apply((p) => {
          view.requirePrincipal(viewFor(p));
          return model.setChildLayout(p, markingId, patch);
        }),
      ),
    confirmMarkingReview: (markingId: string) =>
      store.apply((p) => model.confirmMarkingReview(p, markingId)),
    removeMarking: (markingId: string) =>
      guarded(() =>
        store.apply((p) => {
          view.refuseRootDeletion(p, viewFor(p), [markingId]);
          return model.removeMarking(p, markingId, settleOptions(p));
        }),
      ),
    /** Position among the siblings (0 = underneath). Not geometry: the lock does not prevent it. */
    reorderMarking: (markingId: string, index: number) =>
      store.apply((p) => model.reorderMarking(p, markingId, index)),
    /**
     * Writes (or, with `null`, removes) the marking's anchor (v20, decision 9). Moves nothing (the
     * snap is `snapToAnchor`) and is not geometry: the lock does not prevent it. One undo entry.
     */
    setMarkingAnchor: (markingId: string, anchor: model.MarkingAnchor | null) =>
      store.apply((p) => model.setMarkingAnchor(p, markingId, anchor)),
    /**
     * "Snap to anchor": puts the anchored marking next to the anchor (effective side, alignment and
     * offset, the defaults coming from the component) and carries its children and the markings
     * anchored to it. Returns the warnings (went past the container). With no change, there is no
     * undo entry.
     */
    snapToAnchor: (markingId: string): ActionResult<readonly model.ModelMessage[]> => {
      let warnings: readonly model.ModelMessage[] = [];
      const result = guarded(() =>
        store.apply((p) => {
          view.requirePrincipal(viewFor(p));
          const snapped = model.snapToAnchor(p, markingId, snapOptions(p));
          warnings = snapped.warnings;
          return snapped.project;
        }),
      );
      return result.ok ? { ok: true, value: warnings } : result;
    },

    // Arrows (ME4, decision 14): each action is one undo entry. The route and the tip also
    // have a gesture preview (`preview…`, inside `beginGesture`/`commitGesture`): a gesture of
    // dragging a point or a tip is a single entry. An arrow has no membership: no settle.
    /** Links two markings; returns the arrow id. The route starts as the default (`points` empty). */
    addArrow: (
      from: string,
      to: string,
      options: Omit<model.NewArrowArgs, 'id' | 'from' | 'to'> = {},
    ) => create((id) => (p) => model.createArrow(p, { ...options, id, from, to })),
    /** Deletes the arrow and its annotations. */
    removeArrow: (arrowId: string) => store.apply((p) => model.removeArrow(p, arrowId)),
    /** Changes the marking of a tip and/or the side (`null` = automatic). */
    setArrowEndpoint: (
      arrowId: string,
      end: ArrowEnd,
      markingId: string,
      side: ArrowSide | null,
    ) =>
      store.apply(
        (p) =>
          view.arrowEndpointInView(p, viewFor(p), arrowId, end, markingId, side) ??
          model.setArrowEndpoint(p, arrowId, end, markingId, side),
      ),
    /** Waypoints (in the tips' space, `arrowPointsSpace`); `[]` goes back to the default route. */
    setArrowRoute: (arrowId: string, points: readonly ArrowPoint[]) =>
      store.apply(
        (p) =>
          view.arrowRouteInView(p, viewFor(p), arrowId, points) ??
          model.setArrowRoute(p, arrowId, points),
      ),
    setArrowStyle: (arrowId: string, style: ArrowStyle) =>
      store.apply(
        (p) =>
          view.arrowStyleInView(p, viewFor(p), arrowId, style) ??
          model.setArrowStyle(p, arrowId, style),
      ),
    /**
     * "Use Full's layout" (stage #2798, decision 7): the open perspective stops having its own layout of the
     * arrow. One undo entry; with no own layout, or in Full, nothing changes; `locked` with the arrow locked.
     */
    useFullArrowLayout: (arrowId: string) =>
      store.apply((p) => view.useFullLayoutInView(p, viewFor(p), arrowId) ?? p),
    setArrowName: (arrowId: string, name: string | null) =>
      store.apply((p) => model.setArrowName(p, arrowId, name)),
    setArrowLocked: (arrowId: string, locked: boolean) =>
      store.apply((p) => model.setArrowLocked(p, arrowId, locked)),
    /** Preview of the waypoint drag gesture; if it fails, it stays at the last valid preview. */
    previewArrowRoute: (
      arrowId: string,
      points: readonly ArrowPoint[],
      sides?: { readonly from: ArrowSide | null; readonly to: ArrowSide | null },
    ) =>
      // One operation: every preview runs from the gesture's base, so the sides and the points
      // of a route around the screens go together or the last call drops the others.
      store.updateGesture((p) => {
        const arrow = sides ? model.projectIndex(p).arrows.get(arrowId) : undefined;
        const withSides =
          sides && arrow
            ? withEnd(
                withEnd(p, arrowId, 'from', arrow.from, sides.from),
                arrowId,
                'to',
                arrow.to,
                sides.to,
              )
            : p;
        return (
          view.arrowRouteInView(withSides, viewFor(withSides), arrowId, points) ??
          model.setArrowRoute(withSides, arrowId, points)
        );
      }),
    /** Preview of the gesture of dragging a tip to another marking or another side. */
    previewArrowEndpoint: (
      arrowId: string,
      end: ArrowEnd,
      markingId: string,
      side: ArrowSide | null,
    ) =>
      store.updateGesture(
        (p) =>
          view.arrowEndpointInView(p, viewFor(p), arrowId, end, markingId, side) ??
          model.setArrowEndpoint(p, arrowId, end, markingId, side),
      ),

    // Multiple selection (ME2): the whole selection in one operation, one undo entry.
    /** Deletes the items (markings with what they cover, containers with the markings). */
    removeItems: (items: readonly model.ItemRef[]) =>
      guarded(() =>
        store.apply((p) => {
          const ids = items.filter((i) => i.kind !== 'arrow').map((i) => i.id);
          view.refuseRootDeletion(p, viewFor(p), ids);
          return model.removeItems(p, items, settleOptions(p));
        }),
      ),
    /** Locks or unlocks all the items. */
    setItemsLocked: (items: readonly model.ItemRef[], locked: boolean) =>
      store.apply((p) => model.setItemsLocked(p, items, locked)),

    /** Creates the parent marking that wraps the selection; returns its id (one undo entry). */
    wrapItems: (items: readonly model.ItemRef[]) =>
      create((id) => (p) => model.wrapItems(p, { id, items }, settleOptions(p))),

    // Components (Library stage, B3): each action is one undo entry.
    /**
     * Creates the marking and the typed annotation that draws it; returns the marking id and
     * whether it was born in free space (`free`, decision 5 of #1891): `false` only with automatic
     * placement (no `near`, `anchorTo` or floating type) that found no spot, so the app warns.
     */
    addComponent: (args: {
      /** Instance container; `null` = the canvas (`center` in canvas units). */
      readonly containerId: string | null;
      readonly parentId: string | null;
      /** The parent's slot (`slotKey`) the instance goes to; absent, the first one that takes its type. */
      readonly slot?: string;
      readonly specId: string;
      readonly typeId: string;
      readonly center?: Point;
      /** Floating type only: near this target (`placeFloatingNear`), instead of `center`. */
      readonly near?: model.FloatingNearTarget;
      /**
       * Born anchored to this marking (of the same space) and already snapped, with the `anchor`
       * defaults that the component declares at the root (R4, decision 13); applies instead of
       * `center`.
       */
      readonly anchorTo?: string;
      /**
       * The app's drawings (`derived.drawingsOf`): with them the slot of each child comes from the
       * cache (decision 7 of #1080); without them the placement instantiates the probe (the same result).
       */
      readonly drawings?: ComponentDrawings;
      /** Id of a style of the type (v30): the instance is created using it (decision 16 of #4147). */
      readonly style?: string;
    }): ActionResult<{ readonly markingId: string; readonly free: boolean }> => {
      const markingId = newId();
      const annotationId = newId();
      const { anchorTo, style, ...rest } = args;
      let free = true;
      const current = store.project.peek();
      const creationValues = (ref: { specId: string; typeId: string }) =>
        current === null ? undefined : model.creationAnchorValues(current, ref);
      const defaults =
        anchorTo === undefined
          ? undefined
          : model.typeAnchorDefaults(
              catalog(),
              args.specId,
              args.typeId,
              creationValues(args),
            );
      const result = applyCreating((p) => {
        const next = model.addComponentMarking(
          p,
          catalog(),
          {
            ...rest,
            markingId,
            annotationId,
            // A canvas instance with no target to derive the page from goes to the open page.
            ...(args.containerId === null &&
            args.parentId === null &&
            anchorTo === undefined &&
            args.near === undefined
              ? pageOpt()
              : {}),
            ...(anchorTo === undefined ? {} : { anchor: { to: anchorTo } }),
            ...(defaults === undefined ? {} : { anchorDefaults: defaults }),
          },
          measure(),
          people(),
        );
        free = bornInFreeSpace(p, next, markingId, anchorTo, args);
        return style === undefined
          ? next
          : createdFromStyle(next, annotationId, style, newId);
      });
      return result.ok ? { ok: true, value: { markingId, free } } : result;
    },
    /**
     * Fit to materialization (stage #3136, decision 20): lays out the tree of each marking (writing the empty `$field`
     * values, decision 15), so that its rectangles are the size its materialization gives. Returns the layout's
     * warnings. Main only in a perspective. A lock does not stop it (decision 18). One undo entry, and none when the
     * trees already are what their materialization gives.
     */
    fitToMaterialization: (
      markingIds: readonly string[],
    ): ActionResult<readonly model.ModelMessage[]> => {
      let warnings: readonly model.ModelMessage[] = [];
      const result = guarded(() =>
        store.apply((p) => {
          view.requirePrincipal(viewFor(p));
          const fitted = model.fitToMaterialization(
            p,
            catalog(),
            markingIds,
            measure(),
            settleOptions(p),
            people(),
          );
          warnings = fitted.warnings;
          return fitted.project;
        }),
      );
      return result.ok ? { ok: true, value: warnings } : result;
    },

    // Annotations and pairs
    addAnnotation: (
      markingId: string,
      layerId: string,
      name?: string | null,
      entries?: readonly EntryInput[],
    ) =>
      create(
        (id) => (p) =>
          model.addAnnotation(p, {
            id,
            markingId,
            layerId,
            name,
            entries: entries?.map((e) => ({ ...e, id: e.id ?? newId() })),
          }),
      ),
    renameAnnotation: (annotationId: string, name: string | null) =>
      store.apply((p) => model.renameAnnotation(p, annotationId, name)),
    removeAnnotation: (annotationId: string) =>
      store.apply((p) => model.removeAnnotation(p, annotationId, natureOptions())),
    setAnnotationParent: (annotationId: string, ownerId: string | null) =>
      store.apply((p) => model.setAnnotationParent(p, annotationId, ownerId)),
    setAnnotationRole: (annotationId: string, role: string | null) =>
      store.apply((p) => model.setAnnotationRole(p, annotationId, role)),
    setEntries: (annotationId: string, entries: readonly EntryInput[]) =>
      store.apply((p) =>
        model.setEntries(
          p,
          annotationId,
          entries.map((e) => ({ ...e, id: e.id ?? newId() })),
        ),
      ),
    addEntry: (annotationId: string, entry: { key: string; value: string }) =>
      create((id) => (p) => model.addEntry(p, annotationId, { ...entry, id })),
    updateEntry: (
      annotationId: string,
      entryId: string,
      entry: { key: string; value: string },
    ) => store.apply((p) => model.updateEntry(p, annotationId, entryId, entry)),
    removeEntry: (annotationId: string, entryId: string) =>
      store.apply((p) => model.removeEntry(p, annotationId, entryId)),
    moveEntry: (annotationId: string, entryId: string, to: number) =>
      store.apply((p) => model.moveEntry(p, annotationId, entryId, to)),

    // Specializations (docs/ARCHITECTURE.md, "Specializations in the project and typed
    // annotations"): each operation is one history entry.
    // `packageFiles`: the library package. The store only uses the NAME of the specialization
    // file inside it; the bytes belong to the session (it writes to `specs/<id>/`), never to the store.
    applySpecialization: (spec: Spec, packageFiles?: SpecPackageFiles) =>
      store.apply(
        (p) =>
          model.applySpecialization(p, spec, {
            newId,
            packageSpecName: packageSpecNameIn(spec, packageFiles),
          }),
        PROJECT_WIDE,
      ),
    updateSpecialization: (
      spec: Spec,
      texts?: LabelTexts,
      packageFiles?: SpecPackageFiles,
      renameFrom?: string,
    ) =>
      store.apply(
        (p) =>
          model.updateSpecialization(p, spec, {
            newId,
            texts,
            packageSpecName: packageSpecNameIn(spec, packageFiles),
            ...(renameFrom === undefined ? {} : { renameFrom }),
            ...natureOptions(),
          }),
        PROJECT_WIDE,
      ),
    removeSpecialization: (specId: string, mode: SpecRemovalMode, texts?: LabelTexts) =>
      store.apply(
        (p) =>
          model.removeSpecialization(p, specId, mode, {
            newId,
            texts,
            ...natureOptions(),
          }),
        PROJECT_WIDE,
      ),

    /**
     * Import from a format (stage #2035, AF4, decisions 4 and 12): applies the plugin's result, already
     * checked by `checkFormatResult`, to the current project in one commit: one undo entry for the whole
     * import. `input` is the projection the plugin read (the result's references are its). The plugin is
     * not run again. All or nothing: a result that a rule refuses changes nothing. Refused while the
     * project is read-only or in review, and with an "Only me" perspective open (what it creates lands in
     * Main).
     */
    importFormat: (
      input: Pick<model.FormatInput, 'project'>,
      result: model.FormatResult,
    ): ImportFormatResult => {
      const current = store.project.peek();
      if (!current) return { ok: false, error: 'no-project' };
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      if (store.reviewing.peek()) return { ok: false, error: 'reviewing' };
      if (viewFor(current) !== null) return { ok: false, error: 'principal-only' };
      const outcome = model.applyFormatResult(current, result, {
        input,
        catalog: catalog(),
        measure: measure(),
        people: people(),
        page: deps.page?.(),
      });
      if (!outcome.ok)
        return { ok: false, error: 'format-apply', failure: outcome.error };
      const applied = store.apply(() => outcome.project);
      if (!applied.ok) return applied;
      return { ok: true, value: { created: outcome.created, updated: outcome.updated } };
    },

    /**
     * "New screen" from a Catalog pattern (stage #3658, A4, decision 20): `createPatternScreen` on the open page, to
     * the right of the rightmost container, inside one `store.apply`: one undo entry removes the screen, its states
     * and their trees. All or nothing: the model's problems come back and nothing changes. Refused as `importFormat`
     * is (read-only, in review, an "Only me" perspective open).
     */
    newScreenFromPattern: (args: NewPatternScreenArgs): NewPatternScreenResult => {
      const current = store.project.peek();
      if (!current) return { ok: false, error: 'no-project' };
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      if (store.reviewing.peek()) return { ok: false, error: 'reviewing' };
      if (viewFor(current) !== null) return { ok: false, error: 'principal-only' };
      const outcome = model.createPatternScreen(
        current,
        { ...args, ...pageOpt() },
        { catalog: catalog(), measure: measure(), newId, people: people() },
      );
      if (!outcome.ok)
        return { ok: false, error: 'pattern-screen', problems: outcome.problems };
      const applied = store.apply(() => outcome.project);
      if (!applied.ok) return applied;
      return { ok: true, value: { containerIds: outcome.containerIds } };
    },

    // Typed annotations
    addTypedAnnotation: (
      markingId: string,
      layerId: string,
      type: AnnotationTypeRef,
      parentAnnotationId?: string | null,
      parentRole?: string | null,
      /** Id of a style of the type: the annotation is created using it (decision 16 of #4147). */
      style?: string,
    ) =>
      create(
        (id) => (p) =>
          model.addTypedAnnotation(
            p,
            {
              id,
              markingId,
              layerId,
              type,
              parentAnnotationId,
              parentRole,
              ...(style === undefined ? {} : { style, newRowId: newId }),
            },
            natureOptions(),
          ),
      ),
    /**
     * One field's value, one undo entry (decision 26 of #4557). `path` is a key or, through objects, a list of keys
     * (`['variant', 'url']`) or its dotted text (`variant.url`); a top-level key behaves as it always did.
     */
    setFieldValue: (
      annotationId: string,
      path: string | readonly string[],
      value: JsonValue,
    ) => store.apply((p) => model.setFieldValue(p, annotationId, path, value)),
    setFieldValues: (annotationId: string, values: Readonly<Record<string, JsonValue>>) =>
      store.apply((p) => model.setFieldValues(p, annotationId, values)),
    /** Adds a row to the field's own table, or, with `parent`, to a nested table of the field's tree (one undo entry). */
    addTableRow: (annotationId: string, key: string, parent?: model.RowParent) =>
      create((rowId) => (p) => model.addTableRow(p, annotationId, key, rowId, parent)),
    /**
     * One cell of a row, one undo entry. `column` is a column key or, through an object cell, its path (a dotted text or a
     * list of keys: `price.amount`; stage #4557, decision 28).
     */
    setTableCell: (
      annotationId: string,
      key: string,
      rowId: string,
      column: string | readonly string[],
      value: JsonValue,
    ) =>
      store.apply((p) =>
        model.setTableCell(p, annotationId, key, rowId, pathText(toPath(column)), value),
      ),
    setTableCells: (
      annotationId: string,
      key: string,
      rowId: string,
      cells: Readonly<Record<string, JsonValue>>,
    ) => store.apply((p) => model.setTableCells(p, annotationId, key, rowId, cells)),
    removeTableRow: (annotationId: string, key: string, rowId: string) =>
      store.apply((p) => model.removeTableRow(p, annotationId, key, rowId)),
    moveTableRow: (annotationId: string, key: string, rowId: string, toIndex: number) =>
      store.apply((p) => model.moveTableRow(p, annotationId, key, rowId, toIndex)),
    convertAnnotationToFree: (annotationId: string, texts?: LabelTexts) =>
      store.apply((p) =>
        model.convertAnnotationToFree(p, annotationId, {
          newId,
          texts,
          ...natureOptions(),
        }),
      ),

    // Type styles (stage #4147, TS7): apply, detach and reset, each one history entry.
    ...createStyleActions({ store: projectStore, newId }),
    // Custom columns and section rows (stage #5100, A4): each one history entry.
    ...createColumnActions({ store: projectStore, newId }),
    // Tags (stage #5100, C3): create, assign and unassign, each one history entry.
    ...createTagActions({ store: projectStore, newId }),
    // Icon packs (stage #4147, TS8): create, rename, add and remove icons, delete, each one history entry.
    ...createIconPackActions({ store: projectStore }),

    // Platform repositories (stage 3b): each call is one history entry.
    setPlatformRepo: (platformId: string, repo: PlatformRepoInput) =>
      store.apply((p) => model.setPlatformRepo(p, platformId, repo)),
    removePlatformRepo: (platformId: string) =>
      store.apply((p) => model.removePlatformRepo(p, platformId)),

    // Document repositories (schema v14): each call is one history entry.
    setDocRepo: (docRepoId: string, localPath: string | null) =>
      store.apply((p) => model.setDocRepo(p, docRepoId, { localPath })),
    removeDocRepo: (docRepoId: string) =>
      store.apply((p) => model.removeDocRepo(p, docRepoId)),
  };
}

export type ProjectActions = ReturnType<typeof createProjectActions>;

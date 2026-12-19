import type { CanvasViewState, ViewportStart } from '../canvas/viewState';
import type { CanvasFilter } from '../store/canvasFilter';
import type { ReviewView } from '../store/derived';
import type { PageState } from '../store/pages';
import type { PerspectiveState } from '../store/perspectives';
import type { ReviewState } from '../store/review';
import {
  existingItems,
  peekSelectedItems,
  selectItems,
  type EditorUi,
  type SelectionItem,
} from '../store/ui';
import type { ViewDrawingMode } from '../store/viewDrawingMode';
import type { OpenProject } from './controller';

// What the History view carries from one target to the next (stage #3902, HK1): the page, the
// perspective, the viewport, the selection, the review side, the canvas filter and the drawing mode
// the person sees. The History memory keeps the WANTED state; each view shows what its commit allows (SHOWN) and says what fell
// back. Pure functions plus a registry; nothing here touches the storage or the DOM.

/** An item the person picked by name: the id decides, the name is for the notice. */
export interface NamedRef {
  readonly id: string;
  readonly name: string;
}

/** The carried state (decision 3). */
export interface HistoryViewState {
  readonly page: NamedRef;
  /** `null` is Full. */
  readonly perspective: NamedRef | null;
  /** The viewport and the canvas size it was read at. */
  readonly viewport: ViewportStart;
  /** Every selected item, the primary last. */
  readonly selection: readonly SelectionItem[];
  /** `null` before any comparison. */
  readonly reviewView: ReviewView | null;
  readonly canvasFilter: CanvasFilter;
  /** The drawing mode the person sees (stage #4347, decision 12); a History view never stores it. */
  readonly viewDrawingMode: ViewDrawingMode;
}

/** A piece the commit lacks, so the view fell back (decision 8's notice names it). */
export type MissingPiece =
  | { readonly kind: 'page'; readonly name: string }
  | { readonly kind: 'perspective'; readonly name: string }
  | { readonly kind: 'selection' };

/** What the carry did to a new view. */
export interface ApplyResult {
  /** What the view shows after the carry (the baseline `nextWanted` compares the person's changes to). */
  readonly applied: HistoryViewState;
  readonly missing: readonly MissingPiece[];
  /** The viewport the canvas starts at; `null` fits as usual. */
  readonly start: ViewportStart | null;
}

/** What `captureViewState` reads: the editor's pieces. */
export interface ViewSource {
  readonly page: Pick<PageState, 'id' | 'pages'>;
  readonly perspective: Pick<PerspectiveState, 'id' | 'perspectives'>;
  readonly ui: EditorUi;
  readonly review: Pick<ReviewState, 'proposalId' | 'view'>;
  readonly view: Pick<CanvasViewState, 'viewport' | 'size'>;
  /**
   * The editor is the commit view (stage #4338, HC2, decision 12): its side is always After and is
   * not the person's choice, so it captures no review side.
   */
  readonly commitView?: boolean;
}

/** What `applyViewState` writes to: the same pieces, through their own actions. */
export interface ViewTarget {
  readonly page: Pick<PageState, 'id' | 'pages' | 'open' | 'setProposed'>;
  readonly perspective: Pick<
    PerspectiveState,
    'id' | 'perspectives' | 'open' | 'setProposed'
  >;
  readonly ui: EditorUi;
  readonly review: Pick<ReviewState, 'view' | 'setView' | 'derived'>;
}

export interface ApplyOptions {
  /** The view opens a comparison (two commits), so it has a review and a side. */
  readonly comparison: boolean;
  /**
   * The view is the commit view: it has a review (so its preview is handed over like a
   * comparison's) at After, whatever side was wanted, and reports no side as applied.
   */
  readonly commitView?: boolean;
}

const sameKey = (a: SelectionItem, b: SelectionItem): boolean =>
  a.kind === b.kind && a.id === b.id;

/** Same items, in the same order (the last one is the primary). */
function sameSelection(
  a: readonly SelectionItem[],
  b: readonly SelectionItem[],
): boolean {
  return (
    a.length === b.length && a.every((item, i) => sameKey(item, b[i] as SelectionItem))
  );
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/** Same view by content (a new object with the same entries is not a change). */
function sameView(a: ViewDrawingMode, b: ViewDrawingMode): boolean {
  if (a === b) return true;
  const left = Object.entries(a.mode);
  return (
    a.lastAxis === b.lastAxis &&
    left.length === Object.keys(b.mode).length &&
    left.every(([axis, entry]) => b.mode[axis] === entry)
  );
}

/** Same filter by content (a new object with the same flags is not a change). */
function sameFilter(a: CanvasFilter, b: CanvasFilter): boolean {
  return (
    a === b ||
    (a.containers === b.containers &&
      a.markings === b.markings &&
      a.arrows === b.arrows &&
      a.comments === b.comments &&
      a.notices === b.notices &&
      sameSet(a.hiddenDrawings, b.hiddenDrawings) &&
      sameSet(a.hiddenMarkers, b.hiddenMarkers))
  );
}

const sameId = (a: NamedRef | null, b: NamedRef | null): boolean =>
  (a?.id ?? null) === (b?.id ?? null);

const hasSize = (start: ViewportStart): boolean =>
  start.size.width > 0 && start.size.height > 0;

/** Reads the editor's state. Uses `peek`: it never subscribes the caller. */
export function captureViewState(source: ViewSource): HistoryViewState {
  const perspectiveId = source.perspective.id.peek();
  return {
    page: refOf(source.page.id.peek(), source.page.pages.peek()),
    perspective:
      perspectiveId === null
        ? null
        : refOf(perspectiveId, source.perspective.perspectives.peek()),
    viewport: { viewport: source.view.viewport.peek(), size: source.view.size.peek() },
    selection: peekSelectedItems(source.ui),
    reviewView:
      source.commitView === true || source.review.proposalId.peek() === null
        ? null
        : source.review.view.peek(),
    canvasFilter: source.ui.canvasFilter.peek(),
    viewDrawingMode: source.ui.viewDrawingMode.peek(),
  };
}

/**
 * What the view's review takes from the carry: its preview (a page or perspective only the other
 * side has opens through it) and the wanted side. A comparison takes both; the commit view has a
 * review too, so it takes the preview, but it is always at After and takes no side (HC2, decision 12).
 */
function reviewUse(options: ApplyOptions): { preview: boolean; side: boolean } {
  const commit = options.commitView === true;
  return { preview: options.comparison || commit, side: options.comparison && !commit };
}

/**
 * Applies the wanted state to a new view, in the order of decision 5: perspective, page, review
 * side, filter, selection and the viewport start. What the commit lacks falls back and is named.
 */
export function applyViewState(
  target: ViewTarget,
  wanted: HistoryViewState,
  options: ApplyOptions,
): ApplyResult {
  const { page, perspective, ui, review } = target;
  const { preview, side } = reviewUse(options);
  if (preview) {
    // A page or perspective only B has opens through the review's preview (as `revealReviewItem`).
    const proposed = review.derived.proposedProject.peek();
    page.setProposed(proposed);
    perspective.setProposed(proposed);
  }
  perspective.open(wanted.perspective?.id ?? null);
  page.open(wanted.page.id);
  if (side && wanted.reviewView !== null) review.setView(wanted.reviewView);
  ui.canvasFilter.value = wanted.canvasFilter;
  ui.viewDrawingMode.value = wanted.viewDrawingMode;
  const shown = shownRefs(target);
  const selection = selectWanted(target, wanted);
  const onWanted =
    sameId(shown.page, wanted.page) && sameId(shown.perspective, wanted.perspective);
  const start = onWanted && hasSize(wanted.viewport) ? wanted.viewport : null;
  return {
    applied: {
      page: shown.page,
      perspective: shown.perspective,
      viewport: wanted.viewport,
      selection: selection.items,
      reviewView: side ? review.view.peek() : null,
      canvasFilter: wanted.canvasFilter,
      viewDrawingMode: wanted.viewDrawingMode,
    },
    missing: missingPieces(shown, wanted, selection.missing),
    start,
  };
}

/** What the commit lacks: the wanted page and perspective that did not open, and a cut selection. */
function missingPieces(
  shown: { readonly page: NamedRef; readonly perspective: NamedRef | null },
  wanted: HistoryViewState,
  selectionCut: boolean,
): readonly MissingPiece[] {
  const missing: MissingPiece[] = [];
  if (!sameId(shown.page, wanted.page))
    missing.push({ kind: 'page', name: wanted.page.name });
  if (wanted.perspective !== null && !sameId(shown.perspective, wanted.perspective)) {
    missing.push({ kind: 'perspective', name: wanted.perspective.name });
  }
  if (selectionCut) missing.push({ kind: 'selection' });
  return missing;
}

/** The page and perspective that ended up open, with the names the project gives them. */
function shownRefs(target: ViewTarget): {
  readonly page: NamedRef;
  readonly perspective: NamedRef | null;
} {
  const pageId = target.page.id.peek();
  const perspectiveId = target.perspective.id.peek();
  return {
    page: refOf(pageId, target.page.pages.peek()),
    perspective:
      perspectiveId === null
        ? null
        : refOf(perspectiveId, target.perspective.perspectives.peek()),
  };
}

function refOf(id: string, named: readonly NamedRef[]): NamedRef {
  return { id, name: named.find((n) => n.id === id)?.name ?? id };
}

/** Selects the wanted items the shown project (cut by the open page) still has. */
function selectWanted(
  target: ViewTarget,
  wanted: HistoryViewState,
): { readonly items: readonly SelectionItem[]; readonly missing: boolean } {
  if (wanted.selection.length === 0) return { items: [], missing: false };
  const items = existingItems(
    target.review.derived.shownProject.peek(),
    wanted.selection,
  );
  if (items.length > 0) selectItems(target.ui, items);
  return { items, missing: items.length < wanted.selection.length };
}

/**
 * The next wanted state (decision 4). `applied` is what the view showed when it opened (`null` for
 * the project's own editor) and `current` what it shows now: a piece the person changed becomes the
 * wanted one; one left as applied keeps the wanted one, even after a fallback. The viewport belongs
 * to the wanted page and perspective, so it is taken only from a view that shows them.
 */
export function nextWanted(
  wanted: HistoryViewState | null,
  applied: HistoryViewState | null,
  current: HistoryViewState,
): HistoryViewState {
  if (wanted === null || applied === null) return current;
  const page = keepOr(sameId, wanted.page, applied.page, current.page);
  const perspective = keepOr(
    sameId,
    wanted.perspective,
    applied.perspective,
    current.perspective,
  );
  const showsWanted =
    sameId(current.page, page) && sameId(current.perspective, perspective);
  return {
    page,
    perspective,
    viewport:
      showsWanted && hasSize(current.viewport) ? current.viewport : wanted.viewport,
    selection: keepOr(
      sameSelection,
      wanted.selection,
      applied.selection,
      current.selection,
    ),
    reviewView: keepOr(
      Object.is,
      wanted.reviewView,
      applied.reviewView,
      current.reviewView,
    ),
    canvasFilter: keepOr(
      sameFilter,
      wanted.canvasFilter,
      applied.canvasFilter,
      current.canvasFilter,
    ),
    viewDrawingMode: keepOr(
      sameView,
      wanted.viewDrawingMode,
      applied.viewDrawingMode,
      current.viewDrawingMode,
    ),
  };
}

/** The wanted piece when the view left it as applied; what the person set when it changed. */
function keepOr<T>(same: (a: T, b: T) => boolean, wanted: T, applied: T, current: T): T {
  return same(current, applied) ? wanted : current;
}

// ---------------------------------------------------------------------------
// The view sources: how `openHistoryView` reads the view it replaces

/** The current state of an open project's editor, and what the carry applied when it opened. */
export interface ViewCapture {
  readonly current: HistoryViewState;
  /** What the carry applied when this view opened; `null` for the project's own editor. */
  readonly applied: HistoryViewState | null;
}

export type ViewCaptureFn = () => ViewCapture;

const sources = new WeakMap<OpenProject, ViewCaptureFn>();

/** The editor of `open` registers how to capture its state; the returned function takes it back. */
export function registerViewSource(
  open: OpenProject,
  capture: ViewCaptureFn,
): () => void {
  sources.set(open, capture);
  return () => {
    // An older unregister must not take away a newer registration of the same project.
    if (sources.get(open) === capture) sources.delete(open);
  };
}

/** The capture of the editor open for `open`, or `null` when none is mounted. */
export function viewSourceOf(open: OpenProject): ViewCaptureFn | null {
  return sources.get(open) ?? null;
}

import { createContext, type ComponentChildren } from 'preact';
import { effect, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import { useContext, useEffect, useMemo } from 'preact/hooks';
import type { HistoryInfo, OpenProject } from '../app/controller';
import {
  applyViewState,
  captureViewState,
  type ApplyOptions,
  registerViewSource,
  type ApplyResult,
  type HistoryViewState,
  type MissingPiece,
} from '../app/historyCarry';
import { isCommitView } from '../app/historyView';
import type { CanvasController } from '../canvas/CanvasController';
import type {
  AnnotationTypeRef,
  ComponentCatalog,
  PageAnchorCrossing,
  PageArrowCrossing,
  SpecField,
  Thread,
} from '../model';
import { createCanvasViewState, type CanvasViewState } from '../canvas/viewState';
import { createEditorDerived, type EditorDerived } from '../store/derived';
import { createDesignAudit, type DesignAuditStore } from '../store/designAudit';
import type { DisplayImages } from '../store/displayImages';
import type { ProjectStore } from '../store/history';
import { selectFirstChangedItem } from '../store/historyFirstItem';
import { createSessionMentionInbox, type MentionInbox } from '../store/mentionInbox';
import type { ProjectActions } from '../store/project';
import { createOpenPerspective } from '../store/perspectiveShown';
import { createQuickReview, type QuickReviewState } from '../store/quickReview';
import { createReviewState, type ReviewState } from '../store/review';
import type { ProjectSession } from '../store/session';
import { createEditorUi, hideToast, showToast, type EditorUi } from '../store/ui';
import { t } from '../i18n';
import { attachCanvasFilterPersistence } from '../store/canvasFilter';
import { bindShownPeople } from '../store/peopleLookup';
import type { PeopleStore } from '../store/people';
import type { ScratchProject } from '../store/scratchProject';
import { attachViewDrawingModePersistence } from '../store/viewDrawingMode';

/**
 * The Catalog Playground's scratch (decisions 17, 48 and 50 of #5789): the controls of Details work on a project in
 * memory, with no menu, no "Configure…" and no pending item.
 */
export interface ScratchFlag {
  /** A real project is behind the copy; without one a `ref` has nothing to point at. */
  readonly hasProject: boolean;
  /** A `table` field, or a table inside an object, edited in place. */
  readonly renderTable: (
    field: Extract<SpecField, { type: 'table' }>,
    path: readonly string[],
  ) => ComponentChildren;
}

/** Everything the editor components share, without going through props. */
/**
 * A "Move to page" that cut arrows or anchors (`page-arrow-crossing`, `page-anchor-crossing`): both
 * lists and the roots that were being moved (they tell which end of an anchor stays).
 */
export interface MoveRefusal {
  readonly arrows: readonly PageArrowCrossing[];
  readonly anchors: readonly PageAnchorCrossing[];
  readonly roots: readonly string[];
}

export interface EditorContextValue {
  readonly open: OpenProject;
  readonly session: ProjectSession;
  readonly store: ProjectStore;
  readonly actions: ProjectActions;
  readonly display: DisplayImages<ImageBitmap>;
  readonly ui: EditorUi;
  readonly derived: EditorDerived;
  /**
   * On-demand design audits, memoized (stage #3637, decisions 7, 8 and 10): the review's new findings per changed
   * container and a container's full audit. Nothing runs until a component asks.
   */
  readonly design: DesignAuditStore;
  /** Proposal review (stage 4): open proposal, filters, decisions and its derived state. */
  readonly review: ReviewState;
  /** Quick review on the canvas (stage #1932): the chat proposal shown as a ghost, accept and reject in place. */
  readonly quick: QuickReviewState;
  /** Mounted canvas controller (`CanvasHost` fills it in); `null` outside the editor. */
  readonly canvas: { current: CanvasController | null };
  /** Zoom, cursor and image area, written by the canvas and read by the interface. */
  readonly view: CanvasViewState;
  /**
   * The arrows that refused a "Move to page" (`page-arrow-crossing`); the editor's dialogs show them
   * (`MovePageRefusedDialog`) and clear the signal. Written by the right-click menu and the Details.
   */
  readonly moveRefusal: Signal<MoveRefusal | null>;
  /**
   * A request to open the style configuration window on a type (stage #4147, TS8): the Style row's "Configure styles…"
   * writes it; the editor's dialogs open `SpecConfigWindow` on the type and clear the signal.
   */
  readonly configureStyles: Signal<AnnotationTypeRef | null>;
  /** Stops storing the view mode choice (when closing the editor). */
  readonly stopCanvasFilter: () => void;
  /** Stops handing the project's people to the app's texts (`shownPeople`, when closing the editor). */
  readonly stopShownPeople: () => void;
  /** "Mentions to you" (stage #4149, MN6): the current person's items and what this device has seen of them. */
  readonly mentions: MentionInbox;
  /** Stops storing the drawing mode the person sees (`store/viewDrawingMode.ts`). */
  readonly stopViewDrawingMode: () => void;
  /**
   * What the History carry showed when this view opened (stage #3902): the baseline that tells what
   * the person changed since. `null` for a project's own editor and for a view with no carry.
   */
  readonly applied: HistoryViewState | null;
  /** Set only in the Catalog Playground (`createScratchContextValue`). */
  readonly scratch?: ScratchFlag;
}

/** One full sentence per piece the commit lacks (decision 8). */
function carryNotice(missing: readonly MissingPiece[]): string {
  return missing
    .map((piece) =>
      piece.kind === 'selection'
        ? t('history.carry.selection')
        : t(piece.kind === 'page' ? 'history.carry.page' : 'history.carry.perspective', {
            name: piece.name,
          }),
    )
    .join(' ');
}

/**
 * The carry notice describes the view the History view opened on ("The first page is open"): it
 * ends when the review view or the open page changes, so it never contradicts what is shown
 * (finding 2.9 of #4338). Stops itself once the notice is gone.
 */
function endNoticeOnChange(
  ui: EditorUi,
  review: ReviewState,
  session: ProjectSession,
  text: string,
): void {
  let first = true;
  let seen = '';
  const stop = effect(() => {
    // Reading both subscribes the effect to them.
    const watched = `${review.view.value}|${session.page.id.value}`;
    if (first) {
      seen = watched;
      first = false;
      return;
    }
    if (watched === seen) return;
    if (ui.toast.peek() === text) hideToast(ui);
    queueMicrotask(() => stop());
  });
}

/** "Changes in this commit" asks the review to open on the first item it changed (stage #3219, CL1). */
function wantsFirstChanged(history: HistoryInfo): boolean {
  return (
    history.proposalId !== null &&
    history.target.kind === 'compare' &&
    history.target.selectFirst === true
  );
}

/** Opens the view's synthetic proposal; one commit opens at After (stage #4338, HC2, decision 10). */
function openHistoryProposal(history: HistoryInfo, review: ReviewState): void {
  if (!history.proposalId) return;
  review.open(history.proposalId);
  if (isCommitView(history)) review.setView('after');
}

/** What the carry does with the view's review: a pair is a comparison, one commit is the commit view. */
function carryOptions(history: HistoryInfo): ApplyOptions {
  const commitView = isCommitView(history);
  return { comparison: history.proposalId !== null && !commitView, commitView };
}

/**
 * Opens the History view's review and applies what the previous view handed over (stage #3902,
 * decisions 5 and 7): the carry goes after `review.open`, so the carried perspective wins over the
 * review's own, and around "Changes in this commit", which keeps CL1 (the first changed item, a
 * fit) and carries only what it does not choose itself.
 */
function openHistoryReview(
  open: OpenProject,
  review: ReviewState,
  ui: EditorUi,
): ApplyResult | null {
  const history = open.history;
  if (!history) return null;
  openHistoryProposal(history, review);
  const { session } = open;
  const wanted = history.carry?.wanted;
  const result = wanted
    ? applyViewState(
        { page: session.page, perspective: session.perspective, ui, review },
        wanted,
        carryOptions(history),
      )
    : null;
  // With no changed item found, "Changes in this commit" is a plain tap.
  const first = wantsFirstChanged(history) && selectFirstChangedItem(review);
  if (!result) return null;
  // The first changed item is an explicit choice: its page and selection replace the carried ones.
  const missing = first
    ? result.missing.filter((piece) => piece.kind === 'perspective')
    : result.missing;
  if (missing.length > 0) {
    const notice = carryNotice(missing);
    showToast(ui, notice);
    endNoticeOnChange(ui, review, session, notice);
  }
  return { ...result, missing, start: first ? null : result.start };
}

/** Builds the context of an open project. `ui` can be injected (tests). */
export function createEditorContextValue(
  open: OpenProject,
  ui: EditorUi = createEditorUi(),
): EditorContextValue {
  const { session, display } = open;
  const { store, actions } = session;
  // The review comes before the editor's derived state: it reads the shown project (`shownProject`),
  // so List, Incomplete and the canvas follow the Current/Proposed view (phase 8.2).
  const review = createReviewState(session);
  // A History view of two commits opens on its synthetic proposal at Both (stage #3219, decision 7),
  // and every History view opens on what the previous one handed over (stage #3902).
  const carried = openHistoryReview(open, review, ui);
  // The open perspective: the shown project already comes cropped by it.
  const perspective = createOpenPerspective(store, session.perspective.id);
  // The inbox keeps its memory in this browser: a History view (`remember: false`) has none, so no inbox.
  const mentions = createSessionMentionInbox(session, ui);
  const derived = createEditorDerived(
    store,
    ui,
    review.derived.shownProject,
    review.components,
    {
      threads: session.threads.list,
      copyId: session.storage.copyId ?? null,
      identity: session.who.effective,
      proposals: session.proposals.list,
      // The anchors resolve on every page: a conversation on another page is not an orphan.
      project: review.derived.shownAcrossPages,
      pageId: session.page.id,
      people: session.peopleLookup,
    },
    perspective,
    mentions,
  );
  return {
    open,
    session,
    store,
    actions,
    display,
    ui,
    derived,
    design: createDesignAudit({
      committed: store.committed,
      proposalId: review.proposalId,
      preview: review.derived.preview,
      shown: review.derived.shownProject,
      catalog: review.components.catalog,
      drawingsOf: derived.drawingsOf,
      stockDrawingsOf: derived.stockDrawingsOf,
    }),
    review,
    quick: createQuickReview({ session, ui, reviewOpen: review.proposalId }),
    canvas: { current: null },
    view: createCanvasViewState(carried?.start ?? null),
    moveRefusal: signal<MoveRefusal | null>(null),
    configureStyles: signal<AnnotationTypeRef | null>(null),
    // What the view mode shows is restored, from a copy of the project, in this browser.
    // A History view's session (`remember: false`) neither reads nor writes it.
    stopCanvasFilter: attachCanvasFilterPersistence(
      ui,
      session.remember ? session.storage.copyId : undefined,
    ),
    // The labels, summaries and review rows read the project's people (decision 18 of stage #4149).
    stopShownPeople: bindShownPeople(session.peopleLookup),
    mentions,
    // The drawing mode the person sees is restored and stored the same way (stage #4347, decision 12).
    stopViewDrawingMode: attachViewDrawingModePersistence(
      ui,
      session.remember ? session.storage.copyId : undefined,
    ),
    applied: carried?.applied ?? null,
  };
}

export interface ScratchContextInput extends ScratchFlag {
  readonly scratch: ScratchProject;
  readonly ui: EditorUi;
  /** The library of the type: its icons. */
  readonly catalog: ComponentCatalog;
  /** The people the controls list: the project's own or the samples. */
  readonly people: Pick<PeopleStore, 'list' | 'photoUrl'>;
  readonly threads: ReadonlySignal<readonly Thread[]>;
}

/**
 * The context the controls of Details read in the Catalog Playground: only what they use, over the scratch project.
 * Anything else is absent, so a control that reaches further fails here and not on the real project.
 */
export function createScratchContextValue({
  scratch,
  ui,
  catalog,
  people,
  threads,
  hasProject,
  renderTable,
}: ScratchContextInput): EditorContextValue {
  const { project, actions, store } = scratch;
  const value = {
    actions,
    store,
    ui,
    review: {
      proposalId: signal(null),
      derived: { shownProject: project, shownAcrossPages: project },
    },
    derived: {
      issues: signal(new Map()),
      inactiveFields: signal(new Map()),
      catalog: signal(catalog),
    },
    session: {
      people,
      threads: { list: threads },
      proposals: { list: signal([]) },
      storage: { folderName: undefined },
      page: { openId: () => null },
    },
    scratch: { hasProject, renderTable },
  };
  return value as unknown as EditorContextValue;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

/** One context (and a new UI state) per open project. */
export function EditorProvider({
  open,
  children,
}: {
  readonly open: OpenProject;
  readonly children: ComponentChildren;
}) {
  const value = useMemo(() => createEditorContextValue(open), [open]);
  // The History view reads the state of the view it replaces through this capture (stage #3902).
  useEffect(
    () =>
      registerViewSource(open, () => ({
        current: captureViewState({
          page: value.session.page,
          perspective: value.session.perspective,
          ui: value.ui,
          review: value.review,
          view: value.view,
          commitView: isCommitView(open.history),
        }),
        applied: value.applied,
      })),
    [open, value],
  );
  useEffect(
    () => () => {
      value.review.dispose();
      value.quick.dispose();
      value.stopCanvasFilter();
      value.stopShownPeople();
      value.mentions.dispose();
      value.stopViewDrawingMode();
    },
    [value],
  );
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

/** The editor's context, or `null` outside the editor (the Catalog Playground has no project). */
export function useOptionalEditor(): EditorContextValue | null {
  return useContext(EditorContext);
}

/** The scratch flag of the Catalog Playground; `undefined` in the editor. */
export function useScratchFlag(): ScratchFlag | undefined {
  return useContext(EditorContext)?.scratch;
}

export function useEditor(): EditorContextValue {
  const value = useContext(EditorContext);
  if (!value) throw new Error('useEditor outside the EditorProvider');
  return value;
}

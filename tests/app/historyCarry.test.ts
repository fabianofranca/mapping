import { effect } from '@preact/signals';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyViewState,
  captureViewState,
  nextWanted,
  registerViewSource,
  viewSourceOf,
  type HistoryViewState,
  type ViewSource,
} from '../../src/app/historyCarry';
import type { OpenProject } from '../../src/app/controller';
import { createCanvasViewState } from '../../src/canvas/viewState';
import { createPage } from '../../src/model';
import { FILTER_START, setCanvasFilter } from '../../src/store/canvasFilter';
import { createEditorUi, peekSelectedItems, selectItems } from '../../src/store/ui';
import { VIEW_DRAWING_START } from '../../src/store/viewDrawingMode';
import { propose } from '../model/proposalFixtures';
import { pagesProject } from '../store/pageHarness';
import { openHarness } from '../store/proposalHarness';

// The carry core of the History view (stage #3902, HK1): the state, what captures it from an
// editor, how it applies to a new view and how the wanted state follows what the person did.

// The page and perspective state keep the open choice in this browser: each test starts clean.
afterEach(() => localStorage.clear());

const SIZE = { width: 1200, height: 900 };
const VIEWPORT = { viewport: { x: -40, y: 25, scale: 1.5 }, size: SIZE };

function state(patch: Partial<HistoryViewState> = {}): HistoryViewState {
  return {
    page: { id: 'PG1', name: 'Page 1' },
    perspective: null,
    viewport: VIEWPORT,
    selection: [],
    reviewView: null,
    canvasFilter: FILTER_START,
    viewDrawingMode: VIEW_DRAWING_START,
    ...patch,
  };
}

async function setup(withProposal = false) {
  const base = pagesProject();
  const harness = await openHarness({
    project: base,
    ...(withProposal
      ? { proposals: [propose(base, createPage(base, { id: 'PG9', name: 'Page 9' }))] }
      : {}),
  });
  const ui = createEditorUi();
  const view = createCanvasViewState();
  const { session, review } = harness;
  const target = { page: session.page, perspective: session.perspective, ui, review };
  const source: ViewSource = {
    page: session.page,
    perspective: session.perspective,
    ui,
    review,
    view,
  };
  return { ...harness, ui, view, target, source };
}

describe('captureViewState', () => {
  it('reads the page, perspective, viewport, selection, review side and filter of the editor', async () => {
    const { source, ui, view, session } = await setup();
    session.page.open('PG2');
    session.perspective.open('V');
    view.viewport.value = { x: 10, y: 20, scale: 2 };
    view.size.value = SIZE;
    selectItems(ui, [
      { kind: 'marking', id: 'M5' },
      { kind: 'image', id: 'I3' },
    ]);
    setCanvasFilter(ui, { markings: false });
    const captured = captureViewState(source);
    expect(captured).toEqual({
      page: { id: 'PG2', name: 'Page 2' },
      perspective: { id: 'V', name: 'View' },
      viewport: { viewport: { x: 10, y: 20, scale: 2 }, size: SIZE },
      selection: [
        { kind: 'marking', id: 'M5' },
        { kind: 'image', id: 'I3' },
      ],
      reviewView: null,
      canvasFilter: ui.canvasFilter.peek(),
      viewDrawingMode: ui.viewDrawingMode.peek(),
    });
  });

  it('is Full (`null`) with no perspective open, and reads the review side only in a review', async () => {
    const { source, review } = await setup(true);
    expect(captureViewState(source).perspective).toBeNull();
    expect(captureViewState(source).reviewView).toBeNull();
    expect(review.open('P1').ok).toBe(true);
    review.setView('before');
    expect(captureViewState(source).reviewView).toBe('before');
  });

  it("reads no review side in the commit view, so a tap in between keeps the pair's (HC2, decision 12)", async () => {
    const { source, review } = await setup(true);
    expect(review.open('P1').ok).toBe(true);
    review.setView('after');
    expect(captureViewState({ ...source, commitView: true }).reviewView).toBeNull();
    expect(captureViewState({ ...source, commitView: false }).reviewView).toBe('after');
  });

  it('reads with peek: an effect that captures does not rerun when the editor changes', async () => {
    const { source, ui, view, session } = await setup();
    let runs = 0;
    const stop = effect(() => {
      runs++;
      captureViewState(source);
    });
    expect(runs).toBe(1);
    session.page.open('PG2');
    session.perspective.open('V');
    selectItems(ui, [{ kind: 'marking', id: 'M5' }]);
    setCanvasFilter(ui, { markings: false });
    view.viewport.value = { x: 1, y: 2, scale: 3 };
    view.size.value = SIZE;
    expect(runs).toBe(1);
    stop();
  });
});

describe('applyViewState', () => {
  it('applies everything that exists: perspective, page, filter, selection and the viewport start', async () => {
    const { target, ui, session } = await setup();
    const filter = { ...FILTER_START, markings: false };
    const result = applyViewState(
      target,
      state({
        page: { id: 'PG2', name: 'Page 2' },
        perspective: { id: 'V', name: 'View' },
        selection: [{ kind: 'marking', id: 'M5' }],
        canvasFilter: filter,
      }),
      { comparison: false },
    );
    expect(session.perspective.id.peek()).toBe('V');
    expect(session.page.id.peek()).toBe('PG2');
    expect(ui.canvasFilter.peek()).toBe(filter);
    expect(peekSelectedItems(ui)).toEqual([{ kind: 'marking', id: 'M5' }]);
    expect(result.missing).toEqual([]);
    expect(result.start).toEqual(VIEWPORT);
    expect(result.applied.page).toEqual({ id: 'PG2', name: 'Page 2' });
    expect(result.applied.selection).toEqual([{ kind: 'marking', id: 'M5' }]);
  });

  it('a wanted Full opens Full, even when the target had a perspective open', async () => {
    const { target, session } = await setup();
    session.perspective.open('V');
    const result = applyViewState(target, state({ perspective: null }), {
      comparison: false,
    });
    expect(session.perspective.id.peek()).toBeNull();
    expect(result.applied.perspective).toBeNull();
    expect(result.missing).toEqual([]);
  });

  it('applies the perspective before the page (the page is then checked against what it shows)', async () => {
    const { target } = await setup();
    const order: string[] = [];
    const spy = {
      ...target,
      page: {
        ...target.page,
        id: target.page.id,
        open: (id: string) => (order.push('page'), target.page.open(id)),
      },
      perspective: {
        ...target.perspective,
        id: target.perspective.id,
        open: (id: string | null) => (
          order.push('perspective'),
          target.perspective.open(id)
        ),
      },
    };
    applyViewState(
      spy,
      state({
        page: { id: 'PG2', name: 'Page 2' },
        perspective: { id: 'V', name: 'View' },
      }),
      { comparison: false },
    );
    expect(order).toEqual(['perspective', 'page']);
  });

  it('falls back and names the page a version lacks; the viewport start is dropped and the first page is open', async () => {
    const { target, session } = await setup();
    const result = applyViewState(
      target,
      state({
        page: { id: 'PG-gone', name: 'Gone' },
        selection: [{ kind: 'marking', id: 'M1' }],
      }),
      { comparison: false },
    );
    expect(session.page.id.peek()).toBe('PG1');
    expect(result.missing).toEqual([{ kind: 'page', name: 'Gone' }]);
    expect(result.start).toBeNull();
    expect(result.applied.page).toEqual({ id: 'PG1', name: 'Page 1' });
    // The selection is cut by the page that is shown, so M1 (on PG1) still exists there.
    expect(result.applied.selection).toEqual([{ kind: 'marking', id: 'M1' }]);
  });

  it('falls back and names the perspective a version lacks; no viewport start', async () => {
    const { target, session } = await setup();
    const result = applyViewState(
      target,
      state({ perspective: { id: 'P-gone', name: 'Only me' } }),
      { comparison: false },
    );
    expect(session.perspective.id.peek()).toBeNull();
    expect(result.missing).toEqual([{ kind: 'perspective', name: 'Only me' }]);
    expect(result.start).toBeNull();
    expect(result.applied.perspective).toBeNull();
  });

  it('an item on another page is missing (the page wins): it is not selected', async () => {
    const { target, ui } = await setup();
    const result = applyViewState(
      target,
      state({
        selection: [
          { kind: 'marking', id: 'M1' },
          { kind: 'marking', id: 'M5' },
        ],
      }),
      { comparison: false },
    );
    expect(peekSelectedItems(ui)).toEqual([{ kind: 'marking', id: 'M1' }]);
    expect(result.missing).toEqual([{ kind: 'selection' }]);
    expect(result.applied.selection).toEqual([{ kind: 'marking', id: 'M1' }]);
    // The page itself was found, so the start stays.
    expect(result.start).toEqual(VIEWPORT);
  });

  it('keeps the primary item last when it selects a group', async () => {
    const { target, ui } = await setup();
    applyViewState(
      target,
      state({
        selection: [
          { kind: 'marking', id: 'M2' },
          { kind: 'marking', id: 'M1' },
        ],
      }),
      { comparison: false },
    );
    expect(peekSelectedItems(ui).at(-1)).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('without a canvas size in the wanted viewport there is no start (the canvas fits)', async () => {
    const { target } = await setup();
    const result = applyViewState(
      target,
      state({ viewport: { viewport: VIEWPORT.viewport, size: { width: 0, height: 0 } } }),
      { comparison: false },
    );
    expect(result.start).toBeNull();
    expect(result.missing).toEqual([]);
  });

  it('a snapshot ignores the review side: nothing to set and it stays null', async () => {
    const { target } = await setup();
    const result = applyViewState(target, state({ reviewView: 'before' }), {
      comparison: false,
    });
    expect(result.applied.reviewView).toBeNull();
  });

  it('a comparison applies the wanted review side; with none, it starts at Both', async () => {
    const { target, review } = await setup(true);
    expect(review.open('P1').ok).toBe(true);
    const first = applyViewState(target, state({ reviewView: null }), {
      comparison: true,
    });
    expect(review.view.peek()).toBe('both');
    expect(first.applied.reviewView).toBe('both');
    const second = applyViewState(target, state({ reviewView: 'before' }), {
      comparison: true,
    });
    expect(review.view.peek()).toBe('before');
    expect(second.applied.reviewView).toBe('before');
  });

  it('the commit view hands the preview over but never applies the wanted side (HC2, decision 12)', async () => {
    const { target, review, session } = await setup(true);
    expect(review.open('P1').ok).toBe(true);
    review.setView('after');
    const result = applyViewState(
      target,
      state({ reviewView: 'before', page: { id: 'PG9', name: 'Page 9' } }),
      { comparison: true, commitView: true },
    );
    // The wanted Before is not applied, and nothing is reported as applied.
    expect(review.view.peek()).toBe('after');
    expect(result.applied.reviewView).toBeNull();
    // A page only the commit has still opens, through the preview.
    expect(session.page.id.peek()).toBe('PG9');
    expect(result.missing).toEqual([]);
  });

  it("a pair's Before survives a commit view in between", async () => {
    const { target, review, source } = await setup(true);
    expect(review.open('P1').ok).toBe(true);
    // The pair, opened with the wanted Before.
    const pair = applyViewState(target, state({ reviewView: 'before' }), {
      comparison: true,
    });
    expect(pair.applied.reviewView).toBe('before');
    const wanted0 = nextWanted(
      state({ reviewView: 'before' }),
      pair.applied,
      state({ reviewView: 'before' }),
    );
    // A plain tap: the commit view applies nothing and captures nothing.
    review.setView('after');
    const tap = applyViewState(target, wanted0, { comparison: true, commitView: true });
    const captured = captureViewState({ ...source, commitView: true });
    const wanted1 = nextWanted(wanted0, tap.applied, captured);
    expect(wanted1.reviewView).toBe('before');
    // The pair again: still Before.
    review.setView('both');
    const again = applyViewState(target, wanted1, { comparison: true });
    expect(review.view.peek()).toBe('before');
    expect(again.applied.reviewView).toBe('before');
  });

  it('a comparison opens a page only B has, through the review preview', async () => {
    const { target, review, session } = await setup(true);
    expect(review.open('P1').ok).toBe(true);
    const result = applyViewState(
      target,
      state({ page: { id: 'PG9', name: 'Page 9' } }),
      {
        comparison: true,
      },
    );
    expect(session.page.id.peek()).toBe('PG9');
    expect(result.missing).toEqual([]);
    expect(result.start).toEqual(VIEWPORT);
  });

  it('a snapshot has no such page: it falls back with the name', async () => {
    const { target, session } = await setup(true);
    const result = applyViewState(
      target,
      state({ page: { id: 'PG9', name: 'Page 9' } }),
      {
        comparison: false,
      },
    );
    expect(session.page.id.peek()).toBe('PG1');
    expect(result.missing).toEqual([{ kind: 'page', name: 'Page 9' }]);
  });
});

describe('nextWanted', () => {
  const wanted = state({
    page: { id: 'PG2', name: 'Page 2' },
    perspective: { id: 'V', name: 'View' },
    selection: [{ kind: 'marking', id: 'M5' }],
    reviewView: 'before',
  });
  /** What the carry applied after a fallback to the first page, Full and no selection. */
  const fellBack = state({
    page: { id: 'PG1', name: 'Page 1' },
    perspective: null,
    selection: [],
    reviewView: null,
    viewport: { viewport: { x: 1, y: 2, scale: 1 }, size: SIZE },
  });

  it('with no history (the project editor), the current state is the wanted one', () => {
    const current = state({ page: { id: 'PG3', name: 'Page 3' } });
    expect(nextWanted(null, null, current)).toBe(current);
    expect(nextWanted(wanted, null, current)).toBe(current);
  });

  it('a piece left as applied keeps the wanted one, even after a fallback', () => {
    // The person did nothing on the fallback view: page, perspective, selection and side stay wanted.
    const next = nextWanted(wanted, fellBack, { ...fellBack });
    expect(next.page).toEqual(wanted.page);
    expect(next.perspective).toEqual(wanted.perspective);
    expect(next.selection).toEqual(wanted.selection);
    expect(next.reviewView).toBe('before');
    expect(next.canvasFilter).toBe(wanted.canvasFilter);
  });

  it('a changed piece replaces the wanted one', () => {
    const filter = { ...FILTER_START, markings: false };
    const current: HistoryViewState = {
      ...fellBack,
      selection: [{ kind: 'marking', id: 'M1' }],
      perspective: { id: 'W', name: 'Only I2' },
      reviewView: 'after',
      canvasFilter: filter,
    };
    const next = nextWanted(wanted, fellBack, current);
    expect(next.selection).toEqual([{ kind: 'marking', id: 'M1' }]);
    expect(next.perspective).toEqual({ id: 'W', name: 'Only I2' });
    expect(next.reviewView).toBe('after');
    expect(next.canvasFilter).toBe(filter);
    // The page was left as applied.
    expect(next.page).toEqual(wanted.page);
  });

  it('a filter equal in content is not a change', () => {
    const same = {
      ...wanted.canvasFilter,
      hiddenDrawings: new Set(wanted.canvasFilter.hiddenDrawings),
    };
    const next = nextWanted(
      wanted,
      state({ ...fellBack, canvasFilter: wanted.canvasFilter }),
      {
        ...fellBack,
        canvasFilter: same,
      },
    );
    expect(next.canvasFilter).toBe(wanted.canvasFilter);
  });

  it('Esc clears the wanted selection (clearing is a change)', () => {
    const applied = state({ ...wanted, selection: [{ kind: 'marking', id: 'M5' }] });
    const current = { ...applied, selection: [] };
    expect(nextWanted(wanted, applied, current).selection).toEqual([]);
  });

  it('a selection that was empty because the item was missing stays wanted when nothing changed', () => {
    const applied = state({ ...wanted, selection: [] });
    expect(nextWanted(wanted, applied, { ...applied }).selection).toEqual(
      wanted.selection,
    );
  });

  it('a viewport read on a fallback page does not replace the wanted one', () => {
    const next = nextWanted(wanted, fellBack, {
      ...fellBack,
      viewport: { viewport: { x: 999, y: 999, scale: 3 }, size: SIZE },
    });
    expect(next.viewport).toEqual(wanted.viewport);
  });

  it('a viewport read where the view shows the wanted page and perspective replaces it', () => {
    const applied = state({ ...wanted });
    const panned = { viewport: { x: 5, y: 6, scale: 2 }, size: SIZE };
    const next = nextWanted(wanted, applied, { ...applied, viewport: panned });
    expect(next.viewport).toEqual(panned);
  });

  it('opening another page by hand makes it and its viewport the wanted ones', () => {
    const panned = { viewport: { x: 7, y: 8, scale: 0.5 }, size: SIZE };
    const current: HistoryViewState = {
      ...fellBack,
      page: { id: 'PG3', name: 'Page 3' },
      perspective: wanted.perspective,
      viewport: panned,
    };
    const next = nextWanted(wanted, fellBack, current);
    expect(next.page).toEqual({ id: 'PG3', name: 'Page 3' });
    expect(next.viewport).toEqual(panned);
  });

  it('opening the wanted page by hand on a view that fell back brings its viewport as well', () => {
    const panned = { viewport: { x: 3, y: 4, scale: 1.2 }, size: SIZE };
    const current: HistoryViewState = {
      ...fellBack,
      page: wanted.page,
      perspective: wanted.perspective,
      viewport: panned,
    };
    const next = nextWanted(wanted, fellBack, current);
    expect(next.page).toEqual(wanted.page);
    expect(next.viewport).toEqual(panned);
  });

  it('an unmeasured canvas (zero size) does not replace the wanted viewport', () => {
    const applied = state({ ...wanted });
    const next = nextWanted(wanted, applied, {
      ...applied,
      viewport: { viewport: { x: 0, y: 0, scale: 1 }, size: { width: 0, height: 0 } },
    });
    expect(next.viewport).toEqual(wanted.viewport);
  });

  it('the item on another page (P2) is missing and stays wanted', async () => {
    const { target, ui } = await setup();
    // Wanted: M5, which lives on PG2; the view shows PG1 for this commit.
    const wantedM5 = state({ selection: [{ kind: 'marking', id: 'M5' }] });
    const result = applyViewState(target, wantedM5, { comparison: false });
    expect(peekSelectedItems(ui)).toEqual([]);
    expect(result.missing).toEqual([{ kind: 'selection' }]);
    // The person leaves without touching anything: M5 is still the wanted selection.
    const current = state({ selection: peekSelectedItems(ui).slice() });
    expect(nextWanted(wantedM5, result.applied, current).selection).toEqual([
      { kind: 'marking', id: 'M5' },
    ]);
  });
});

describe('the view source registry', () => {
  const fakeOpen = (): OpenProject => ({}) as unknown as OpenProject;

  it('finds what was registered by OpenProject, and the unregister removes it', () => {
    const open = fakeOpen();
    const capture = () => ({ current: state(), applied: null });
    expect(viewSourceOf(open)).toBeNull();
    const unregister = registerViewSource(open, capture);
    expect(viewSourceOf(open)).toBe(capture);
    expect(viewSourceOf(fakeOpen())).toBeNull();
    unregister();
    expect(viewSourceOf(open)).toBeNull();
  });

  it('an old unregister does not remove a newer registration of the same project', () => {
    const open = fakeOpen();
    const first = () => ({ current: state(), applied: null });
    const second = () => ({ current: state(), applied: null });
    const stopFirst = registerViewSource(open, first);
    registerViewSource(open, second);
    stopFirst();
    expect(viewSourceOf(open)).toBe(second);
  });
});

describe('the person view of the drawing mode (stage #4347, decision 12)', () => {
  const dark = { mode: { theme: 'dark' }, lastAxis: 'theme' };

  it('captureViewState reads the view of the editor', async () => {
    const { source, ui } = await setup();
    ui.viewDrawingMode.value = dark;
    expect(captureViewState(source).viewDrawingMode).toBe(dark);
  });

  it('applyViewState restores the wanted view in the new editor and reports it as applied', async () => {
    const { target, ui } = await setup();
    const result = applyViewState(target, state({ viewDrawingMode: dark }), {
      comparison: false,
    });
    expect(ui.viewDrawingMode.peek()).toBe(dark);
    expect(result.applied.viewDrawingMode).toBe(dark);
  });

  it('a History session never writes the view: applying it leaves localStorage alone', async () => {
    const { target } = await setup();
    applyViewState(target, state({ viewDrawingMode: dark }), { comparison: false });
    expect(localStorage.getItem('mapping.viewDrawingMode')).toBeNull();
  });

  it('nextWanted keeps the wanted view when the view was left as applied, and takes the person change', () => {
    const wanted = state({ viewDrawingMode: dark });
    const applied = state({ viewDrawingMode: VIEW_DRAWING_START });
    expect(nextWanted(wanted, applied, { ...applied }).viewDrawingMode).toBe(dark);
    const changed = { mode: { theme: 'light' }, lastAxis: 'theme' };
    expect(
      nextWanted(wanted, applied, { ...applied, viewDrawingMode: changed })
        .viewDrawingMode,
    ).toBe(changed);
  });

  it('a view equal in content is not a change', () => {
    const wanted = state({ viewDrawingMode: dark });
    const applied = state({ viewDrawingMode: { ...dark, mode: { ...dark.mode } } });
    const current = { ...applied, viewDrawingMode: { ...dark, mode: { ...dark.mode } } };
    expect(nextWanted(wanted, applied, current).viewDrawingMode).toBe(dark);
  });
});

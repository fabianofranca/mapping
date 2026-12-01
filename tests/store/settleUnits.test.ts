import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  appendMessage,
  approximateMeasurer,
  createMarking,
  openThread,
  setContainerDensity,
  serializeThread,
  setContainerPlacement,
  threadFilePath,
  type Project,
  type Rect,
} from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { createQuickReview } from '../../src/store/quickReview';
import type { ToolWindowId } from '../../src/store/toolWindows';
import { createEditorUi } from '../../src/store/ui';
import {
  SPEC_FILE,
  SPEC_ID,
  SPEC_JSON,
  componentProject,
  packageTexts,
  testCatalog,
} from '../model/componentFixtures';
import { marking } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';
import { openHarness } from './proposalHarness';

// Stage #2210: through the store actions, a component that the geometry moves to another space keeps
// its size in units (the store passes `minSizeOf`), in one undo entry per gesture.

const catalog = testCatalog();
const TEXT_AT: Rect = { x: 5000, y: 100, width: 100, height: 40 };
/** Where the Text sits when the proposal moves I1 over it. */
const UNDER_I1: Rect = { x: 100, y: 100, width: 100, height: 40 };
/** A plain marking that travels with it: the settle scales the set, so this one tells units from screen size. */
const PLAIN_AT: Rect = { x: 400, y: 300, width: 50, height: 50 };

/** I1 (1000 × 800 at the canvas origin, scale 1) with density 2, and a `text` component of the test library on the canvas. */
function setup() {
  let p: Project = setContainerDensity(componentProject(), 'I1', 2);
  p = setContainerPlacement(p, 'I1', { x: 0, y: 0, scale: 1 });
  p = addComponentMarking(
    p,
    catalog,
    {
      markingId: 'T',
      annotationId: 'AT',
      containerId: null,
      parentId: null,
      specId: SPEC_ID,
      typeId: 'text',
      rect: TEXT_AT,
    },
    approximateMeasurer,
  );
  const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => catalog,
    measure: () => approximateMeasurer,
  });
  store.load(p);
  return { store, actions };
}

const current = (store: ProjectStore): Project => store.project.value as Project;

function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

describe('a component keeps its units through the store actions', () => {
  it('the move gesture from the canvas into a density 2 container doubles the rect, in one entry', () => {
    const { store, actions } = setup();
    expect(actions.beginGesture().ok).toBe(true);
    // Canvas (100, 100): fully inside I1.
    actions.previewMarkingMove('T', -4900, 0);
    // The preview does not anticipate the conversion: the box still has its old size.
    expect(marking(current(store), 'T').rect).toMatchObject({ width: 100, height: 40 });
    expect(actions.finishMarkingMove('T', -4900, 0).ok).toBe(true);
    actions.commitGesture();
    expect(marking(current(store), 'T')).toMatchObject({
      containerId: 'I1',
      rect: { x: 100, y: 100, width: 200, height: 80 },
    });
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(marking(current(store), 'T')).toMatchObject({
      containerId: null,
      rect: TEXT_AT,
    });
  });

  it('moveMarking (the keyboard path) does the same', () => {
    const { store, actions } = setup();
    expect(actions.moveMarking('T', -4900, 0).ok).toBe(true);
    expect(marking(current(store), 'T')).toMatchObject({
      containerId: 'I1',
      rect: { x: 100, y: 100, width: 200, height: 80 },
    });
    expect(undoDepth(store)).toBe(1);
  });

  it('Floating on halves the component on the canvas and Floating off doubles it back', () => {
    const { store, actions } = setup();
    expect(actions.moveMarking('T', -4900, 0).ok).toBe(true);
    expect(actions.setMarkingFloating('T', true).ok).toBe(true);
    expect(marking(current(store), 'T')).toMatchObject({
      containerId: null,
      floating: true,
      rect: { x: 100, y: 100, width: 100, height: 40 },
    });
    expect(actions.setMarkingFloating('T', false).ok).toBe(true);
    expect(marking(current(store), 'T')).toMatchObject({
      containerId: 'I1',
      floating: false,
      rect: { x: 100, y: 100, width: 200, height: 80 },
    });
    // Undo restores each step.
    store.undo();
    expect(marking(current(store), 'T').rect).toEqual({
      x: 100,
      y: 100,
      width: 100,
      height: 40,
    });
  });
});

describe('a proposal keeps a component in units through the review', () => {
  // I1 (density 2) waits far from the canvas, and the proposal only moves it over the canvas Text `T` and the plain
  // marking `P`. The materialized layout re-lays `T` out, so `P` is the one that shows the settle's own units.
  async function reviewOfMovedContainer() {
    const away = { x: 20000, y: 0, scale: 1 };
    let base: Project = setContainerDensity(componentProject(), 'I1', 2);
    base = setContainerPlacement(base, 'I1', away);
    base = addComponentMarking(
      base,
      catalog,
      {
        markingId: 'T',
        annotationId: 'AT',
        containerId: null,
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: UNDER_I1,
      },
      approximateMeasurer,
    );
    base = createMarking(base, { id: 'P', containerId: null, rect: PLAIN_AT });
    const after: Project = {
      ...base,
      containers: base.containers.map((c) =>
        c.id === 'I1' ? { ...c, placement: { x: 0, y: 0, scale: 1 } } : c,
      ),
    };
    const proposal = propose(base, after);
    expect(proposal.changes.map((c) => `${c.entity}.${c.field}`)).toEqual([
      'image.placement',
    ]);
    const h = await openHarness({
      project: base,
      proposals: [proposal],
      files: {
        [SPEC_FILE]: JSON.stringify(SPEC_JSON),
        ...Object.fromEntries(packageTexts()),
      },
    });
    await h.session.components.whenIdle();
    return h;
  }

  it('the Proposed view shows the units rect that Apply writes, in one undo entry', async () => {
    const h = await reviewOfMovedContainer();
    const store = h.session.store;
    expect(h.review.open('P1').ok).toBe(true);
    h.review.setView('proposed');
    await h.review.components.whenIdle();
    const proposed = marking(h.review.derived.shownProject.value as Project, 'T');
    expect(proposed.containerId).toBe('I1');
    expect(proposed.rect).toMatchObject({ x: 100, y: 100, width: 200, height: 80 });
    // The set scales by 2 around its top-left corner, (100, 100).
    const plain = marking(h.review.derived.shownProject.value as Project, 'P');
    expect(plain.rect).toEqual({ x: 700, y: 500, width: 100, height: 100 });
    expect(await h.review.decideVisible('accepted')).toMatchObject({ ok: true });
    expect(await h.review.apply()).toMatchObject({ ok: true });
    expect(marking(current(store), 'T')).toMatchObject({
      containerId: 'I1',
      rect: proposed.rect,
    });
    expect(marking(current(store), 'P')).toMatchObject({
      containerId: 'I1',
      rect: plain.rect,
    });
    expect(undoDepth(store)).toBe(1);
  });
});

describe('the quick review preview keeps a component in units', () => {
  it('the ghost of a rect change that carries a Text into a density 2 container is the rect Apply writes', async () => {
    let base: Project = setContainerDensity(componentProject(), 'I1', 2);
    base = setContainerPlacement(base, 'I1', { x: 0, y: 0, scale: 1 });
    base = addComponentMarking(
      base,
      catalog,
      {
        markingId: 'T',
        annotationId: 'AT',
        containerId: null,
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: TEXT_AT,
      },
      approximateMeasurer,
    );
    const after: Project = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'T' ? { ...m, rect: UNDER_I1 } : m)),
    };
    const proposal = propose(base, after, { id: 'P1' });
    const thread = openThread({
      id: 'T1',
      anchor: { kind: 'point', containerId: 'I1', x: 10, y: 10 },
      author: { kind: 'human', name: 'Marina Alves', email: 'marina@example.com' },
      text: 'move it',
      at: '2026-11-19T10:00:00.000Z',
      messageId: 'm0',
    });
    const linked = appendMessage(thread, {
      id: 'm1',
      author: { kind: 'agent', name: 'Claude Code', email: null },
      at: '2026-11-19T10:01:00.000Z',
      text: 'done',
      proposal: 'P1',
    });
    const h = await openHarness({
      project: base,
      proposals: [proposal],
      files: {
        [SPEC_FILE]: JSON.stringify(SPEC_JSON),
        ...Object.fromEntries(packageTexts()),
        [threadFilePath('T1', false)]: serializeThread(linked),
      },
    });
    await h.session.components.whenIdle();
    const ui = createEditorUi();
    ui.conversation.value = { kind: 'thread', id: 'T1' };
    const quick = createQuickReview({
      session: h.session,
      ui,
      reviewOpen: signal<string | null>(null),
      windows: signal<ReadonlySet<ToolWindowId>>(new Set<ToolWindowId>(['conversation'])),
    });
    const ghost = marking(quick.current.value!.preview, 'T');
    expect(ghost.containerId).toBe('I1');
    expect(ghost.rect).toMatchObject({ width: 200, height: 80 });
  });
});

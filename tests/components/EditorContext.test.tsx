import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { signal } from '@preact/signals';
import { inflateSync } from 'node:zlib';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { OpenProject } from '../../src/app/controller';
import { displayImagesOf } from '../../src/app/displayImagesOf';
import type { HistoryViewState } from '../../src/app/historyCarry';
import { useEditorDialogs } from '../../src/app/useEditorDialogs';
import { markingDeletionImpact, renameMarking, serialize } from '../../src/model';
import { openGitRepo } from '../../src/storage/git/repo';
import { FILTER_START } from '../../src/store/canvasFilter';
import {
  openHistorySession,
  type HistorySource,
  type HistoryTarget,
} from '../../src/store/historySession';
import { peekSelectedItems } from '../../src/store/ui';
import { createEditorContextValue, useEditor } from '../../src/ui/EditorContext';
import { sampleProject } from '../model/fixtures';
import { GitFixture } from '../support/gitFixture';
import { pagesProject } from '../store/pageHarness';
import { createHarness, renderLive } from './harness';

afterEach(cleanup);

const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 1, 1]);

/** Shows the open dialog and exposes the delete requests as buttons. */
function Probe({ markingId }: { readonly markingId: string }) {
  const { store } = useEditor();
  const dialogs = useEditorDialogs();
  const marking = store.project.value?.markings.find((m) => m.id === markingId);
  return (
    <>
      <output>{dialogs.current?.kind ?? 'none'}</output>
      <button
        type="button"
        onClick={() => marking && dialogs.requestDeleteMarking(marking)}
      >
        delete
      </button>
    </>
  );
}

describe('EditorContext', () => {
  it('useEditor outside the provider fails with a clear message', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe markingId="M1" />)).toThrow(/EditorProvider/);
  });

  it('exposes store, actions and ui of the open session', () => {
    const harness = createHarness(sampleProject());
    const { context } = harness;
    expect(context.store).toBe(context.session.store);
    expect(context.actions).toBe(context.session.actions);
    expect(context.canvas.current).toBeNull();
  });

  it('cascading deletion asks for confirmation; a simple one deletes directly', async () => {
    const harness = createHarness(sampleProject());
    const project = harness.project();
    const withImpact = project.markings.find((m) => {
      const impact = markingDeletionImpact(project, m.id);
      return impact.descendants > 0 || impact.annotations > 0;
    });
    const simple = project.markings.find((m) => {
      const impact = markingDeletionImpact(project, m.id);
      return impact.descendants === 0 && impact.annotations === 0;
    });
    if (!withImpact || !simple) throw new Error('fixture without both cases');
    const user = userEvent.setup();

    const view = renderLive(harness, () => <Probe markingId={withImpact.id} />);
    await user.click(screen.getByRole('button', { name: 'delete' }));
    expect(screen.getByRole('status').textContent).toBe('deleteMarking');
    expect(harness.project().markings.some((m) => m.id === withImpact.id)).toBe(true);
    view.unmount();

    renderLive(harness, () => <Probe markingId={simple.id} />);
    harness.ui.selection.value = { kind: 'marking', id: simple.id };
    await user.click(screen.getByRole('button', { name: 'delete' }));
    expect(screen.getByRole('status').textContent).toBe('none');
    expect(harness.project().markings.some((m) => m.id === simple.id)).toBe(false);
    expect(harness.ui.selection.value).toBeNull();
  });
});

// The History view hands its state over (stage #3902, HK2): a tap reopens on the page, perspective,
// selection, review side and filter the person left, falls back with a toast when the commit lacks
// them, and writes nothing to this browser.
describe('EditorContext carries the History view state', () => {
  const sourceOf = (fixture: GitFixture, commit: string): HistorySource => ({
    id: commit.slice(0, 7),
    tree: fixture.git('rev-parse', `${commit}:projeto`).trim(),
    author: 'Ana Souza',
    at: '2026-11-01T10:00:00.000Z',
  });
  const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
  const fixtures: GitFixture[] = [];
  afterAll(() => fixtures.forEach((f) => f.remove()));
  afterEach(() => localStorage.clear());

  async function seed() {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const images = {
      'projeto/images/lateral.jpg': PNG,
      'projeto/images/frente.jpg': PNG,
      'projeto/images/back.jpg': PNG,
    };
    const one = sampleProject();
    const two = pagesProject();
    const three = renameMarking(two, 'M5', 'Five');
    const c1 = fixture.commit('One', {
      'projeto/mapping.json': serialize(one),
      ...images,
    });
    const c2 = fixture.commit('Two', { 'projeto/mapping.json': serialize(two) });
    const c3 = fixture.commit('Three', { 'projeto/mapping.json': serialize(three) });
    const opened = await openGitRepo(await fixture.toMemory(), { inflate });
    if (opened.status !== 'ok') throw new Error('not ok');
    return {
      repo: opened.repo,
      a: sourceOf(fixture, c1),
      b: sourceOf(fixture, c2),
      c: sourceOf(fixture, c3),
    };
  }

  const WANTED: HistoryViewState = {
    page: { id: 'PG2', name: 'Page 2' },
    perspective: { id: 'V', name: 'View' },
    viewport: {
      viewport: { x: -40, y: 25, scale: 1.5 },
      size: { width: 1200, height: 900 },
    },
    selection: [{ kind: 'marking', id: 'M5' }],
    reviewView: 'before',
    canvasFilter: { ...FILTER_START, markings: false },
    viewDrawingMode: { mode: { theme: 'dark' }, lastAxis: 'theme' },
    // `FILTER_START` fields not listed above are kept.
  };

  async function openView(
    seeded: Awaited<ReturnType<typeof seed>>,
    target: HistoryTarget,
    wanted: HistoryViewState | null,
  ) {
    const result = await openHistorySession(
      { repo: seeded.repo, folderName: 'projeto' },
      target,
    );
    if (!result.ok) throw new Error(result.reason);
    const open: OpenProject = {
      kind: 'folder',
      session: result.session,
      display: displayImagesOf(result.session),
      localId: null,
      unexported: signal(false),
      history: {
        target,
        proposalId: result.proposalId,
        storage: result.storage,
        ...(wanted === null ? {} : { carry: { wanted } }),
      },
    };
    const context = createEditorContextValue(open);
    return { open, context };
  }

  it('a tap reopens on the page, perspective, selection, filter and viewport that were wanted', async () => {
    const s = await seed();
    const before = JSON.stringify({ ...localStorage });
    const { context } = await openView(s, { kind: 'snapshot', source: s.c }, WANTED);
    expect(context.session.page.id.value).toBe('PG2');
    expect(context.session.perspective.id.value).toBe('V');
    expect(peekSelectedItems(context.ui)).toEqual([{ kind: 'marking', id: 'M5' }]);
    expect(context.ui.canvasFilter.value.markings).toBe(false);
    expect(context.ui.viewDrawingMode.value).toBe(WANTED.viewDrawingMode);
    expect(context.view.start).toEqual(WANTED.viewport);
    expect(context.ui.toast.value).toBeNull();
    expect(context.applied?.page.id).toBe('PG2');
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    context.stopCanvasFilter();
    context.stopViewDrawingMode();
    await context.session.close();
  });

  it('a commit without the page falls back with the toast, and the canvas fits', async () => {
    const s = await seed();
    const { context } = await openView(s, { kind: 'snapshot', source: s.a }, WANTED);
    expect(context.session.page.id.value).toBe('PG1');
    expect(context.view.start).toBeNull();
    expect(context.ui.toast.value).toBe(
      'The page Page 2 is not in this version. The first page is open. ' +
        'The perspective View is not in this version. Full is open. ' +
        'The selected item is not on this page in this version.',
    );
    context.stopCanvasFilter();
    context.stopViewDrawingMode();
    await context.session.close();
  });

  it('the carry notice goes away when the review view changes (finding 2.9)', async () => {
    const s = await seed();
    const { context } = await openView(
      s,
      { kind: 'compare', before: s.a, after: s.c },
      WANTED,
    );
    const notice = context.ui.toast.value;
    expect(notice).toContain('is not in this version');
    context.review.setView('after');
    expect(context.ui.toast.value).toBeNull();
    context.review.dispose();
    context.stopCanvasFilter();
    context.stopViewDrawingMode();
    await context.session.close();
  });

  it('an item that moved to another page stays unselected, with the selection sentence only', async () => {
    const s = await seed();
    const wanted: HistoryViewState = {
      ...WANTED,
      page: { id: 'PG1', name: 'Page 1' },
      perspective: null,
    };
    const { context } = await openView(s, { kind: 'snapshot', source: s.c }, wanted);
    expect(context.session.page.id.value).toBe('PG1');
    expect(peekSelectedItems(context.ui)).toEqual([]);
    expect(context.ui.toast.value).toBe(
      'The selected item is not on this page in this version.',
    );
    context.stopCanvasFilter();
    context.stopViewDrawingMode();
    await context.session.close();
  });

  it('a comparison opens on the carried perspective and review side, not on Full', async () => {
    const s = await seed();
    const { context } = await openView(
      s,
      { kind: 'compare', before: s.b, after: s.c },
      WANTED,
    );
    expect(context.session.perspective.id.value).toBe('V');
    expect(context.review.view.value).toBe('before');
    expect(context.session.page.id.value).toBe('PG2');
    expect(context.ui.toast.value).toBeNull();
    context.review.dispose();
    context.stopCanvasFilter();
    context.stopViewDrawingMode();
    await context.session.close();
  });

  it('Changes in this commit keeps CL1: the first changed item, no start, no page notice', async () => {
    const s = await seed();
    const { context } = await openView(
      s,
      { kind: 'compare', before: s.b, after: s.c, selectFirst: true },
      { ...WANTED, page: { id: 'PG1', name: 'Page 1' }, selection: [] },
    );
    expect(context.review.selected.value).toEqual({ level: 'item', id: 'M5' });
    expect(context.view.start).toBeNull();
    expect(context.ui.toast.value).toBeNull();
    // The carried perspective and review side still apply.
    expect(context.session.perspective.id.value).toBe('V');
    expect(context.review.view.value).toBe('before');
    context.review.dispose();
    context.stopCanvasFilter();
    context.stopViewDrawingMode();
    await context.session.close();
  });
});

// The drawing mode the person sees is kept per project copy in this browser (stage #4347, decision 12).
describe('EditorContext keeps the drawing mode the person sees', () => {
  afterEach(() => localStorage.clear());

  it('restores the stored view when the editor opens and stores each change', () => {
    localStorage.setItem(
      'mapping.viewDrawingMode',
      JSON.stringify({
        v: 1,
        copies: { harness: { mode: { theme: 'dark' }, lastAxis: 'theme' } },
      }),
    );
    const { context } = createHarness(sampleProject());
    expect(context.ui.viewDrawingMode.value).toEqual({
      mode: { theme: 'dark' },
      lastAxis: 'theme',
    });
    context.ui.viewDrawingMode.value = { mode: {}, lastAxis: 'theme' };
    const stored = JSON.parse(localStorage.getItem('mapping.viewDrawingMode') ?? 'null');
    expect(stored.copies.harness).toEqual({ mode: {}, lastAxis: 'theme' });
    context.stopViewDrawingMode();
    context.ui.viewDrawingMode.value = { mode: { theme: 'light' }, lastAxis: 'theme' };
    const after = JSON.parse(localStorage.getItem('mapping.viewDrawingMode') ?? 'null');
    expect(after.copies.harness).toEqual({ mode: {}, lastAxis: 'theme' });
  });
});

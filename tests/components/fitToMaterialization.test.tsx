import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import type { ProjectCommands } from '../../src/app/useProjectCommands';
import { SHORTCUT_LABELS } from '../../src/app/shortcuts';
import { useEditorShortcuts } from '../../src/app/useEditorShortcuts';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/model';
import { locale } from '../../src/store/settings';
import { setEditing } from '../../src/store/ui';
import { CanvasContextMenu } from '../../src/ui/CanvasContextMenu';
import { EditorContext } from '../../src/ui/EditorContext';
import { IncompleteView } from '../../src/ui/IncompleteView';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { shortcutGroups } from '../../src/ui/shortcutList';
import { viewOf } from '../store/perspectiveHarness';
import { renderLive } from './harness';
import { libraryHarness, type LibraryHarness } from './libraryHarness';

// Fit to materialization in the interface (stage #3136, MZ3, decision 20): the Details button, the canvas menu
// item and the Incomplete window's "Fit all to materialization" appear while a marking has the pending item
// "size differs from its materialization", fit in one undo entry, and are Main only in a perspective and
// disabled in read-only. Arrange (button, menu item, shortcut and shortcuts-list row) is gone.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

interface Scene {
  readonly harness: LibraryHarness;
  readonly column: string;
  readonly first: string;
  readonly second: string;
  /** A fixed-size leaf outside the column: nothing in it can differ from its materialization. */
  readonly leaf: string;
}

/** A column with two buttons inside and a FAB outside, in I1, all laid out (the store lays out after each action). */
async function scene(): Promise<Scene> {
  const harness = await libraryHarness();
  const add = (typeId: string, parentId: string | null) => {
    const result = harness.actions.addComponent({
      containerId: 'I1',
      parentId,
      specId: 'material3',
      typeId,
    });
    if (!result.ok) throw new Error(result.error);
    return result.value.markingId;
  };
  const column = add('m3-column', null);
  const first = add('m3-button', column);
  const second = add('m3-button', column);
  const leaf = add('m3-fab', null);
  return { harness, column, first, second, leaf };
}

const rectOf = (harness: LibraryHarness, id: string): Rect =>
  harness.project().markings.find((m) => m.id === id)!.rect;

/**
 * Writes a rectangle straight into the project, as a file edited by hand or by another tool would: the layout
 * runs after every operation of the store, so only a project that comes from outside holds a materialized
 * marking away from its materialization. History starts over (`load`).
 */
function overwriteRect(harness: LibraryHarness, id: string, rect: Rect): void {
  const project = harness.project();
  harness.store.load({
    ...project,
    markings: project.markings.map((m) => (m.id === id ? { ...m, rect } : m)),
  });
}

/** Makes `id` 25 px wider than its materialization and returns the rectangle the layout gives. */
function stale(harness: LibraryHarness, id: string): Rect {
  const fitted = rectOf(harness, id);
  overwriteRect(harness, id, { ...fitted, width: fitted.width + 25 });
  return fitted;
}

function undoDepth(harness: LibraryHarness): number {
  let depth = 0;
  while (harness.store.undo()) depth++;
  for (let i = 0; i < depth; i++) harness.store.redo();
  return depth;
}

function renderPanel(harness: LibraryHarness, markingId: string, readOnly = false) {
  renderLive(harness, (project) => {
    const marking = project.markings.find((m) => m.id === markingId);
    const image = project.containers.find((i) => i.id === marking?.containerId);
    if (!marking || !image) return null;
    return (
      <MarkingPanel
        project={project}
        marking={marking}
        image={image}
        readOnly={readOnly || harness.store.locked.value}
        onDelete={() => undefined}
        onGoToAnnotation={() => undefined}
      />
    );
  });
  return userEvent.setup();
}

const fitButton = () =>
  screen.queryByRole<HTMLButtonElement>('button', { name: t('fit.action') });

describe('Details: Fit to materialization', () => {
  it('shows the button only on a marking whose size differs, and fits its tree in one undo entry', async () => {
    const { harness, first } = await scene();
    const fitted = stale(harness, first);
    const staleRect = rectOf(harness, first);
    const user = renderPanel(harness, first);
    await user.click(fitButton()!);
    expect(harness.ui.toast.value).toBe(t('fit.done'));
    expect(rectOf(harness, first)).toEqual(fitted);
    // The pending item is gone, and so is the button (Details re-renders on the new project).
    expect(fitButton()).toBeNull();
    expect(undoDepth(harness)).toBe(1);
    harness.store.undo();
    expect(rectOf(harness, first)).toEqual(staleRect);
  });

  it('a marking laid out has no button, nor a leaf that cannot differ', async () => {
    const { harness, column, leaf } = await scene();
    renderPanel(harness, column);
    expect(fitButton()).toBeNull();
    cleanup();
    renderPanel(harness, leaf);
    expect(fitButton()).toBeNull();
  });

  it('only the marking that differs has the button: its container and its sibling do not, and Fit leaves the sibling alone', async () => {
    const { harness, column, first, second } = await scene();
    const fitted = stale(harness, first);
    const secondBefore = rectOf(harness, second);
    // The column keeps its own size (it is the layout's), so it has no pending item and no button.
    renderPanel(harness, column);
    expect(fitButton()).toBeNull();
    cleanup();
    renderPanel(harness, second);
    expect(fitButton()).toBeNull();
    cleanup();
    const user = renderPanel(harness, first);
    await user.click(fitButton()!);
    expect(rectOf(harness, first)).toEqual(fitted);
    expect(rectOf(harness, second)).toEqual(secondBefore);
    expect(undoDepth(harness)).toBe(1);
  });

  it('read-only: the button is disabled', async () => {
    const { harness, first } = await scene();
    stale(harness, first);
    harness.store.load(harness.project(), { readOnly: true });
    renderPanel(harness, first);
    expect(fitButton()!.disabled).toBe(true);
  });

  it('shows the warnings of the layout in the notice', async () => {
    const { harness, first } = await scene();
    stale(harness, first);
    vi.spyOn(harness.actions, 'fitToMaterialization').mockReturnValue({
      ok: true,
      value: [
        {
          key: 'arrange.overflow',
          params: { label: 'Column' },
          fallback: 'does not fit',
        },
        {
          key: 'arrange.overflow',
          params: { label: 'Other' },
          fallback: 'other',
        },
      ] as never,
    });
    const user = renderPanel(harness, first);
    await user.click(fitButton()!);
    expect(String(harness.ui.toast.value)).toContain('2');
  });
});

describe('Canvas menu: Fit to materialization', () => {
  function renderMenu(harness: LibraryHarness) {
    render(
      <EditorContext.Provider value={harness.context}>
        <CanvasContextMenu />
      </EditorContext.Provider>,
    );
    return userEvent.setup();
  }

  it('offers the item on a marking whose size differs; it fits in one undo entry and closes the menu', async () => {
    const { harness, first } = await scene();
    const fitted = stale(harness, first);
    const user = renderMenu(harness);
    harness.ui.canvasMenu.value = { x: 10, y: 10, target: { kind: 'm', id: first } };
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: t('fit.action') }));
    expect(harness.ui.canvasMenu.value).toBeNull();
    expect(harness.ui.toast.value).toBe(t('fit.done'));
    expect(rectOf(harness, first)).toEqual(fitted);
    expect(undoDepth(harness)).toBe(1);
  });

  it('does not offer the item on a marking that already is its materialization', async () => {
    const { harness, column, leaf } = await scene();
    renderMenu(harness);
    for (const id of [column, leaf]) {
      harness.ui.canvasMenu.value = { x: 10, y: 10, target: { kind: 'm', id } };
      const menu = await screen.findByRole('menu');
      expect(within(menu).queryByRole('menuitem', { name: t('fit.action') })).toBeNull();
      harness.ui.canvasMenu.value = null;
    }
  });
});

describe('Incomplete: Fit all to materialization', () => {
  const fitAll = () =>
    screen.queryByRole<HTMLButtonElement>('button', { name: t('fit.all') });
  const renderIncomplete = (harness: LibraryHarness) =>
    render(
      <EditorContext.Provider value={harness.context}>
        <IncompleteView onGoToAnnotation={vi.fn()} />
      </EditorContext.Provider>,
    );

  it('is not shown while every tree is its materialization', async () => {
    const { harness } = await scene();
    renderIncomplete(harness);
    expect(fitAll()).toBeNull();
  });

  it('has no Fit all in View (Edit-only)', async () => {
    const { harness, first } = await scene();
    const project = harness.project();
    harness.store.load({
      ...project,
      markings: project.markings.map((m) =>
        m.id === first ? { ...m, rect: { ...m.rect, width: m.rect.width + 25 } } : m,
      ),
    });
    renderIncomplete(harness);
    expect(fitAll()).not.toBeNull();
    cleanup();
    setEditing(harness.ui, false);
    renderIncomplete(harness);
    expect(fitAll()).toBeNull();
  });

  it('fits every differing tree in a single undo entry and then disappears', async () => {
    const { harness, first, second, leaf } = await scene();
    const fittedFirst = rectOf(harness, first);
    const fittedSecond = rectOf(harness, second);
    // Two markings out of the layout (a project edited outside): one load with both.
    const project = harness.project();
    harness.store.load({
      ...project,
      markings: project.markings.map((m) =>
        m.id === first || m.id === second
          ? { ...m, rect: { ...m.rect, width: m.rect.width + 25 } }
          : m,
      ),
    });
    const leafBefore = rectOf(harness, leaf);
    const user = userEvent.setup();
    renderIncomplete(harness);
    expect(fitAll()).not.toBeNull();
    await user.click(fitAll()!);
    expect(rectOf(harness, first)).toEqual(fittedFirst);
    expect(rectOf(harness, second)).toEqual(fittedSecond);
    expect(rectOf(harness, leaf)).toEqual(leafBefore);
    expect(undoDepth(harness)).toBe(1);
    expect(harness.ui.toast.value).toBe(t('fit.allDone', { count: 2 }));
    expect(fitAll()).toBeNull();
  });

  it('read-only: the button is disabled', async () => {
    const { harness, first } = await scene();
    stale(harness, first);
    harness.store.load(harness.project(), { readOnly: true });
    renderIncomplete(harness);
    expect(fitAll()!.disabled).toBe(true);
  });

  it('with a perspective open it is disabled with the Main-only hint', async () => {
    const { harness, first } = await scene();
    const applied = harness.store.apply((p) => ({
      ...p,
      perspectives: [viewOf(p, { id: 'V', root: 'I1', at: { x: 0, y: 0 } })],
    }));
    expect(applied.ok).toBe(true);
    stale(harness, first);
    expect(harness.context.session.perspective.open('V')).toBe(true);
    renderIncomplete(harness);
    expect(fitAll()!.disabled).toBe(true);
    expect(fitAll()!.getAttribute('title')).toBe(t('perspective.principalOnly'));
  });
});

describe('Arrange is gone', () => {
  function Probe() {
    useEditorShortcuts(
      { current: null, show: vi.fn(), close: vi.fn() } as unknown as EditorDialogs,
      { exportProject: vi.fn(), closeProject: vi.fn() } as unknown as ProjectCommands,
    );
    return null;
  }

  it('the shortcut table has no Arrange entry and Alt+Shift+A does nothing', async () => {
    expect(Object.keys(SHORTCUT_LABELS)).not.toContain('arrange');
    const { harness, column, first } = await scene();
    stale(harness, first);
    const before = harness.project();
    harness.ui.selection.value = { kind: 'marking', id: column };
    render(
      <EditorContext.Provider value={harness.context}>
        <Probe />
      </EditorContext.Provider>,
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'A',
        code: 'KeyA',
        altKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(harness.project()).toBe(before);
    expect(harness.ui.toast.value).toBeNull();
  });

  it('the shortcuts list has no Arrange row', () => {
    const rows = shortcutGroups().flatMap((g) => g.rows.map((row) => row.label));
    expect(rows.filter((label) => /arrange/i.test(label))).toEqual([]);
  });

  it('Details and the canvas menu have no Arrange control', async () => {
    const { harness, column, first } = await scene();
    stale(harness, first);
    const user = renderPanel(harness, column);
    expect(screen.queryByRole('button', { name: /arrange/i })).toBeNull();
    cleanup();
    render(
      <EditorContext.Provider value={harness.context}>
        <CanvasContextMenu />
      </EditorContext.Provider>,
    );
    harness.ui.canvasMenu.value = { x: 10, y: 10, target: { kind: 'm', id: column } };
    const menu = await screen.findByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: /arrange/i })).toBeNull();
    void user;
  });
});

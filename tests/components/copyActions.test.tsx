import { act, cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTabCopy, copyItemsToTab } from '../../src/app/itemClipboard';
import type { CanvasController } from '../../src/canvas/CanvasController';
import { parseRef } from '../../src/model';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { selectItems } from '../../src/store/ui';
import { showToolWindow } from '../../src/store/toolWindows';
import { CanvasContextMenu } from '../../src/ui/CanvasContextMenu';
import { EditorContext } from '../../src/ui/EditorContext';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { MarkingTree } from '../../src/ui/MarkingTree';
import { SelectionPanel } from '../../src/ui/SelectionPanel';
import { sampleProject } from '../model/fixtures';
import { r, raw, structureProject } from '../support/structureFixtures';
import { createHarness, renderLive, type Harness } from './harness';

// Stage 3a.2: "Copy reference" and "Copy crop" in the menus of the Tree, of the Details and of the
// canvas. They only exist in projects opened from a folder (the harness one is named "projeto").
// pt-BR kept: shared fixture data asserted by tests/model (sampleProject names 'Maçaneta', 'images/frente.jpg' and the harness folder 'projeto')

beforeEach(() => {
  locale.value = 'en-US';
  showToolWindow('tree');
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'clipboard');
});

/**
 * `userEvent.setup()` installs its own clipboard in `navigator.clipboard`:
 * the mock goes in after it.
 */
function setupClipboard() {
  const user = userEvent.setup();
  const writeText = vi.fn((text: string) => {
    void text;
    return Promise.resolve();
  });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText, write: vi.fn(() => Promise.resolve()) },
    configurable: true,
  });
  return { user, writeText };
}

/** Removes the folder name from the storage: the project becomes "outside a folder". */
function makeNotAFolder(harness: Harness) {
  Object.defineProperty(harness.context.session.storage, 'folderName', {
    value: undefined,
    configurable: true,
  });
}

const copied = (writeText: { mock: { calls: string[][] } }, call = 0) =>
  parseRef(writeText.mock.calls[call]?.[0] ?? '');

function renderTree(harness: Harness) {
  return renderLive(harness, (p) => (
    <MarkingTree project={p} selection={null} onSelect={() => undefined} />
  ));
}

describe('Tree row menu', () => {
  it('copies the marking reference', async () => {
    const { user, writeText } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderTree(harness);

    await user.click(
      screen.getByRole('button', { name: t('copy.itemActions', { name: 'Maçaneta' }) }),
    );
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: t('copy.crop') })).toBeTruthy();
    await user.click(within(menu).getByRole('menuitem', { name: t('copy.reference') }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copied(writeText)).toEqual({ project: 'projeto', kind: 'm', code: 'm2' });
    // The menu closes on choosing.
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the image only offers the reference (the crop belongs to the marking)', async () => {
    const { user, writeText } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderTree(harness);

    await user.click(
      screen.getByRole('button', {
        name: t('copy.itemActions', { name: 'images/frente.jpg' }),
      }),
    );
    const menu = screen.getByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: t('copy.crop') })).toBeNull();
    await user.click(within(menu).getByRole('menuitem', { name: t('copy.reference') }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copied(writeText)).toMatchObject({ kind: 'i', code: 'i2' });
  });

  it('outside a folder, the Tree has no reference: the image has Copy, Paste, Duplicate and Wrap', async () => {
    const harness = createHarness(sampleProject());
    makeNotAFolder(harness);
    renderTree(harness);
    // The image does not copy outside a folder, but its ⋯ brings the Wrap (the image is a container).
    await userEvent.click(
      screen.getByRole('button', {
        name: t('copy.itemActions', { name: 'images/frente.jpg' }),
      }),
    );
    const imageMenu = screen.getByRole('menu');
    expect(
      within(imageMenu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual([
      `${t('copy.item')}Ctrl+C`,
      `${t('copy.paste')}Ctrl+V`,
      `${t('copy.duplicate')}Ctrl+D`,
      t('mirror.create'),
      t('export.image.action'),
      t('cite.insert'),
      t('comments.comment'),
      `${t('multi.wrap')}Ctrl+G`,
    ]);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(
      screen.getByRole('button', { name: t('copy.itemActions', { name: 'Maçaneta' }) }),
    );
    const menu = screen.getByRole('menu');
    expect(
      within(menu).queryByRole('menuitem', { name: t('copy.reference') }),
    ).toBeNull();
    expect(
      within(menu).getByRole('menuitem', { name: t('multi.selectWithContents') }),
    ).toBeTruthy();
  });
});

describe('Details', () => {
  function renderMarking(harness: Harness, id: string) {
    renderLive(harness, (p) => {
      const m = p.markings.find((x) => x.id === id);
      const image = p.containers.find((i) => i.id === m?.containerId);
      if (!m || !image) return null;
      return (
        <MarkingPanel
          project={p}
          marking={m}
          image={image}
          readOnly={false}
          onDelete={() => undefined}
          onGoToAnnotation={() => undefined}
        />
      );
    });
  }

  it('the marking has copy reference and copy crop next to the ID', async () => {
    const { user, writeText } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderMarking(harness, 'M2');
    expect(screen.getAllByRole('button', { name: t('copy.crop') })).toHaveLength(1);
    // The first one is the marking's; the others belong to its annotations.
    await user.click(screen.getAllByRole('button', { name: t('copy.reference') })[0]!);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copied(writeText)).toMatchObject({ kind: 'm', code: 'm2' });
  });

  it('each annotation card copies its reference', async () => {
    const { user, writeText } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderMarking(harness, 'M1');
    const card = document.querySelector('[data-annotation="A1"]') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: t('copy.reference') }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copied(writeText)).toMatchObject({ kind: 'a', code: 'a1' });
    expect(within(card).queryByRole('button', { name: t('copy.crop') })).toBeNull();
  });

  it('the image only has copy reference', async () => {
    const { user, writeText } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderLive(harness, (p) => {
      const image = p.containers[0];
      return image ? (
        <SelectionPanel
          image={image}
          display={undefined}
          readOnly={false}
          busy={false}
          onReplace={() => undefined}
          onDelete={() => undefined}
        />
      ) : null;
    });
    expect(screen.queryByRole('button', { name: t('copy.crop') })).toBeNull();
    await user.click(screen.getByRole('button', { name: t('copy.reference') }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copied(writeText)).toMatchObject({ kind: 'i', code: 'i1' });
  });

  it('outside a folder, the Details does not offer copy', () => {
    const harness = createHarness(sampleProject());
    makeNotAFolder(harness);
    renderMarking(harness, 'M2');
    expect(screen.queryByRole('button', { name: t('copy.reference') })).toBeNull();
    expect(screen.queryByRole('button', { name: t('copy.crop') })).toBeNull();
  });
});

describe('canvas context menu', () => {
  function renderMenu(harness: Harness) {
    return render(
      <EditorContext.Provider value={harness.context}>
        <CanvasContextMenu />
      </EditorContext.Provider>,
    );
  }

  it('does not appear without `canvasMenu`', () => {
    renderMenu(createHarness(sampleProject()));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens with both actions for a marking and copies on choosing', async () => {
    const { user, writeText } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderMenu(harness);
    harness.ui.canvasMenu.value = { x: 40, y: 60, target: { kind: 'm', id: 'M3' } };

    const menu = await screen.findByRole('menu', { name: t('copy.canvasMenu') });
    expect(within(menu).getByRole('menuitem', { name: t('copy.crop') })).toBeTruthy();
    await user.click(within(menu).getByRole('menuitem', { name: t('copy.reference') }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(copied(writeText)).toMatchObject({ kind: 'm', code: 'm3' });
    expect(harness.ui.canvasMenu.value).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('for an image, only the reference', async () => {
    setupClipboard();
    const harness = createHarness(sampleProject());
    renderMenu(harness);
    harness.ui.canvasMenu.value = { x: 5, y: 5, target: { kind: 'i', id: 'I1' } };
    const menu = await screen.findByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: t('copy.crop') })).toBeNull();
    expect(
      within(menu).getByRole('menuitem', { name: t('copy.reference') }),
    ).toBeTruthy();
  });

  it('closes with Esc and with a click outside', async () => {
    const { user } = setupClipboard();
    const harness = createHarness(sampleProject());
    renderMenu(harness);
    harness.ui.canvasMenu.value = { x: 5, y: 5, target: { kind: 'm', id: 'M1' } };
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    expect(harness.ui.canvasMenu.value).toBeNull();

    harness.ui.canvasMenu.value = { x: 5, y: 5, target: { kind: 'm', id: 'M1' } };
    await screen.findByRole('menu');
    await user.click(document.body);
    expect(harness.ui.canvasMenu.value).toBeNull();
  });

  it('outside a folder, the menus keep Copy, Paste and Duplicate but not the reference', async () => {
    const harness = createHarness(sampleProject());
    makeNotAFolder(harness);
    renderMenu(harness);
    harness.ui.canvasMenu.value = { x: 5, y: 5, target: { kind: 'i', id: 'I1' } };
    const imageItems = await screen.findAllByRole('menuitem');
    // Citing in the thread also works outside a folder (Comment belongs to the canvas comment menu).
    expect(imageItems.map((i) => i.textContent)).toEqual([
      `${t('copy.item')}Ctrl+C`,
      `${t('copy.paste')}Ctrl+V`,
      `${t('copy.duplicate')}Ctrl+D`,
      t('mirror.create'),
      t('export.image.action'),
      t('cite.insert'),
      `${t('multi.wrap')}Ctrl+G`,
      // Move to page (PG2): a root with a single page shows it disabled, with the hint.
      t('page.move.menu'),
    ]);
    harness.ui.canvasMenu.value = null;
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    harness.ui.canvasMenu.value = { x: 5, y: 5, target: { kind: 'm', id: 'M1' } };
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual([
      `${t('copy.item')}Ctrl+C`,
      `${t('copy.paste')}Ctrl+V`,
      `${t('copy.duplicate')}Ctrl+D`,
      // "Export image…" needs no folder (it saves a file, not a reference).
      t('export.image.action'),
      t('cite.insert'),
      t('multi.selectWithContents'),
      // Wrap (EV1): the new menu entry, with the shortcut.
      `${t('multi.wrap')}Ctrl+G`,
    ]);
  });
});

describe('"Export image…" in the canvas menu', () => {
  function renderMenu(harness: Harness) {
    return render(
      <EditorContext.Provider value={harness.context}>
        <CanvasContextMenu />
      </EditorContext.Provider>,
    );
  }
  const exportItem = (menu: HTMLElement) =>
    within(menu).getByRole('menuitem', { name: t('export.image.action') });

  async function openOn(harness: Harness, id: string, kind: 'm' | 'i' = 'm') {
    harness.ui.canvasMenu.value = { x: 5, y: 5, target: { kind, id } };
    return screen.findByRole('menu', { name: t('copy.canvasMenu') });
  }

  it('is enabled for a marking on an image with a file', async () => {
    setupClipboard();
    const harness = createHarness(sampleProject());
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'M2'));
    expect((item as HTMLButtonElement).disabled).toBe(false);
    expect(item.getAttribute('title')).toBeNull();
  });

  it('also shows outside a folder', async () => {
    const harness = createHarness(sampleProject());
    makeNotAFolder(harness);
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'M2'));
    expect((item as HTMLButtonElement).disabled).toBe(false);
  });

  it('is offered for a container, with or without a file', async () => {
    const harness = createHarness(sampleProject());
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'I1', 'i'));
    expect((item as HTMLButtonElement).disabled).toBe(false);
    expect(item.getAttribute('title')).toBeNull();
  });

  it('is disabled, with the reason, for a container that is only in the proposal', async () => {
    const harness = createHarness(sampleProject());
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'I-NEW', 'i'));
    expect((item as HTMLButtonElement).disabled).toBe(true);
    expect(item.getAttribute('title')).toBe(t('export.image.notInProject'));
  });

  it('is enabled for a component on the canvas', async () => {
    const harness = createHarness(
      structureProject([raw('C1', r(0, 0, 100, 50), { container: null })], ['C1']),
    );
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'C1'));
    expect((item as HTMLButtonElement).disabled).toBe(false);
  });

  it('is disabled, with the reason, for markings of different images', async () => {
    const harness = createHarness(sampleProject());
    selectItems(harness.ui, [
      { kind: 'marking', id: 'M1' },
      { kind: 'marking', id: 'M4' },
    ]);
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'M1'));
    expect((item as HTMLButtonElement).disabled).toBe(true);
    expect(item.getAttribute('title')).toBe(t('export.image.differentImages'));
  });

  it('stays enabled with a locked marking and in read-only', async () => {
    const harness = createHarness(sampleProject(), true);
    harness.actions.setMarkingLocked('M2', true);
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'M2'));
    expect((item as HTMLButtonElement).disabled).toBe(false);
  });

  it('is disabled with the "not drawn" reason for a plain canvas marking', async () => {
    const harness = createHarness(sampleProject());
    harness.actions.setMarkingLocked('M2', false);
    // A plain marking on the canvas (no container, not a component): nothing is drawn.
    harness.store.apply((p) => ({
      ...p,
      markings: p.markings.map((m) => (m.id === 'M4' ? { ...m, containerId: null } : m)),
    }));
    renderMenu(harness);
    const item = exportItem(await openOn(harness, 'M4'));
    expect((item as HTMLButtonElement).disabled).toBe(true);
    expect(item.getAttribute('title')).toBe(t('export.image.notDrawn'));
  });

  it('exports on click and closes the menu', async () => {
    const harness = createHarness(sampleProject());
    const readImage = vi
      .spyOn(harness.context.session, 'readImage')
      .mockResolvedValue(new Blob(['x']));
    Reflect.deleteProperty(globalThis, 'showSaveFilePicker');
    const user = userEvent.setup();
    renderMenu(harness);
    await user.click(exportItem(await openOn(harness, 'M2')));
    expect(harness.ui.canvasMenu.value).toBeNull();
    await waitFor(() => expect(readImage).toHaveBeenCalledWith('images/lateral.jpg'));
  });
});

// Stage #3249, phase CP6 (decision 16): Copy, Paste and Duplicate in the item menus and Paste in the empty-place menu.
describe('copy, paste and duplicate menu items', () => {
  const names = (menu: HTMLElement) =>
    within(menu)
      .getAllByRole('menuitem')
      .map((b) => b.textContent ?? '');

  function setup(options: { readOnly?: boolean; editing?: boolean } = {}) {
    clearTabCopy();
    const harness = createHarness(sampleProject(), options.readOnly ?? false, {
      editing: options.editing ?? true,
    });
    const canvas = {
      canvasPointAt: vi.fn(() => ({ x: 4000, y: 3000 })),
      viewportCenter: vi.fn(() => ({ x: 3000, y: 2500 })),
      revealSelection: vi.fn(),
      isInteracting: vi.fn(() => false),
    };
    harness.context.canvas.current = canvas as unknown as CanvasController;
    return { harness, canvas };
  }

  const openMenu = (
    harness: Harness,
    target: { kind: 'i' | 'm' | 'arrow'; id: string } | null,
  ) =>
    act(() => {
      harness.ui.canvasMenu.value = { x: 120, y: 80, target };
    });
  const renderMenu = (harness: Harness) =>
    render(
      <EditorContext.Provider value={harness.context}>
        <CanvasContextMenu />
      </EditorContext.Provider>,
    );

  it('puts Copy, Paste and Duplicate before Copy reference, with or without a folder', () => {
    const { harness } = setup();
    renderMenu(harness);
    openMenu(harness, { kind: 'm', id: 'M3' });
    const list = names(screen.getByRole('menu'));
    const at = (label: string) => list.findIndex((n) => n.startsWith(label));
    expect(at(t('copy.item'))).toBe(0);
    expect(at(t('copy.paste'))).toBe(1);
    expect(at(t('copy.duplicate'))).toBe(2);
    expect(at(t('copy.reference'))).toBe(3);
    cleanup();

    const bare = setup();
    makeNotAFolder(bare.harness);
    renderMenu(bare.harness);
    openMenu(bare.harness, { kind: 'i', id: 'I1' });
    const bareList = names(screen.getByRole('menu'));
    expect(bareList.slice(0, 3).map((n) => n.replace(/Ctrl\+\w$/, ''))).toEqual([
      t('copy.item'),
      t('copy.paste'),
      t('copy.duplicate'),
    ]);
    expect(bareList.some((n) => n.startsWith(t('copy.reference')))).toBe(false);
  });

  it('has none of them on an arrow', () => {
    const { harness } = setup();
    renderMenu(harness);
    openMenu(harness, { kind: 'arrow', id: 'S1' });
    expect(
      screen.queryByRole('menuitem', { name: new RegExp(t('copy.paste')) }),
    ).toBeNull();
  });

  it('offers Paste in the empty-place menu, disabled with its reason until something is copied', () => {
    const { harness } = setup();
    renderMenu(harness);
    openMenu(harness, null);
    const paste = screen.getByRole('menuitem', { name: new RegExp(t('copy.paste')) });
    expect((paste as HTMLButtonElement).disabled).toBe(true);
    expect(paste.getAttribute('title')).toBe(t('paste.nothing'));
  });

  it("Paste is enabled with another project's copy", async () => {
    const { harness } = setup();
    selectItems(harness.ui, [{ kind: 'marking', id: 'M3' }]);
    await copyItemsToTab(harness.context);
    cleanup();
    const base = sampleProject();
    const other = createHarness(
      { ...base, project: { ...base.project, id: 'another-project' } },
      false,
      { editing: true, copyId: 'other' },
    );
    renderMenu(other);
    openMenu(other, null);
    const paste = screen.getByRole('menuitem', { name: new RegExp(t('copy.paste')) });
    expect((paste as HTMLButtonElement).disabled).toBe(false);
    expect(paste.getAttribute('title')).toBeNull();
  });

  it('pastes at the click point from the empty-place menu', async () => {
    const { harness, canvas } = setup();
    const user = userEvent.setup();
    selectItems(harness.ui, [{ kind: 'marking', id: 'M3' }]);
    await copyItemsToTab(harness.context);
    selectItems(harness.ui, []);
    const before = harness.project().markings.length;
    renderMenu(harness);
    openMenu(harness, null);

    await user.click(screen.getByRole('menuitem', { name: new RegExp(t('copy.paste')) }));

    expect(canvas.canvasPointAt).toHaveBeenCalledWith(120, 80);
    await waitFor(() => expect(harness.project().markings).toHaveLength(before + 1));
    expect(harness.ui.canvasMenu.value).toBeNull();
  });

  it('Duplicate acts on the item alone when it is outside the selection', async () => {
    const { harness } = setup();
    const user = userEvent.setup();
    selectItems(harness.ui, [{ kind: 'marking', id: 'M1' }]);
    const before = harness.project().markings.length;
    renderMenu(harness);
    openMenu(harness, { kind: 'm', id: 'M3' });

    await user.click(
      screen.getByRole('menuitem', { name: new RegExp(t('copy.duplicate')) }),
    );

    await waitFor(() => expect(harness.project().markings).toHaveLength(before + 1));
    expect(harness.project().markings.filter((m) => m.name === 'Fechadura')).toHaveLength(
      2,
    );
  });

  it('hides Paste and Duplicate in View and disables them when read-only', () => {
    const view = setup({ editing: false });
    renderMenu(view.harness);
    openMenu(view.harness, { kind: 'm', id: 'M3' });
    expect(
      screen.getByRole('menuitem', { name: new RegExp(`^${t('copy.item')}(Ctrl|$)`) }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('menuitem', { name: new RegExp(t('copy.paste')) }),
    ).toBeNull();
    expect(
      screen.queryByRole('menuitem', { name: new RegExp(t('copy.duplicate')) }),
    ).toBeNull();
    cleanup();

    const locked = setup({ readOnly: true });
    renderMenu(locked.harness);
    openMenu(locked.harness, { kind: 'm', id: 'M3' });
    for (const key of ['copy.paste', 'copy.duplicate'] as const) {
      const item = screen.getByRole('menuitem', { name: new RegExp(t(key)) });
      expect((item as HTMLButtonElement).disabled).toBe(true);
    }
  });
});

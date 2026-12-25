import { cleanup, render, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorDialogs } from '../../src/app/EditorDialogs';
import type {
  EditorDialog,
  EditorDialogs as Dialogs,
} from '../../src/app/useEditorDialogs';
import { t } from '../../src/i18n';
import { selectItems } from '../../src/store/ui';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { createHarness, type Harness } from '../components/harness';
import { sampleProject } from '../model/fixtures';
import { createMarking, createMirror, type Project } from '../../src/model';
import { pagesProject } from '../store/pageHarness';

// Delete confirmation: when there are locked items inside, it says how many will be
// deleted along (the lock protects the item, it does not prevent deleting the parent).

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function open(harness: Harness, current: EditorDialog) {
  // As in the editor, closing removes the dialog from the screen (it is not redrawn with the item already deleted).
  const close = vi.fn(() => cleanup());
  const dialogs = {
    current,
    show: vi.fn(),
    close,
    requestDeleteImage: vi.fn(),
    requestDeleteMarking: vi.fn(),
  } as unknown as Dialogs;
  render(
    <EditorContext.Provider value={harness.context}>
      <EditorDialogs dialogs={dialogs} />
    </EditorContext.Provider>,
  );
  const dialog = within(document.querySelector('dialog') as HTMLElement);
  return { dialog, close };
}

const marking = (h: Harness, id: string) => {
  const found = h.project().markings.find((m) => m.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe('confirm marking deletion', () => {
  it('without locked items inside, there is no warning', () => {
    const harness = createHarness(sampleProject());
    const { dialog } = open(harness, {
      kind: 'deleteMarking',
      marking: marking(harness, 'M1'),
    });
    expect(dialog.getByText(/will be deleted with 2 inner marking/)).toBeTruthy();
    expect(dialog.queryByRole('alert', { hidden: true })).toBeNull();
  });

  it('warns about the references that will break when an annotation of the marking is a target', () => {
    const base = sampleProject();
    const project = {
      ...base,
      annotations: base.annotations.map((a) =>
        a.id === 'A4' ? { ...a, values: { target: { annotationId: 'A3' } } } : a,
      ),
    };
    const harness = createHarness(project);
    const { dialog } = open(harness, {
      kind: 'deleteMarking',
      marking: marking(harness, 'M1'),
    });
    expect(dialog.getByText(t('ref.deleteMarking', { count: 1 }))).toBeTruthy();
  });

  it('without references to the marking annotations, there is no references warning', () => {
    const harness = createHarness(sampleProject());
    const { dialog } = open(harness, {
      kind: 'deleteMarking',
      marking: marking(harness, 'M1'),
    });
    expect(dialog.queryByText(/reference/)).toBeNull();
  });

  it('with locked descendants, warns how many will be deleted along', () => {
    const harness = createHarness(sampleProject());
    harness.actions.setMarkingLocked('M2', true);
    harness.actions.setMarkingLocked('M3', true);
    const { dialog } = open(harness, {
      kind: 'deleteMarking',
      marking: marking(harness, 'M1'),
    });
    const warning = dialog.getByRole('alert', { hidden: true });
    expect(warning.textContent).toBe(t('lock.deleteWarning', { locked: 2 }));
    expect(warning.textContent).toContain('2');
  });

  it('only counts the locked descendants of the item, not of other markings', () => {
    const harness = createHarness(sampleProject());
    harness.actions.setMarkingLocked('M3', true);
    const { dialog } = open(harness, {
      kind: 'deleteMarking',
      marking: marking(harness, 'M2'),
    });
    expect(dialog.getByRole('alert', { hidden: true }).textContent).toBe(
      t('lock.deleteWarning', { locked: 1 }),
    );
  });

  it('confirming deletes the parent with the locked ones and clears the selection', async () => {
    const harness = createHarness(sampleProject());
    harness.actions.setMarkingLocked('M3', true);
    harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const { dialog, close } = open(harness, {
      kind: 'deleteMarking',
      marking: marking(harness, 'M1'),
    });
    await userEvent.click(
      dialog.getByRole('button', { name: t('common.delete'), hidden: true }),
    );
    expect(close).toHaveBeenCalled();
    expect(harness.project().markings.map((m) => m.id)).toEqual(['M4']);
    expect(harness.ui.selection.value).toBeNull();
  });
});

describe('confirm image deletion', () => {
  it('without locked markings, there is no warning', () => {
    const harness = createHarness(sampleProject());
    const { dialog } = open(harness, {
      kind: 'deleteImage',
      image: harness.project().containers[0]!,
    });
    expect(dialog.queryByRole('alert', { hidden: true })).toBeNull();
  });

  it('with locked markings, warns how many will be deleted along', () => {
    const harness = createHarness(sampleProject());
    harness.actions.setImageMarkingsLocked('I1', true);
    const { dialog } = open(harness, {
      kind: 'deleteImage',
      image: harness.project().containers[0]!,
    });
    expect(dialog.getByRole('alert', { hidden: true }).textContent).toBe(
      t('lock.deleteWarning', { locked: 3 }),
    );
  });

  it('the locked image itself never asks for confirmation, but the action would still be refused', async () => {
    const harness = createHarness(sampleProject());
    harness.actions.setImageLocked('I2', true);
    expect(harness.actions.removeContainer('I2')).toEqual({ ok: false, error: 'locked' });
  });
});

// Stage 8 (8.3), F10: destructive confirmations are alertdialog, described by the body; the
// aspect ratio question (non-destructive) remains a regular dialog.
describe('role of the confirmations', () => {
  it('deleting the marking is an alertdialog described by the body', () => {
    const harness = createHarness(sampleProject());
    open(harness, { kind: 'deleteMarking', marking: marking(harness, 'M1') });
    const el = document.querySelector('dialog') as HTMLElement;
    expect(el.getAttribute('role')).toBe('alertdialog');
    const body = document.getElementById(el.getAttribute('aria-describedby') ?? '');
    expect(body?.textContent).toMatch(/will be deleted/);
  });

  it('closing without saving too', () => {
    open(createHarness(sampleProject()), { kind: 'confirmClose' });
    expect(document.querySelector('dialog')?.getAttribute('role')).toBe('alertdialog');
  });

  it('the image aspect ratio is not', () => {
    open(createHarness(sampleProject()), {
      kind: 'aspect',
      change: { from: { width: 10, height: 10 }, to: { width: 20, height: 10 } },
      resolve: () => undefined,
    } as EditorDialog);
    expect(document.querySelector('dialog')?.hasAttribute('role')).toBe(false);
  });
});

describe('confirm selection deletion', () => {
  it('shows the summed impact and deletes everything in one undo entry', async () => {
    const harness = createHarness(sampleProject());
    harness.actions.setMarkingLocked('M3', true);
    const items = [
      { kind: 'marking', id: 'M1' },
      { kind: 'image', id: 'I2' },
    ] as const;
    selectItems(harness.ui, items);
    const { dialog, close } = open(harness, { kind: 'deleteItems', items });
    expect(
      dialog.getByText(
        t('multi.deleteMessage', { markings: 4, containers: 1, annotations: 4 }),
      ),
    ).toBeTruthy();
    expect(dialog.getByRole('alert', { hidden: true }).textContent).toBe(
      t('lock.deleteWarning', { locked: 1 }),
    );
    await userEvent.click(
      dialog.getByRole('button', { name: t('common.delete'), hidden: true }),
    );
    expect(close).toHaveBeenCalled();
    expect(harness.project().markings).toHaveLength(0);
    expect(harness.project().containers.map((c) => c.id)).toEqual(['I1']);
    expect(harness.ui.selection.value).toBeNull();
    harness.store.undo();
    expect(harness.project().markings).toHaveLength(4);
  });
});

describe('paste image dialog (#2721, CE3)', () => {
  function openPaste() {
    const resolve = vi.fn();
    const harness = createHarness(sampleProject());
    const result = open(harness, {
      kind: 'pasteImage',
      containerId: 'I1',
      file: new File(['x'], 'img.png', { type: 'image/png' }),
      resolve,
    } as EditorDialog);
    return { ...result, resolve };
  }

  it('has Cancel, Add as new and Replace the selected image, with the container label', () => {
    const { dialog } = openPaste();
    expect(dialog.getByText(t('image.pasteTitle'))).toBeTruthy();
    expect(dialog.getByRole('button', { name: t('common.cancel') })).toBeTruthy();
    expect(dialog.getByRole('button', { name: t('image.pasteAdd') })).toBeTruthy();
    expect(dialog.getByRole('button', { name: t('image.pasteReplace') })).toBeTruthy();
    expect(dialog.getByText(/images\/lateral\.jpg/)).toBeTruthy();
  });

  it('Replace answers "replace" and closes', async () => {
    const { dialog, resolve, close } = openPaste();
    await userEvent.click(dialog.getByRole('button', { name: t('image.pasteReplace') }));
    expect(resolve).toHaveBeenCalledWith('replace');
    expect(close).toHaveBeenCalled();
  });

  it('Add as new answers "add"', async () => {
    const { dialog, resolve } = openPaste();
    await userEvent.click(dialog.getByRole('button', { name: t('image.pasteAdd') }));
    expect(resolve).toHaveBeenCalledWith('add');
  });

  it('Cancel answers null', async () => {
    const { dialog, resolve } = openPaste();
    await userEvent.click(dialog.getByRole('button', { name: t('common.cancel') }));
    expect(resolve).toHaveBeenCalledWith(null);
  });

  it('Replace is the default focus', () => {
    openPaste();
    expect(document.activeElement?.textContent).toBe(t('image.pasteReplace'));
  });
});

describe('Settings › Shared folder (stage #4378, SF4, decisions 31 and 32)', () => {
  const sharedSection = () => document.querySelector('[data-shared-status]');

  it('a folder project that is not read-only has the section', () => {
    open(createHarness(sampleProject()), { kind: 'settings' });
    expect(sharedSection()).not.toBeNull();
    expect(sharedSection()?.getAttribute('data-shared-status')).toBe('none');
  });

  it('a read-only folder project has none', () => {
    open(createHarness(sampleProject(), true), { kind: 'settings' });
    expect(sharedSection()).toBeNull();
  });

  it('a local project has none', () => {
    const harness = createHarness(sampleProject());
    const local = {
      ...harness,
      context: { ...harness.context, open: { ...harness.context.open, kind: 'local' } },
    } as unknown as Harness;
    open(local, { kind: 'settings' });
    expect(sharedSection()).toBeNull();
  });

  it('opened at section shared focuses the section heading', () => {
    open(createHarness(sampleProject()), { kind: 'settings', section: 'shared' });
    expect(document.activeElement).toBe(sharedSection()?.querySelector('h3'));
    expect(document.activeElement?.textContent).toBe(t('shared.title'));
  });

  it('opened without a section does not move the focus to it', () => {
    open(createHarness(sampleProject()), { kind: 'settings' });
    expect(document.activeElement).not.toBe(sharedSection()?.querySelector('h3'));
  });
});

describe('mirrors in the delete dialogs (stage #5513, MI6)', () => {
  /** I1 with the mirrors R (same page) and S (page PG2), each with one marking of its own. */
  function mirrored(): Project {
    let p = createMirror(pagesProject(), 'I1', { id: 'R' });
    p = createMirror(p, 'I1', { id: 'S', pageId: 'PG2' });
    for (const containerId of ['R', 'S']) {
      p = createMarking(p, {
        id: `D${containerId}`,
        containerId,
        rect: { x: 10, y: 10, width: 50, height: 50 },
      });
    }
    return p;
  }

  it('deleting an original names its mirrors and their markings', () => {
    const harness = createHarness(mirrored());
    const { dialog } = open(harness, {
      kind: 'deleteImage',
      image: harness.project().containers[0]!,
    });
    expect(
      dialog.getByText(t('mirror.deleteAlso', { mirrors: 2, markings: 2 })),
    ).toBeTruthy();
  });

  it('deleting a selection with an original does too', () => {
    const harness = createHarness(mirrored());
    const { dialog } = open(harness, {
      kind: 'deleteItems',
      items: [
        { kind: 'image', id: 'I1' },
        { kind: 'image', id: 'I2' },
      ],
    });
    expect(
      dialog.getByText(t('mirror.deleteAlso', { mirrors: 2, markings: 2 })),
    ).toBeTruthy();
  });

  it('deleting a page counts the mirrors on other pages', () => {
    const harness = createHarness(mirrored());
    const { dialog } = open(harness, { kind: 'deletePage', id: 'PG1' });
    expect(
      dialog.getByText(t('mirror.deletePageAlso', { mirrors: 1, markings: 1 })),
    ).toBeTruthy();
    // It is said of discarding only: moving the content keeps the mirrors.
    expect(t('mirror.deletePageAlso', { mirrors: 1, markings: 1 })).toContain(
      t('page.delete.discard').replace(/^./, (c) => c.toLowerCase()),
    );
  });

  it('a page without mirrored originals says nothing about mirrors', () => {
    const harness = createHarness(mirrored());
    const { dialog } = open(harness, { kind: 'deletePage', id: 'PG2' });
    expect(dialog.queryByText(/mirror/i)).toBeNull();
  });
});

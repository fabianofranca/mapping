import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTabCopy, copyItemsToTab, tabCopy } from '../../src/app/itemClipboard';
import { duplicateSelection, pasteTabCopy } from '../../src/app/itemPaste';
import type { CanvasController } from '../../src/canvas/CanvasController';
import { t } from '../../src/i18n';
import { peekSelectedItems, selectItems } from '../../src/store/ui';
import { createHarness, type Harness } from '../components/harness';
import { sampleProject } from '../model/fixtures';

// The app side of copy, paste and duplicate (stage #3249, phase CP5): the tab's copy, the target, the point, the
// toasts and the selection after the paste.

const writeText = vi.fn(() => Promise.resolve());

function setup(readOnly = false, editing = true, projectId?: string) {
  const base = sampleProject();
  const project = projectId
    ? { ...base, project: { ...base.project, id: projectId } }
    : base;
  const harness = createHarness(project, readOnly, { editing });
  const canvas = {
    viewportCenter: vi.fn(() => ({ x: 3000, y: 2500 })),
    revealSelection: vi.fn(),
    isInteracting: vi.fn(() => false),
  };
  harness.context.canvas.current = canvas as unknown as CanvasController;
  return { harness, canvas };
}

const select = (h: Harness, ...ids: string[]) =>
  selectItems(
    h.ui,
    ids.map((id) => ({ kind: id.startsWith('I') ? 'image' : 'marking', id })),
  );

beforeEach(() => {
  clearTabCopy();
  writeText.mockClear();
  vi.stubGlobal('navigator', { clipboard: { writeText } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('pasteTabCopy', () => {
  it('pastes the tab copy beside the selected marking and selects the new root', async () => {
    const { harness, canvas } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const before = harness.project().markings.length;

    expect(await pasteTabCopy(harness.context)).toBe(true);

    const project = harness.project();
    expect(project.markings).toHaveLength(before + 1);
    const created = project.markings.find(
      (m) => !sampleProject().markings.some((o) => o.id === m.id),
    );
    expect(created?.name).toBe('Fechadura');
    expect(created?.parentId).toBe(project.markings.find((m) => m.id === 'M3')?.parentId);
    expect(peekSelectedItems(harness.ui)).toEqual([{ kind: 'marking', id: created?.id }]);
    expect(canvas.revealSelection).toHaveBeenCalled();
  });

  it('cascades: a second paste goes beside the first one and gets its own undo entry', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    await pasteTabCopy(harness.context);
    await pasteTabCopy(harness.context);
    expect(harness.project().markings).toHaveLength(sampleProject().markings.length + 2);
    harness.store.undo();
    expect(harness.project().markings).toHaveLength(sampleProject().markings.length + 1);
  });

  it('pastes on the open page canvas with nothing selected', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    selectItems(harness.ui, []);
    expect(await pasteTabCopy(harness.context)).toBe(true);
    const created = harness.project().markings.at(-1);
    expect(created?.containerId).toBeNull();
  });

  it('refuses another project with its toast', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const copy = tabCopy();
    expect(copy).not.toBeNull();
    const other = setup(false, true, 'another-project');
    expect(await pasteTabCopy(other.harness.context)).toBe(false);
    expect(other.harness.ui.toast.peek()).toBe(t('paste.otherProject'));
  });

  it('in View shows the edit toast and pastes nothing', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    harness.ui.editing.value = false;
    expect(await pasteTabCopy(harness.context)).toBe(false);
    expect(harness.ui.toast.peek()).toBe(t('paste.editToPaste'));
    expect(harness.project().markings).toHaveLength(sampleProject().markings.length);
  });
});

describe('duplicateSelection', () => {
  it('duplicates beside, selects the copy and leaves the tab copy alone', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    expect(await duplicateSelection(harness.context)).toBe(true);
    expect(harness.project().markings).toHaveLength(sampleProject().markings.length + 1);
    expect(tabCopy()).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('in View shows its toast', async () => {
    const { harness } = setup(false, false);
    select(harness, 'M3');
    expect(await duplicateSelection(harness.context)).toBe(false);
    expect(harness.ui.toast.peek()).toBe(t('copy.editToDuplicate'));
  });

  it('is ignored in a read-only project', async () => {
    const { harness } = setup(true);
    select(harness, 'M3');
    expect(await duplicateSelection(harness.context)).toBe(false);
    expect(harness.ui.toast.peek()).toBeNull();
  });
});

describe('the progress toast (closing review of #3249)', () => {
  it('a paste that reported progress clears the toast once the copy is placed', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    vi.spyOn(harness.context.session, 'duplicateItems').mockImplementation(
      (_refs, onProgress) => {
        onProgress?.({ current: 1, total: 1 });
        return Promise.resolve({ ok: true, value: [{ kind: 'm', id: 'M3' }] });
      },
    );
    expect(await duplicateSelection(harness.context)).toBe(true);
    expect(harness.ui.toast.peek()).toBeNull();
  });

  it('a refusal after progress shows its own toast', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    vi.spyOn(harness.context.session, 'duplicateItems').mockImplementation(
      (_refs, onProgress) => {
        onProgress?.({ current: 1, total: 1 });
        return Promise.resolve({ ok: false, error: 'image-missing' });
      },
    );
    expect(await duplicateSelection(harness.context)).toBe(false);
    expect(harness.ui.toast.peek()).toBe(t('paste.imageMissing'));
  });
});

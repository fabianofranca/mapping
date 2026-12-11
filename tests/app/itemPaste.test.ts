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

function setup(readOnly = false, editing = true, projectId?: string, copyId?: string) {
  const base = sampleProject();
  const project = projectId
    ? { ...base, project: { ...base.project, id: projectId } }
    : base;
  const harness = createHarness(project, readOnly, {
    editing,
    ...(copyId === undefined ? {} : { copyId }),
  });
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

  it('copyItemsToTab records the copyId, the source storage and the time', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const copy = tabCopy();
    expect(copy?.copyId).toBe('harness');
    expect(copy?.source).toBe(harness.context.session.storage);
    expect(typeof copy?.copiedAt).toBe('number');
  });

  it('pastes into another project through the session with a source', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const other = setup(false, true, 'another-project');
    const spy = vi.spyOn(other.harness.context.session, 'pasteItems');
    const before = other.harness.project().markings.length;
    expect(await pasteTabCopy(other.harness.context)).toBe(true);
    expect(spy.mock.calls[0]?.[3]).toBeDefined();
    expect(other.harness.project().markings).toHaveLength(before + 1);
  });

  it('a copy of the same project with another copyId is a cross-project paste', async () => {
    const { harness } = setup(false, true, undefined, 'copy-a');
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const other = setup(false, true, undefined, 'copy-b');
    const spy = vi.spyOn(other.harness.context.session, 'pasteItems');
    expect(await pasteTabCopy(other.harness.context)).toBe(true);
    expect(spy.mock.calls[0]?.[3]).toBeDefined();
  });

  it('the same project and copyId pastes with no source', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const spy = vi.spyOn(harness.context.session, 'pasteItems');
    await pasteTabCopy(harness.context);
    expect(spy.mock.calls[0]?.[3]).toBeUndefined();
  });

  it('a refusal of a cross-project paste names what the target lacks', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const other = setup(false, true, 'another-project');
    vi.spyOn(other.harness.context.session, 'pasteItems').mockResolvedValue({
      ok: false,
      error: 'spec-missing',
      need: { code: 'spec-missing', spec: 'Material 3' },
    });
    expect(await pasteTabCopy(other.harness.context)).toBe(false);
    expect(other.harness.ui.toast.peek()).toBe(
      t('paste.applySpec', { spec: 'Material 3' }),
    );
  });

  it('spec-missing on a same-project paste keeps paste.specMissing', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    vi.spyOn(harness.context.session, 'pasteItems').mockResolvedValue({
      ok: false,
      error: 'spec-missing',
    });
    await pasteTabCopy(harness.context);
    expect(harness.ui.toast.peek()).toBe(t('paste.specMissing'));
  });

  it.each([
    [
      { code: 'type-missing', spec: 'S', item: 'Btn' },
      'paste.specLacks',
      { spec: 'S', item: 'Btn' },
    ],
    [{ code: 'icon-pack-missing', pack: 'P' }, 'paste.addIconPack', { pack: 'P' }],
    [
      { code: 'style-missing', style: 'St', type: 'Ty' },
      'paste.createStyle',
      { style: 'St', type: 'Ty' },
    ],
  ] as const)('refusal %j', async (need, key, params) => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const other = setup(false, true, 'another-project');
    vi.spyOn(other.harness.context.session, 'pasteItems').mockResolvedValue({
      ok: false,
      error: need.code,
      need,
    } as never);
    await pasteTabCopy(other.harness.context);
    expect(other.harness.ui.toast.peek()).toBe(t(key, params));
  });

  it('source-missing shows its toast', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    const other = setup(false, true, 'another-project');
    vi.spyOn(other.harness.context.session, 'pasteItems').mockResolvedValue({
      ok: false,
      error: 'source-missing',
    } as never);
    await pasteTabCopy(other.harness.context);
    expect(other.harness.ui.toast.peek()).toBe(t('paste.sourceMissing'));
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

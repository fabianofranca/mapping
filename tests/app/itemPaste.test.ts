import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearTabCopy,
  copyItemsToTab,
  newestCopy,
  refreshStashHeader,
  stashedCopy,
  tabCopy,
} from '../../src/app/itemClipboard';
import { clearStash, writeStash, type StashRecord } from '../../src/storage/copyStash';
import { copySnapshot } from '../../src/model/copySnapshot';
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

beforeEach(async () => {
  await clearStash();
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

  it('the copy reads image files through the session, which still finds a deleted container (trash)', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    const blob = new Blob(['x']);
    const read = vi.spyOn(harness.context.session, 'readImage').mockResolvedValue(blob);
    await copyItemsToTab(harness.context);
    expect(await tabCopy()?.readImage?.('images/a.png')).toBe(blob);
    expect(read).toHaveBeenCalledWith('images/a.png');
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

describe('a copy from another tab or before a reload (stage #3869, decision 3)', () => {
  /** What another tab's Ctrl+C left in the stash. */
  async function stash(
    over: Partial<StashRecord> = {},
    projectId?: string,
    copyId = 'harness',
  ): Promise<void> {
    const { harness } = setup(false, true, projectId, copyId);
    const m = harness.project().markings.find((x) => x.id === 'M3');
    if (!m) throw new Error('fixture without M3');
    const record: StashRecord = {
      id: 'stash-1',
      copiedAt: Date.now() + 10_000,
      projectId: harness.project().project.id,
      copyId,
      text: 'mapping://other/m/m3',
      snapshot: copySnapshot(harness.project(), [{ kind: 'm', id: 'M3' }]),
      source: { kind: 'local', id: 'gone' },
      ...over,
    };
    await writeStash(record);
    await refreshStashHeader();
  }

  it('the header refreshes from the stash', async () => {
    expect(stashedCopy.peek()).toBeNull();
    await stash();
    expect(stashedCopy.peek()?.id).toBe('stash-1');
  });

  it('pastes a stash copy after a reload (no tab copy) into its own project: no source', async () => {
    await stash();
    expect(tabCopy()).toBeNull();
    const { harness } = setup();
    const spy = vi.spyOn(harness.context.session, 'pasteItems');
    const before = harness.project().markings.length;
    expect(await pasteTabCopy(harness.context)).toBe(true);
    expect(spy.mock.calls[0]?.[3]).toBeUndefined();
    expect(harness.project().markings).toHaveLength(before + 1);
  });

  it('a stash copy with no container file pastes into another project and opens no source', async () => {
    await stash();
    const other = setup(false, true, 'another-project');
    const spy = vi.spyOn(other.harness.context.session, 'pasteItems');
    expect(await pasteTabCopy(other.harness.context)).toBe(true);
    const source = spy.mock.calls[0]?.[3];
    expect(source).toBeDefined();
    expect(await source?.readImage('images/a.png')).toBeNull();
  });

  it('a stash copy with a container file and an unreadable source is source-missing, nothing changes', async () => {
    const { harness } = setup();
    const snapshot = copySnapshot(harness.project(), [{ kind: 'i', id: 'I1' }]);
    await stash({ snapshot, source: { kind: 'local', id: 'removed' } });
    const other = setup(false, true, 'another-project');
    const spy = vi.spyOn(other.harness.context.session, 'pasteItems');
    const before = other.harness.project();
    expect(await pasteTabCopy(other.harness.context)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(other.harness.ui.toast.peek()).toBe(t('paste.sourceMissing'));
    expect(other.harness.project()).toBe(before);
  });

  it('a stash that cannot be read is paste.failed', async () => {
    await stash();
    await clearStash();
    const other = setup(false, true, 'another-project');
    expect(await pasteTabCopy(other.harness.context)).toBe(false);
    expect(other.harness.ui.toast.peek()).toBe(t('paste.failed'));
  });

  it('the newest copy wins: the stash over an older tab copy, the tab over an older stash', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    // The tab copy is older than the stash header.
    await stash({ copiedAt: Date.now() + 60_000, text: 'newer stash' });
    const spy = vi.spyOn(harness.context.session, 'pasteItems');
    await pasteTabCopy(harness.context);
    expect(spy).toHaveBeenCalledTimes(1);
    // An older stash loses to the tab copy.
    await stash({ copiedAt: 1, text: 'older stash' });
    expect(newestCopy()?.tab).not.toBeNull();
  });

  it('Ctrl+C writes the stash, with the source descriptor, without blocking the toast', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    await vi.waitFor(async () => {
      await refreshStashHeader();
      expect(stashedCopy.peek()?.projectId).toBe(harness.project().project.id);
    });
  });

  it('without IndexedDB the same-tab paste still works', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const { harness } = setup();
    select(harness, 'M3');
    await copyItemsToTab(harness.context);
    expect(await pasteTabCopy(harness.context)).toBe(true);
  });

  it('a failed header read keeps the header it had (review of XP4)', async () => {
    await stash();
    expect(stashedCopy.peek()?.id).toBe('stash-1');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('boom');
      },
    });
    await refreshStashHeader();
    expect(stashedCopy.peek()?.id).toBe('stash-1');
  });

  it('a stale header never pastes another copy than the one it matched (review of XP4)', async () => {
    await stash();
    // Another tab copied again before this tab's header refreshed.
    const { harness } = setup();
    const record = copySnapshot(harness.project(), [{ kind: 'm', id: 'M3' }]);
    await writeStash({
      id: 'stash-2',
      copiedAt: Date.now() + 20_000,
      projectId: harness.project().project.id,
      copyId: 'harness',
      text: 'mapping://other/m/newer',
      snapshot: record,
      source: { kind: 'local', id: 'gone' },
    });
    const spy = vi.spyOn(harness.context.session, 'pasteItems');
    expect(await pasteTabCopy(harness.context)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    // The refusal refreshed the header: the next paste uses the newer copy.
    await vi.waitFor(() => expect(stashedCopy.peek()?.id).toBe('stash-2'));
    expect(await pasteTabCopy(harness.context)).toBe(true);
  });

  it('a refused clipboard write leaves the stash alone (review of XP4)', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    const { harness } = setup();
    select(harness, 'M3');
    expect(await copyItemsToTab(harness.context)).toBe(false);
    await refreshStashHeader();
    expect(stashedCopy.peek()).toBeNull();
  });

  it('two quick copies leave the second one in the stash (review of XP4)', async () => {
    const { harness } = setup();
    select(harness, 'M3');
    const first = copyItemsToTab(harness.context);
    const second = copyItemsToTab(harness.context);
    await Promise.all([first, second]);
    await vi.waitFor(async () => {
      await refreshStashHeader();
      expect(stashedCopy.peek()?.copiedAt).toBe(tabCopy()?.copiedAt);
    });
  });
});

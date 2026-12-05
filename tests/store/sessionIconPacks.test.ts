// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addPackIcons,
  createIconPack,
  deleteIconPack,
  iconPackFile,
  serialize,
  serializeIconPack,
  type Project,
} from '../../src/model';
import { parseIconsFile, type IconSet } from '../../src/model/components/icons';
import { createFolderStorage } from '../../src/storage/folder';
import type { ProjectStorage } from '../../src/storage/types';
import { openSession, type ProjectSession } from '../../src/store/session';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { NOW, sampleProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// Icon pack files (`icons/<id>.json`, stage #4147, TS3): the session writes them before the `mapping.json` that
// cites them and removes them after the `mapping.json` that stopped citing them, like the `specs/` copies.

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  clearReportedErrors();
});

function setOf(...names: string[]): IconSet {
  const icons = Object.fromEntries(
    names.map((name) => [name, { paths: [{ d: 'M5 12l5 5L20 7', stroke: true }] }]),
  );
  const result = parseIconsFile({
    format: 'mapping-icons',
    formatVersion: 1,
    viewBox: [24, 24],
    icons,
  });
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.set;
}

const FILE_A = iconPackFile('pack-a');
const FILE_B = iconPackFile('pack-b');

/** A started session over a memory folder, with the storage calls recorded in order. */
interface Harness {
  readonly root: MemoryDirectory;
  readonly session: ProjectSession;
  /** `write <path>`, `remove <path>` and `mapping` (the `mapping.json` save), in order. */
  readonly calls: string[];
  /** For each removal of an icon pack file: whether the `mapping.json` on disk still cited it. */
  readonly citedAtRemoval: Map<string, boolean>;
}

function start(project: Project = sampleProject(), onDisk = false): Harness {
  const root = new MemoryDirectory('p');
  const inner = createFolderStorage(root);
  const calls: string[] = [];
  const citedAtRemoval = new Map<string, boolean>();
  const storage: ProjectStorage = {
    ...inner,
    saveMapping: async (text) => {
      calls.push('mapping');
      await inner.saveMapping(text);
    },
    writeIconPack: async (path, text) => {
      calls.push(`write ${path}`);
      await inner.writeIconPack(path, text);
    },
    removeIconPack: async (path) => {
      calls.push(`remove ${path}`);
      citedAtRemoval.set(path, ((await root.read('mapping.json')) ?? '').includes(path));
      await inner.removeIconPack(path);
    },
  };
  let loadedText: string | undefined;
  if (onDisk) {
    loadedText = serialize({ ...project, revision: 0 });
    root.put('mapping.json', loadedText);
  }
  const session = openSession({
    storage,
    project,
    ...(loadedText === undefined ? {} : { loadedText }),
    prepareImage: () => Promise.reject(new Error('no images')),
    now: () => NOW,
  });
  return { root, session, calls, citedAtRemoval };
}

const packOf = (session: ProjectSession, id: string) => {
  const pack = session.store.project.peek()?.iconPacks?.find((k) => k.id === id);
  if (!pack) throw new Error(`no pack ${id}`);
  return pack;
};

async function saved(h: Harness) {
  expect((await h.session.flush()).ok).toBe(true);
}

describe('icon pack files in the session', () => {
  let h: Harness | null = null;
  afterEach(async () => {
    await h?.session.close();
    h = null;
  });

  it('writes the pack file before the mapping.json and its text is the serialized pack', async () => {
    h = start();
    expect(
      h.session.store.apply((p) =>
        createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
      ).ok,
    ).toBe(true);
    await saved(h);

    expect(h.calls.indexOf(`write ${FILE_A}`)).toBeGreaterThanOrEqual(0);
    expect(h.calls.indexOf(`write ${FILE_A}`)).toBeLessThan(h.calls.indexOf('mapping'));
    const icons = packOf(h.session, 'pack-a').icons;
    expect(icons).not.toBeNull();
    expect(await h.root.read(FILE_A)).toBe(serializeIconPack(icons!));
    expect(await h.root.read('mapping.json')).toContain(FILE_A);
  });

  it('removes the file only after the mapping.json stopped citing it', async () => {
    h = start();
    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
    );
    await saved(h);
    h.calls.length = 0;

    h.session.store.apply((p) => deleteIconPack(p, 'pack-a'));
    await saved(h);

    expect(h.calls).toEqual(['mapping', `remove ${FILE_A}`]);
    expect(h.citedAtRemoval.get(FILE_A)).toBe(false);
    expect(await h.root.read(FILE_A)).toBeNull();
  });

  it('undo of the delete brings the file back on the next save; redo removes it again', async () => {
    h = start();
    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
    );
    await saved(h);
    const text = await h.root.read(FILE_A);
    h.session.store.apply((p) => deleteIconPack(p, 'pack-a'));
    await saved(h);
    expect(await h.root.read(FILE_A)).toBeNull();

    h.calls.length = 0;
    h.session.store.undo();
    await saved(h);
    expect(await h.root.read(FILE_A)).toBe(text);
    expect(h.calls).toEqual([`write ${FILE_A}`, 'mapping']);

    h.session.store.redo();
    await saved(h);
    expect(await h.root.read(FILE_A)).toBeNull();
  });

  it('a change only to the icons of a pack still writes the file', async () => {
    h = start();
    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
    );
    await saved(h);
    const before = await h.root.read(FILE_A);

    h.session.store.apply((p) => addPackIcons(p, 'pack-a', setOf('close')));
    await saved(h);

    const after = await h.root.read(FILE_A);
    expect(after).not.toBe(before);
    expect(after).toContain('close');
    const icons = packOf(h.session, 'pack-a').icons;
    expect(after).toBe(serializeIconPack(icons!));
  });

  it('a pack that did not change is not rewritten by a later save', async () => {
    h = start();
    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
    );
    await saved(h);
    h.calls.length = 0;

    h.session.actions.renameProject('Other name');
    await saved(h);

    expect(h.calls).toEqual(['mapping']);
  });

  it('after an external reload that no longer cites the pack, the next save removes the orphan file', async () => {
    h = start(sampleProject(), true);
    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
    );
    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-b', name: 'Pack B', icons: setOf('close') }),
    );
    await saved(h);
    const diskText = (await h.root.read('mapping.json')) ?? '';
    const revision = (JSON.parse(diskText) as { revision: number }).revision;

    // Another process rewrites the mapping.json citing only pack B.
    const base = h.session.store.project.peek()!;
    const external = {
      ...base,
      revision: revision + 1,
      iconPacks: base.iconPacks!.filter((k) => k.id === 'pack-b'),
    };
    h.root.put('mapping.json', serialize(external));
    expect(await h.session.sync()).toBe('reloaded');
    // Reloading does not delete anything by itself.
    expect(await h.root.read(FILE_A)).not.toBeNull();
    h.calls.length = 0;

    h.session.actions.renameProject('After reload');
    await saved(h);

    expect(await h.root.read(FILE_A)).toBeNull();
    expect(await h.root.read(FILE_B)).not.toBeNull();
    expect(h.calls).toEqual(['mapping', `remove ${FILE_A}`]);
    expect(h.citedAtRemoval.get(FILE_A)).toBe(false);
  });
});

describe('a pack whose content is null (missing or invalid file)', () => {
  let h: Harness | null = null;
  afterEach(async () => {
    await h?.session.close();
    h = null;
  });

  const withNullPack = (): Project => ({
    ...sampleProject(),
    iconPacks: [{ id: 'pack-a', name: 'Pack A', file: FILE_A, icons: null }],
  });

  it('is never written and does not make the save fail', async () => {
    h = start(withNullPack(), true);
    h.root.put(FILE_A, '{ not valid');
    h.session.actions.renameProject('Renamed');
    await saved(h);

    expect(h.calls).toEqual(['mapping']);
    expect(await h.root.read(FILE_A)).toBe('{ not valid');
    expect(h.session.saveStatus.value).toBe('saved');
  });

  it('deleting it removes the file name best-effort, even when the file is absent', async () => {
    h = start(withNullPack(), true);
    h.session.store.apply((p) => deleteIconPack(p, 'pack-a'));
    await saved(h);

    expect(h.calls).toEqual(['mapping', `remove ${FILE_A}`]);
    expect(h.session.saveStatus.value).toBe('saved');
    expect(reportedErrors.value).toEqual([]);
  });
});

describe('collectFiles and icon packs', () => {
  let h: Harness | null = null;
  afterEach(async () => {
    await h?.session.close();
    h = null;
  });

  it('returns the pack texts (path to text) and omits the key when there are no packs', async () => {
    h = start();
    expect((await h.session.collectFiles()).iconPacks).toBeUndefined();

    h.session.store.apply((p) =>
      createIconPack(p, { id: 'pack-a', name: 'Pack A', icons: setOf('check') }),
    );
    const files = await h.session.collectFiles();
    const icons = packOf(h.session, 'pack-a').icons;
    expect(files.iconPacks).toEqual(new Map([[FILE_A, serializeIconPack(icons!)]]));
  });

  it('a cited pack with null content goes as the raw text in storage; one missing there stays out', async () => {
    const project: Project = {
      ...sampleProject(),
      iconPacks: [
        { id: 'pack-a', name: 'Pack A', file: FILE_A, icons: null },
        { id: 'pack-b', name: 'Pack B', file: FILE_B, icons: null },
      ],
    };
    h = start(project, true);
    h.root.put(FILE_A, '{ raw, unchanged');
    const files = await h.session.collectFiles();
    expect(files.iconPacks).toEqual(new Map([[FILE_A, '{ raw, unchanged']]));
  });
});

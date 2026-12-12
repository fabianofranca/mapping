// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStash,
  readStash,
  readStashHeader,
  stashChannelName,
  tryReadStashHeader,
  writeStash,
  type StashRecord,
} from '../../src/storage/copyStash';
import { copySnapshot } from '../../src/model/copySnapshot';
import { sampleProject } from '../model/fixtures';

// The "last copy" record of Ctrl+C (stage #3869, decision 3): one IndexedDB record, never throwing.

function record(over: Partial<StashRecord> = {}): StashRecord {
  const project = sampleProject();
  const first = project.markings[0];
  if (!first) throw new Error('fixture without markings');
  return {
    id: 'copy-1',
    copiedAt: 1000,
    projectId: project.project.id,
    copyId: 'local-1',
    text: 'mapping://x/m/abc',
    snapshot: copySnapshot(project, [{ kind: 'm', id: first.id }]),
    source: { kind: 'local', id: 'local-1' },
    ...over,
  };
}

beforeEach(async () => {
  await clearStash();
  vi.restoreAllMocks();
});

describe('copyStash', () => {
  it('has nothing before the first copy', async () => {
    expect(await readStashHeader()).toBeNull();
    expect(await readStash()).toBeNull();
  });

  it('writes one record and reads it back whole and as a header', async () => {
    const stored = record();
    expect(await writeStash(stored)).toBe(true);

    expect(await readStashHeader()).toEqual({
      id: 'copy-1',
      copiedAt: 1000,
      projectId: stored.projectId,
      copyId: 'local-1',
      text: 'mapping://x/m/abc',
    });
    expect(await readStash()).toEqual(stored);
  });

  it('keeps only the last copy', async () => {
    await writeStash(record());
    await writeStash(record({ id: 'copy-2', copiedAt: 2000, text: 'two' }));
    expect((await readStashHeader())?.id).toBe('copy-2');
    expect((await readStash())?.text).toBe('two');
  });

  it('keeps a copy without a copyId and a folder source', async () => {
    const stored = record({ source: { kind: 'folder', entryId: 'e1' } });
    const rest: Record<string, unknown> = { ...stored };
    delete rest.copyId;
    await writeStash(rest as unknown as StashRecord);
    expect((await readStashHeader())?.copyId).toBeUndefined();
    expect((await readStash())?.source).toEqual({ kind: 'folder', entryId: 'e1' });
  });

  it('does nothing and reports no failure when IndexedDB is missing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    try {
      expect(await writeStash(record())).toBe(false);
      expect(await readStashHeader()).toBeNull();
      expect(await readStash()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a failing database never throws: the write is false and the reads are null', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('boom');
      },
    });
    try {
      expect(await writeStash(record())).toBe(false);
      expect(await readStashHeader()).toBeNull();
      expect(await readStash()).toBeNull();
      expect(error).toHaveBeenCalled();
      expect(String(error.mock.calls[0]?.[0])).toContain('copy.stash');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a stored record that is not a copy reads as nothing (review of XP4)', async () => {
    await writeStash({ ...record(), source: { kind: 'odd' } } as unknown as StashRecord);
    expect(await readStash()).toBeNull();
    await writeStash({ ...record(), snapshot: null } as unknown as StashRecord);
    expect(await readStash()).toBeNull();
  });

  it('tells a failed header read from no copy', async () => {
    expect(await tryReadStashHeader()).toEqual({ ok: true, header: null });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('boom');
      },
    });
    try {
      expect(await tryReadStashHeader()).toEqual({ ok: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the channel after the build channel', () => {
    expect(stashChannelName()).toBe('mapping-copy');
  });
});

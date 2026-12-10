import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The seen state of the mention inbox, per device (stage #4149, MN6, decision 21).
async function load() {
  vi.resetModules();
  return import('../../src/store/mentionSeen');
}

const KEY = 'mapping.mentionSeen';
const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-02T10:00:00.000Z';
const T3 = '2026-12-03T10:00:00.000Z';

const blob = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('what the device found', () => {
  it('writes `first` once and keeps it', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', [{ key: 't:A1:note', bySession: false }], T1);
    m.syncFound('c', 'ana@x.org', [{ key: 't:A1:note', bySession: false }], T2);
    expect(m.seenEntries('c', 'ana@x.org')).toEqual({
      't:A1:note': { first: T1, seen: null },
    });
  });

  it('records a key that came from an operation of this session as seen at once', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', [{ key: 'a:A1:owner', bySession: true }], T1);
    expect(m.seenEntries('c', 'ana@x.org')['a:A1:owner']).toEqual({
      first: T1,
      seen: T1,
    });
  });

  it('keeps a key that the inbox no longer lists', async () => {
    const m = await load();
    m.syncFound(
      'c',
      'ana@x.org',
      [
        { key: 't:A1:note', bySession: false },
        { key: 'a:A2:owner', bySession: true },
      ],
      T1,
    );
    m.syncFound('c', 'ana@x.org', [{ key: 't:A1:note', bySession: false }], T2);
    m.syncFound('c', 'ana@x.org', [], T2);
    expect(m.seenEntries('c', 'ana@x.org')).toEqual({
      't:A1:note': { first: T1, seen: null },
      'a:A2:owner': { first: T1, seen: T1 },
    });
    expect(blob().seen.c['ana@x.org']).toEqual(m.seenEntries('c', 'ana@x.org'));
  });

  it('keeps an assignment that leaves and comes back seen', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', [{ key: 'a:A1:owner', bySession: false }], T1);
    m.markKeysSeen('c', 'ana@x.org', ['a:A1:owner'], T2);
    m.syncFound('c', 'ana@x.org', [], T3);
    m.syncFound('c', 'ana@x.org', [{ key: 'a:A1:owner', bySession: false }], T3);
    expect(m.seenEntries('c', 'ana@x.org')['a:A1:owner']).toEqual({
      first: T1,
      seen: T2,
    });
  });
});

describe('the signature of a text item', () => {
  const text = (sig: string, bySession = false) => [{ key: 't:A1:note', bySession, sig }];

  it('is recorded with the entry and stays seen while the text is the same', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T1);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1:note'], T2);
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T3);
    expect(m.seenEntries('c', 'ana@x.org')['t:A1:note']).toEqual({
      first: T1,
      seen: T2,
      sig: 'aaaaaaaa',
    });
  });

  it('makes a seen entry new again, with `first` now, when the text changed', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T1);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1:note'], T2);
    m.syncFound('c', 'ana@x.org', text('bbbbbbbb'), T3);
    expect(m.seenEntries('c', 'ana@x.org')['t:A1:note']).toEqual({
      first: T3,
      seen: null,
      sig: 'bbbbbbbb',
    });
  });

  it('records a change that came through this session as seen at once', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T1);
    m.syncFound('c', 'ana@x.org', text('bbbbbbbb', true), T3);
    expect(m.seenEntries('c', 'ana@x.org')['t:A1:note']).toEqual({
      first: T3,
      seen: T3,
      sig: 'bbbbbbbb',
    });
  });

  it('is adopted by an entry written before it existed, without becoming new', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        seen: { c: { 'ana@x.org': { 't:A1:note': { first: T1, seen: T2 } } } },
      }),
    );
    const m = await load();
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T3);
    expect(m.seenEntries('c', 'ana@x.org')['t:A1:note']).toEqual({
      first: T1,
      seen: T2,
      sig: 'aaaaaaaa',
    });
  });

  it('is kept when the entry is marked seen', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T1);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1:note'], T2);
    expect(blob().seen.c['ana@x.org']['t:A1:note'].sig).toBe('aaaaaaaa');
  });

  it('keeps the blob at version 1', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', text('aaaaaaaa'), T1);
    expect(blob().v).toBe(1);
  });

  it('is never written for an assigned item (no signature)', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', [{ key: 'a:A1:owner', bySession: false }], T1);
    m.syncFound('c', 'ana@x.org', [{ key: 'a:A1:owner', bySession: false, sig: '' }], T2);
    expect(m.seenEntries('c', 'ana@x.org')['a:A1:owner']).toEqual({
      first: T1,
      seen: null,
    });
  });
});

describe('marking', () => {
  it('writes `seen` and never goes back', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', [{ key: 't:A1:note', bySession: false }], T1);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1:note'], T2);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1:note'], T3);
    expect(m.seenEntries('c', 'ana@x.org')['t:A1:note']).toEqual({ first: T1, seen: T2 });
  });

  it('is kept across visits, in a versioned blob', async () => {
    const m = await load();
    m.syncFound('c', 'ana@x.org', [{ key: 't:A1:note', bySession: false }], T1);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1:note'], T2);
    expect(blob()).toEqual({
      v: 1,
      seen: { c: { 'ana@x.org': { 't:A1:note': { first: T1, seen: T2 } } } },
    });
    expect((await load()).seenEntries('c', 'ana@x.org')['t:A1:note']?.seen).toBe(T2);
  });
});

describe('per person and per copy', () => {
  it('keeps one set per person email, without case', async () => {
    const m = await load();
    m.syncFound('c', 'Ana@X.org', [{ key: 't:A1:note', bySession: true }], T1);
    expect(Object.keys(m.seenEntries('c', ' ana@x.org '))).toEqual(['t:A1:note']);
    expect(m.seenEntries('c', 'bruno@x.org')).toEqual({});
    expect(m.seenEntries('other', 'ana@x.org')).toEqual({});
  });

  it('remembers at most 20 copies, the oldest dropped first', async () => {
    const m = await load();
    for (let i = 0; i < m.MAX_COPIES + 2; i++) {
      m.syncFound(`c${i}`, 'ana@x.org', [{ key: 't:A1:note', bySession: false }], T1);
    }
    expect(Object.keys(blob().seen)).toHaveLength(m.MAX_COPIES);
    expect(m.seenEntries('c0', 'ana@x.org')).toEqual({});
    expect(Object.keys(m.seenEntries(`c${m.MAX_COPIES + 1}`, 'ana@x.org'))).toHaveLength(
      1,
    );
  });

  it('remembers at most 1000 keys per copy, the least recently found dropped first', async () => {
    const m = await load();
    const found = Array.from({ length: m.MAX_KEYS + 5 }, (_, i) => ({
      key: `t:A${i}:note`,
      bySession: false,
    }));
    m.syncFound('c', 'ana@x.org', found, T1);
    const keys = Object.keys(m.seenEntries('c', 'ana@x.org'));
    expect(keys).toHaveLength(m.MAX_KEYS);
    expect(keys[0]).toBe('t:A5:note');
    expect(keys.at(-1)).toBe(`t:A${m.MAX_KEYS + 4}:note`);
  });
});

describe('over the limit', () => {
  it('drops the least recently found, not the oldest written', async () => {
    const m = await load();
    const found = Array.from({ length: m.MAX_KEYS }, (_, i) => ({
      key: `t:A${i}:note`,
      bySession: false,
    }));
    m.syncFound('c', 'ana@x.org', found, T1);
    // A0 is the oldest written but is found again now, with a new item beside it.
    m.syncFound(
      'c',
      'ana@x.org',
      [
        { key: 't:A0:note', bySession: false },
        { key: 't:NEW:note', bySession: false },
      ],
      T2,
    );
    const keys = Object.keys(m.seenEntries('c', 'ana@x.org'));
    expect(keys).toHaveLength(m.MAX_KEYS);
    expect(keys).toContain('t:A0:note');
    expect(keys).toContain('t:NEW:note');
    expect(keys).not.toContain('t:A1:note');
    expect(keys).toContain('t:A2:note');
  });

  it('does not rewrite on every sync and keeps what was marked seen', async () => {
    const m = await load();
    const found = Array.from({ length: m.MAX_KEYS + 5 }, (_, i) => ({
      key: `t:A${i}:note`,
      bySession: false,
    }));
    m.syncFound('c', 'ana@x.org', found, T1);
    m.markKeysSeen('c', 'ana@x.org', ['t:A1004:note'], T2);
    const written = localStorage.getItem(KEY);
    m.syncFound('c', 'ana@x.org', found, T3);
    expect(localStorage.getItem(KEY)).toBe(written);
    expect(m.seenEntries('c', 'ana@x.org')['t:A1004:note']).toEqual({
      first: T1,
      seen: T2,
    });
  });
});

describe('the blob on the device', () => {
  it.each([
    ['corrupted text', '{ not json'],
    ['unknown version', '{"v":9,"seen":{}}'],
    ['wrong shape', '{"v":1,"seen":{"c":{"a@x.org":{"k":{"first":1}}}}}'],
    ['not an object', '[]'],
  ])('reads %s as empty and the next write replaces it', async (_name, raw) => {
    localStorage.setItem(KEY, raw);
    const m = await load();
    expect(m.seenEntries('c', 'a@x.org')).toEqual({});
    m.syncFound('c', 'a@x.org', [{ key: 't:A1:note', bySession: false }], T1);
    expect(blob()).toEqual({
      v: 1,
      seen: { c: { 'a@x.org': { 't:A1:note': { first: T1, seen: null } } } },
    });
  });

  it("merges another tab's write by key instead of erasing it", async () => {
    const m = await load();
    m.syncFound(
      'c',
      'ana@x.org',
      [
        { key: 't:A1:note', bySession: false },
        { key: 't:A2:note', bySession: false },
      ],
      T1,
    );
    // Another tab saw A1 meanwhile.
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        seen: {
          c: {
            'ana@x.org': {
              't:A1:note': { first: T1, seen: T2 },
              't:A2:note': { first: T1, seen: null },
            },
          },
        },
      }),
    );
    m.markKeysSeen('c', 'ana@x.org', ['t:A2:note'], T3);
    expect(m.seenEntries('c', 'ana@x.org')).toEqual({
      't:A1:note': { first: T1, seen: T2 },
      't:A2:note': { first: T1, seen: T3 },
    });
  });

  it('keeps working in memory when the storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const m = await load();
    m.syncFound('c', 'a@x.org', [{ key: 't:A1:note', bySession: false }], T1);
    m.markKeysSeen('c', 'a@x.org', ['t:A1:note'], T2);
    expect(m.seenEntries('c', 'a@x.org')['t:A1:note']?.seen).toBe(T2);
  });
});

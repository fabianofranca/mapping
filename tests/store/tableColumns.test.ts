import { beforeEach, describe, expect, it, vi } from 'vitest';
import { channelStorageKey } from '../../src/utils/channel';

// Column widths of the table grids: the key, the clamp and the `mapping.tableColumns` storage.

const STORAGE_KEY = channelStorageKey('mapping.tableColumns');

async function load() {
  vi.resetModules();
  return import('../../src/store/tableColumns');
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('columnWidthKey', () => {
  it('joins spec, type, field and column', async () => {
    const m = await load();
    expect(
      m.columnWidthKey({ specId: 's', typeId: 't', fieldKey: 'f', column: 'c' }),
    ).toBe('s/t/f/c');
  });
  it('adds the sub-column path to the field', async () => {
    const m = await load();
    expect(
      m.columnWidthKey({
        specId: 's',
        typeId: 't',
        fieldKey: 'f',
        path: ['a', 'b'],
        column: 'c',
      }),
    ).toBe('s/t/f.a.b/c');
  });
});

describe('clampColumnWidth', () => {
  it('clamps to the two tokens', async () => {
    const m = await load();
    expect(m.COLUMN_MIN).toBe(64);
    expect(m.COLUMN_MAX).toBe(640);
    expect(m.clampColumnWidth(10)).toBe(64);
    expect(m.clampColumnWidth(5000)).toBe(640);
    expect(m.clampColumnWidth(200.4)).toBe(200);
  });
});

describe('setColumnWidth / columnWidth', () => {
  it('has no width until one is set', async () => {
    const m = await load();
    expect(m.columnWidth('s/t/f/c')).toBeNull();
  });
  it('stores the clamped width and survives a reload', async () => {
    const m = await load();
    m.setColumnWidth('s/t/f/c', 10);
    m.setColumnWidth('s/t/f/d', 300);
    expect(m.columnWidth('s/t/f/c')).toBe(64);
    const again = await load();
    expect(again.columnWidth('s/t/f/c')).toBe(64);
    expect(again.columnWidth('s/t/f/d')).toBe(300);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      v: 1,
      widths: { 's/t/f/c': 64, 's/t/f/d': 300 },
    });
  });
  it('ignores a non-finite width', async () => {
    const m = await load();
    m.setColumnWidth('k', Number.NaN);
    expect(m.columnWidth('k')).toBeNull();
  });
  it('drops the least recently written key at the 501st', async () => {
    const m = await load();
    for (let i = 0; i < 500; i++) m.setColumnWidth(`k${i}`, 100);
    m.setColumnWidth('k0', 120); // written again: no longer the oldest
    m.setColumnWidth('k500', 100);
    expect(m.columnWidth('k1')).toBeNull();
    expect(m.columnWidth('k0')).toBe(120);
    expect(m.columnWidth('k500')).toBe(100);
    expect(Object.keys(m.allColumnWidths())).toHaveLength(500);
  });
});

describe('a bad stored value', () => {
  it.each([
    ['not JSON', '{oops'],
    ['wrong version', JSON.stringify({ v: 2, widths: { a: 100 } })],
    ['not an object', JSON.stringify([1, 2])],
    ['null', 'null'],
    ['widths not an object', JSON.stringify({ v: 1, widths: 3 })],
    ['a width that is not a number', JSON.stringify({ v: 1, widths: { a: 'x' } })],
  ])('%s gives no widths and does not throw', async (_name, text) => {
    localStorage.setItem(STORAGE_KEY, text);
    const m = await load();
    expect(m.columnWidth('a')).toBeNull();
    m.setColumnWidth('a', 100);
    expect(m.columnWidth('a')).toBe(100);
  });
});

describe('a localStorage that throws', () => {
  it('survives on read and on write, keeping the width in memory', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const m = await load();
    expect(m.columnWidth('a')).toBeNull();
    expect(() => m.setColumnWidth('a', 150)).not.toThrow();
    expect(m.columnWidth('a')).toBe(150);
  });
});

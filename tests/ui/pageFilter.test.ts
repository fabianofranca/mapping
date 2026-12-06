import { describe, expect, it } from 'vitest';
import { filterPages, isSearchKey } from '../../src/ui/pageFilter';

const pages = [
  { id: 'A', name: 'Caf\u00e9' },
  { id: 'B', name: 'Cart' },
  { id: 'C', name: 'Checkout flow' },
  { id: 'D', name: 'Page 01' },
];

const key = (init: Partial<KeyboardEvent> & { key: string }) =>
  ({ ctrlKey: false, metaKey: false, altKey: false, ...init }) as KeyboardEvent;

describe('filterPages', () => {
  it('an empty query returns every page in order', () => {
    expect(filterPages(pages, '').map((p) => p.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(filterPages(pages, '   ').map((p) => p.id)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('ignores case and accents', () => {
    expect(filterPages(pages, 'cafe').map((p) => p.id)).toEqual(['A']);
    expect(filterPages(pages, 'CART').map((p) => p.id)).toEqual(['B']);
  });

  it('every word must appear, and the order is kept', () => {
    expect(filterPages(pages, 'flow check').map((p) => p.id)).toEqual(['C']);
    expect(filterPages(pages, 'c').map((p) => p.id)).toEqual(['A', 'B', 'C']);
    expect(filterPages(pages, 'zzz')).toEqual([]);
  });
});

describe('isSearchKey', () => {
  it('a letter or digit starts the search', () => {
    expect(isSearchKey(key({ key: 'a' }))).toBe(true);
    expect(isSearchKey(key({ key: '7' }))).toBe(true);
  });

  it('Space, named keys and shortcuts do not', () => {
    expect(isSearchKey(key({ key: ' ' }))).toBe(false);
    for (const k of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab', 'Backspace']) {
      expect(isSearchKey(key({ key: k }))).toBe(false);
    }
    expect(isSearchKey(key({ key: 'a', ctrlKey: true }))).toBe(false);
    expect(isSearchKey(key({ key: 'a', metaKey: true }))).toBe(false);
    expect(isSearchKey(key({ key: 'a', altKey: true }))).toBe(false);
  });
});

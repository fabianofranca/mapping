import { cleanup, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { ListView } from '../../src/ui/ListView';
import { ROWS_UNMEASURED, ROWS_WINDOW_FROM } from '../../src/ui/useRowsWindow';
import { buildLargeProject } from '../model/largeProject';
import { createHarness } from './harness';

// The List's window (stage #4262, LW1): up to `ROWS_WINDOW_FROM` rows every row is drawn with no spacer,
// as before; above it the List draws `ROWS_UNMEASURED` rows (jsdom has no layout) and `data-rows` still
// counts them all.

let copy = 0;

function mount(images: number, markingsPerImage: number) {
  const harness = createHarness(buildLargeProject({ images, markingsPerImage }), false, {
    copyId: `copy-${++copy}`,
  });
  const view = render(
    <EditorContext.Provider value={harness.context}>
      <ListView onSelect={() => undefined} />
    </EditorContext.Provider>,
  );
  const table = view.container.querySelector<HTMLElement>('table.list-table');
  if (!table) throw new Error('no table');
  const attr = (name: string) => Number(table.getAttribute(name));
  return { view, table, attr };
}

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('List window', () => {
  it("with 100 rows draws every row, with no spacer and today's group tbodies", () => {
    const { table, attr } = mount(2, 25);
    const rows = attr('data-rows');
    expect(rows).toBeGreaterThan(50);
    expect(rows).toBeLessThanOrEqual(ROWS_WINDOW_FROM);
    expect(attr('data-drawn')).toBe(rows);
    expect(table.querySelectorAll('tr[data-row]')).toHaveLength(rows);
    expect(table.querySelector('.list-spacer')).toBeNull();
    // One tbody per image: its header row, then its rows.
    const bodies = [...table.querySelectorAll('tbody')];
    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(body.firstElementChild?.matches('tr.list-image-row[data-group]')).toBe(true);
    }
  });

  it('every row carries its key and a header row its group', () => {
    const { table } = mount(2, 25);
    const keys = [...table.querySelectorAll<HTMLElement>('tr[data-row]')].map(
      (row) => row.dataset.row,
    );
    expect(new Set(keys).size).toBe(keys.length);
    const headers = [...table.querySelectorAll<HTMLElement>('tr[data-group]')];
    expect(headers.map((h) => h.dataset.row)).toEqual(
      headers.map((h) => `group:${h.dataset.group}`),
    );
    expect(table.querySelectorAll('tr[data-marking]').length).toBeGreaterThan(0);
  });

  it('with more than 300 rows data-rows counts them all and 80 are drawn', () => {
    const { table, attr } = mount(20, 25);
    expect(attr('data-rows')).toBeGreaterThan(ROWS_WINDOW_FROM);
    expect(attr('data-drawn')).toBe(ROWS_UNMEASURED);
    expect(table.querySelectorAll('tr[data-row]')).toHaveLength(ROWS_UNMEASURED);
    // The first rows are the ones drawn, in order: the first group's header comes first.
    expect(table.querySelector('tr[data-row]')?.matches('tr.list-image-row')).toBe(true);
  });
});

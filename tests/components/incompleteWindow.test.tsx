import { cleanup, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '../../src/model';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { IncompleteView } from '../../src/ui/IncompleteView';
import { ROWS_UNMEASURED, ROWS_WINDOW_FROM } from '../../src/ui/useRowsWindow';
import { buildLargeProject } from '../model/largeProject';
import { createHarness } from './harness';

// The Incomplete window on the rows window (stage #4262, LW2): up to `ROWS_WINDOW_FROM` rows every row is
// drawn with no spacer; above it the view draws `ROWS_UNMEASURED` rows (jsdom has no layout) and
// `data-rows` still counts them all.

let copy = 0;

/** The large project with every annotation typed by a specialization that is not there: all pending. */
function pending(images: number, markingsPerImage: number): Project {
  const base = buildLargeProject({ images, markingsPerImage });
  return {
    ...base,
    annotations: base.annotations.map((a) => ({
      ...a,
      type: { specId: 'ghost', typeId: 'gone' },
      values: {},
      entries: [],
    })),
  };
}

function mount(images: number, markingsPerImage: number) {
  const harness = createHarness(pending(images, markingsPerImage), false, {
    copyId: `copy-${++copy}`,
  });
  const view = render(
    <EditorContext.Provider value={harness.context}>
      <IncompleteView onGoToAnnotation={() => undefined} />
    </EditorContext.Provider>,
  );
  const table = view.container.querySelector<HTMLElement>('table.incomplete-table');
  if (!table) throw new Error('no table');
  const attr = (name: string) => Number(table.getAttribute(name));
  return { table, attr };
}

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('Incomplete window', () => {
  it('with 100 rows draws every row, with no spacer', () => {
    const { table, attr } = mount(2, 25);
    const rows = attr('data-rows');
    expect(rows).toBeGreaterThan(50);
    expect(rows).toBeLessThanOrEqual(ROWS_WINDOW_FROM);
    expect(attr('data-drawn')).toBe(rows);
    expect(table.querySelectorAll('tr[data-row]')).toHaveLength(rows);
    expect(table.querySelector('.list-spacer')).toBeNull();
    expect(table.querySelectorAll('tr.list-image-row[data-group]')).toHaveLength(2);
  });

  it('with more than 300 rows data-rows counts them all and 80 are drawn', () => {
    const { table, attr } = mount(20, 25);
    expect(attr('data-rows')).toBeGreaterThan(ROWS_WINDOW_FROM);
    expect(attr('data-drawn')).toBe(ROWS_UNMEASURED);
    expect(table.querySelectorAll('tr[data-row]')).toHaveLength(ROWS_UNMEASURED);
    expect(table.querySelector('tr[data-row]')?.matches('tr.list-image-row')).toBe(true);
  });
});

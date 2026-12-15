import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addLayer, renameMarking } from '../../../src/model';
import type { CanvasController } from '../../../src/canvas/CanvasController';
import { locale } from '../../../src/store/settings';
import { EditorContext } from '../../../src/ui/EditorContext';
import { ChangesWindow } from '../../../src/ui/history/ChangesWindow';
import { propose } from '../../model/proposalFixtures';
import { pagesProject } from '../../store/pageHarness';
import { PAIR_TARGET, openHistoryContext } from '../history/commitView';

// Stage #5229 (RV2), D2: a row that is a marking selects the item; a row that is not (a layer, a tag…)
// expands Before / After in place, with a text badge and a trailing chevron instead of the "+" popover.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

async function mount() {
  const base = pagesProject();
  const after = addLayer(renameMarking(base, 'M1', 'One'), {
    id: 'LX',
    name: 'Extra',
    color: '#FF0000',
  });
  const proposal = propose(base, after);
  const view = await openHistoryContext(base, proposal, PAIR_TARGET);
  const centerSelection = vi.fn();
  view.context.canvas.current = { centerSelection } as unknown as CanvasController;
  act(() => view.review.setView('after'));
  render(
    <EditorContext.Provider value={view.context}>
      <ChangesWindow />
    </EditorContext.Provider>,
  );
  const rowOf = (entity: string) => {
    const change = proposal.changes.find((c) => c.entity === entity);
    const row = document.querySelector<HTMLElement>(`[data-change="${change?.id}"]`);
    if (!row) throw new Error(`no row for ${entity}`);
    return row;
  };
  return { ...view, centerSelection, rowOf };
}

describe('a row that is not a marking', () => {
  it('has a text badge and a chevron, and no "+" button or popover', async () => {
    const { rowOf } = await mount();
    const row = rowOf('layer');
    expect(row.querySelector('[data-badge="new"]')?.textContent).toBe('New');
    expect(row.querySelector('.row-chevron')).not.toBeNull();
    expect(within(row).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('expands Before / After inline on a click and closes on the second', async () => {
    const { rowOf } = await mount();
    fireEvent.click(rowOf('layer'));
    const open = rowOf('layer');
    expect(open.getAttribute('data-open')).toBe('true');
    const inline = open.querySelector('[data-change-inline]') as HTMLElement;
    expect(within(inline).getByText('After')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(rowOf('layer'));
    expect(rowOf('layer').querySelector('[data-change-inline]')).toBeNull();
  });
});

describe('a row that is a marking', () => {
  it('selects the item and centers the canvas, without expanding', async () => {
    const { rowOf, review, centerSelection } = await mount();
    fireEvent.click(rowOf('marking'));
    expect(review.selected.value?.level).toBe('change');
    expect(centerSelection).toHaveBeenCalled();
    expect(rowOf('marking').querySelector('[data-change-inline]')).toBeNull();
    expect(rowOf('marking').querySelector('[data-badge="changed"]')).not.toBeNull();
  });
});

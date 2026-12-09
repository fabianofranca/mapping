import { act, cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../src/app/EditorPanel';
import {
  addTableRow,
  setTableCell,
  setTableCells,
  tableRows,
  typeOfAnnotation,
  type Project,
  type SpecField,
} from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import {
  revealTableRow,
  rowLocation,
  setFollow,
  setTableLocation,
  setTableView,
  tableLocation,
} from '../../src/store/tableWindow';
import { showToolWindow } from '../../src/store/toolWindows';
import { EditorContext } from '../../src/ui/EditorContext';
import { TableField } from '../../src/ui/TableField';
import { TableWindow } from '../../src/ui/table/TableWindow';
import { objectProject } from '../model/objectFixtures';
import { annotationOf, createHarness, renderLive, type Harness } from './harness';

// The Table window over a table with an `object` column (stage #4557, OB7, decision 28): the summary cell, the side
// pane of the selected row, a table inside the object as the next level and a subfield link that lands on the pane.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
  setIdentity('Marina Alves', 'marina@example.com');
  setFollow(false);
  setTableView('two');
  setTableLocation(null);
  showToolWindow('table');
});
afterEach(cleanup);

/** `L`'s `items` with the row `R1` ("Hat", price 3 with one tier) and `R2` ("Cap", price empty). */
function world(): Project {
  let p = objectProject();
  p = addTableRow(p, 'L', 'items', 'R1');
  p = setTableCell(p, 'L', 'items', 'R1', 'name', 'Hat');
  p = setTableCells(p, 'L', 'items', 'R1', { 'price.amount': 3 });
  p = addTableRow(p, 'L', 'items', 'T1', { rowId: 'R1', column: 'price.tiers' });
  p = setTableCells(p, 'L', 'items', 'T1', { name: 'bulk', from: 1 });
  p = addTableRow(p, 'L', 'items', 'R2');
  return p;
}

function setup(readOnly = false) {
  const harness: Harness = createHarness(world(), readOnly);
  const panel = { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps;
  setTableLocation({ annotationId: 'L', fieldKey: 'items', steps: [], rowId: null });
  render(
    <EditorContext.Provider value={harness.context}>
      <div class="editor-center">
        <TableWindow panel={panel} />
      </div>
    </EditorContext.Provider>,
  );
  harness.ui.selection.value = { kind: 'marking', id: 'M3' };
  return { harness, user: userEvent.setup() };
}

const rowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="${id}"]`)!;
const priceOf = (h: Harness, id: string) =>
  tableRows(annotationOf(h.project(), 'L').values?.items).find((r) => r._id === id)
    ?.price;

describe('the object cell and the side pane', () => {
  it('the grid shows the object as a read-only summary, with no editor in the cell', () => {
    setup();
    const cell = rowOf('R1').querySelector('[data-focus="items:R1:price"]')!;
    expect(cell.textContent).toContain('amount: 3');
    expect(cell.querySelector('input, select, textarea')).toBeNull();
    // No row selected: no side pane.
    expect(document.querySelector('.table-aside')).toBeNull();
  });

  it('selecting a row opens the pane with its object columns and keeps the tables inside as the next level', async () => {
    const { user } = setup();
    await user.click(within(rowOf('R1')).getByDisplayValue('Hat'));
    const pane = await screen.findByRole('complementary', {
      name: 'Object fields of Hat',
    });
    expect((within(pane).getByLabelText('amount') as HTMLInputElement).value).toBe('3');
    // The row's table inside `price` is open as the next level.
    expect(document.querySelector('[data-level="1"]')).toBeTruthy();
    expect(screen.getAllByText('price › tiers').length).toBeGreaterThan(0);
  });

  it('an edit in the pane is one undo entry; the summary and Undo follow', async () => {
    const { harness, user } = setup();
    await user.click(within(rowOf('R1')).getByDisplayValue('Hat'));
    const amount = (await screen.findByLabelText('amount')) as HTMLInputElement;
    await user.clear(amount);
    await user.type(amount, '9');
    await user.tab();
    expect(priceOf(harness, 'R1')).toMatchObject({ amount: 9 });
    await waitFor(() =>
      expect(
        rowOf('R1').querySelector('[data-focus="items:R1:price"]')?.textContent,
      ).toContain('amount: 9'),
    );
    act(() => {
      harness.store.undo();
    });
    expect(priceOf(harness, 'R1')).toMatchObject({ amount: 3 });
  });

  it('the pane is read-only when the window is', async () => {
    const { user } = setup(true);
    await user.click(rowOf('R1'));
    expect(((await screen.findByLabelText('amount')) as HTMLInputElement).disabled).toBe(
      true,
    );
  });

  it('a pending subfield link lands on the row with the pane open at the subfield', async () => {
    const { harness } = setup();
    // R2 has no price: `amount` is required, so it is a pending item at `price.amount`.
    const project = harness.project();
    const issue = [...(harness.context.derived.issues.value.get('L') ?? [])].find(
      (i) => i.rowId === 'R2' && i.column === 'price.amount',
    );
    expect(issue).toBeTruthy();
    act(() => {
      revealTableRow(harness.ui, project, rowLocation(project, 'L', 'items', 'R2'), {
        column: 'price.amount',
      });
    });
    const amount = (await screen.findByLabelText('amount')) as HTMLInputElement;
    expect(tableLocation.value?.rowId).toBe('R2');
    await waitFor(() => expect(document.activeElement).toBe(amount));
  });
});

describe('revealing a subfield of a collapsed section', () => {
  it('opens the sections above the subfield so the field takes the focus', async () => {
    const { harness, user } = setup();
    await user.click(within(rowOf('R1')).getByDisplayValue('Hat'));
    await user.click(await screen.findByRole('button', { name: 'Show or hide price' }));
    expect(screen.queryByLabelText('amount')).toBeNull();
    const project = harness.project();
    act(() => {
      revealTableRow(harness.ui, project, rowLocation(project, 'L', 'items', 'R1'), {
        column: 'price.amount',
      });
    });
    const amount = (await screen.findByLabelText('amount')) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(amount));
  });
});

describe('the Details summary of the table', () => {
  it('a row with a pending subfield inside its object shows the pending icon with the reason', () => {
    const harness = createHarness(world());
    renderLive(harness, (p) => {
      const annotation = annotationOf(p, 'L');
      const field = typeOfAnnotation(p, annotation)!.type.fields.find(
        (f) => f.key === 'items',
      ) as Extract<SpecField, { type: 'table' }>;
      return (
        <TableField
          field={field}
          project={p}
          annotation={annotation}
          readOnly={false}
          onGoToAnnotation={() => undefined}
        />
      );
    });
    const items = [...document.querySelectorAll<HTMLElement>('.table-summary-item')];
    const warned = (id: string) =>
      items
        .find((li) => li.dataset['rowId'] === id)
        ?.querySelector('.table-summary-warning');
    // R2 has no price: `price.amount` is required and empty. R1 is complete.
    expect(warned('R2')?.getAttribute('aria-label')).toContain('required and empty');
    expect(warned('R1')).toBeFalsy();
  });
});

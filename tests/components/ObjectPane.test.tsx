// The side pane of the Table window (stage #4557, OB7, decision 28): the selected row's object columns, one section
// each with the Details rules (inner `visibleWhen`, pending items per subfield), a table inside an object as a
// summary that opens the next level, and one undo entry per edit.
import { act, cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addTableRow,
  setTableCell,
  setTableCells,
  tableRows,
  typeOfAnnotation,
  type Project,
  type SpecField,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import { getIn } from '../../src/model/objectPath';
import { ObjectPane } from '../../src/ui/table/ObjectPane';
import { objectProject, type Raw } from '../model/objectFixtures';
import { annotationOf, createHarness, renderLive } from './harness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

type TableField = Extract<SpecField, { type: 'table' }>;

function withRow(edit?: (raw: Raw) => void): Project {
  let p = objectProject(edit);
  p = addTableRow(p, 'L', 'items', 'R1');
  p = setTableCell(p, 'L', 'items', 'R1', 'name', 'Hat');
  p = setTableCells(p, 'L', 'items', 'R1', { 'price.amount': 3 });
  p = addTableRow(p, 'L', 'items', 'R1T', { rowId: 'R1', column: 'price.tiers' });
  return p;
}

function setup(readOnly = false, edit?: (raw: Raw) => void) {
  const harness = createHarness(withRow(edit), readOnly);
  const open = vi.fn();
  renderLive(harness, (p) => {
    const annotation = annotationOf(p, 'L');
    const type = typeOfAnnotation(p, annotation)!.type;
    const table = type.fields.find((f) => f.key === 'items') as TableField;
    const row = tableRows(annotation.values?.items).find((r) => r._id === 'R1')!;
    return (
      <ObjectPane
        project={p}
        annotation={annotation}
        readOnly={readOnly}
        onGoToAnnotation={() => undefined}
        rootKey="items"
        table={table}
        row={row}
        subTables={[
          {
            key: 'price.tiers',
            label: 'Price › Tiers',
            count: (r) => tableRows(getIn(r, ['price', 'tiers'])).length,
            open,
          },
        ]}
      />
    );
  });
  return { harness, open, user: userEvent.setup() };
}

const priceOf = (h: ReturnType<typeof createHarness>) => {
  const rows = tableRows(annotationOf(h.project(), 'L').values?.items);
  return rows.find((r) => r._id === 'R1')?.price;
};

describe('ObjectPane', () => {
  it("shows a section for the row's object column with its inner fields, not an empty cell", () => {
    setup();
    expect(screen.getByRole('button', { name: 'Show or hide price' })).toBeTruthy();
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('3');
    expect(screen.getByRole('button', { name: /usd/ })).toBeTruthy();
  });

  it('an edit writes the inner path of the row in one undo entry, and Undo restores it', async () => {
    const { harness, user } = setup();
    const before = priceOf(harness);
    const amount = screen.getByLabelText('amount') as HTMLInputElement;
    await user.clear(amount);
    await user.type(amount, '9');
    await user.tab();
    expect(priceOf(harness)).toMatchObject({ amount: 9 });
    act(() => {
      harness.store.undo();
    });
    // One undo takes the whole edit.
    expect(priceOf(harness)).toEqual(before);
  });

  it('a table inside the object is a summary that opens the next level', async () => {
    const { open, user } = setup();
    const button = screen.getByRole('button', { name: /1 row/ });
    await user.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]?.[0]).toMatchObject({ _id: 'R1' });
  });

  it('a required subfield left empty is a pending item on the field and the section', async () => {
    const { harness, user } = setup();
    const amount = screen.getByLabelText('amount') as HTMLInputElement;
    await user.clear(amount);
    await user.tab();
    expect(harness.project()).toBeTruthy();
    expect(amount.getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('.field-group-pending')).toBeTruthy();
  });

  it('the inner visibleWhen hides a subfield, with no hidden-fields line', () => {
    setup(false, (raw) => {
      const price = raw.layers[0].annotationTypes[1].fields[0].columns[1];
      price.fields.find((f: Raw) => f.key === 'link').visibleWhen = { currency: 'eur' };
    });
    expect(screen.queryByText(/hidden fields?/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Show|Hide)$/ })).toBeNull();
    expect(screen.queryByLabelText('link')).toBeNull();
  });

  it('the subfield carries the focus key of its cell, so a link can land on it', () => {
    setup();
    const field = document.querySelector('[data-focus="items:R1:price.amount"]');
    expect(field).toBeTruthy();
    expect(within(field as HTMLElement).getByLabelText('amount')).toBeTruthy();
  });

  it('is read-only when the window is', () => {
    setup(true);
    expect((screen.getByLabelText('amount') as HTMLInputElement).disabled).toBe(true);
  });

  it('the store action takes the column as a dotted text or a list of keys, one undo entry each', () => {
    const { harness } = setup();
    act(() => {
      harness.actions.setTableCell('L', 'items', 'R1', 'price.amount', 5);
    });
    expect(priceOf(harness)).toMatchObject({ amount: 5 });
    act(() => {
      harness.actions.setTableCell('L', 'items', 'R1', ['price', 'amount'], 6);
    });
    expect(priceOf(harness)).toMatchObject({ amount: 6 });
    act(() => {
      harness.store.undo();
    });
    expect(priceOf(harness)).toMatchObject({ amount: 5 });
    act(() => {
      harness.store.undo();
    });
    expect(priceOf(harness)).toMatchObject({ amount: 3 });
  });
});

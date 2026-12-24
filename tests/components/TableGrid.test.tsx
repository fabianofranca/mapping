import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpecField, TableRow } from '../../src/model';
import { locale } from '../../src/store/settings';
import {
  clampColumnWidth,
  columnWidth,
  columnWidthKey,
  COLUMN_MAX,
  COLUMN_MIN,
  setColumnWidth,
} from '../../src/store/tableColumns';
import {
  CELL_PADDING,
  fitWidth,
  NUMBER_ARROW,
  SELECT_ARROW,
} from '../../src/ui/table/columnFit';
import { TableGrid, type TableGridProps } from '../../src/ui/table/TableGrid';

// TW2 (#4128): the table grid with resizable columns, content widths and `enum` as a select.

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

const OK = { ok: true, value: undefined } as const;
// Every text is 10 px per character: the fit is predictable.
const measure = (text: string) => text.length * 10;

let counter = 0;
// A new type id per test: the saved widths are module state shared by the file.
let typeId = '';

beforeEach(() => {
  locale.value = 'en-US';
  counter += 1;
  typeId = `t${counter}`;
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const field: TableFieldDef = {
  key: 'items',
  type: 'table',
  rowLabel: 'name',
  columns: [
    { key: 'name', type: 'string', required: true },
    { key: 'note', type: 'string' },
  ],
};

const rows: TableRow[] = [
  { _id: 'r1', name: 'alpha', note: 'a long note here' },
  { _id: 'r2', name: 'be', note: 'x' },
];

function keyOf(column: string) {
  return columnWidthKey({ specId: 'spec', typeId, fieldKey: 'items', column });
}

function setup(over: Partial<TableGridProps> = {}) {
  const props: TableGridProps = {
    field,
    rows,
    readOnly: false,
    widthKey: { specId: 'spec', typeId },
    measure,
    onSetCell: () => OK,
    onMoveRow: vi.fn(),
    onRemoveRow: vi.fn(),
    ...over,
  };
  const view = render(<TableGrid {...props} />);
  return { props, ...view };
}

function separator(name: string) {
  return screen.getByRole('separator', { name: `Width of column ${name}` });
}

function width(name: string): number {
  return Number(separator(name).getAttribute('aria-valuenow'));
}

describe('TableGrid: the separator of each value column', () => {
  it('has a name, a value and the token limits; the grip, # and actions columns have none', () => {
    setup();
    const separators = screen.getAllByRole('separator');
    expect(separators).toHaveLength(2);
    const name = separator('name');
    expect(name.getAttribute('aria-orientation')).toBe('vertical');
    expect(Number(name.getAttribute('aria-valuemin'))).toBe(COLUMN_MIN);
    expect(Number(name.getAttribute('aria-valuemax'))).toBe(COLUMN_MAX);
    expect(name.getAttribute('aria-valuenow')).not.toBeNull();
    expect(name.tabIndex).toBe(0);
    const headers = screen.getAllByRole('columnheader', { hidden: true });
    // grip, #, name, note, actions.
    expect(headers).toHaveLength(5);
    for (const index of [0, 1, 4]) {
      expect(within(headers[index]!).queryByRole('separator')).toBeNull();
    }
    expect(within(headers[2]!).getByRole('separator')).toBe(name);
  });

  it('carries the hint as its description', () => {
    setup();
    expect(separator('name').getAttribute('title')).toBe(
      'Drag to resize. Double-click fits the content. Left and right arrows with focus; Shift for a larger step.',
    );
  });
});

describe('TableGrid: dragging a separator', () => {
  const widthAfterDrag = (pointerType: string) => {
    setup();
    const handle = separator('name');
    const start = width('name');
    fireEvent.pointerDown(handle, {
      button: 0,
      clientX: 100,
      pointerId: 1,
      pointerType,
    });
    fireEvent.pointerMove(handle, { clientX: 130, pointerId: 1, pointerType });
    expect(width('name')).toBe(clampColumnWidth(start + 30));
    fireEvent.pointerMove(handle, { clientX: 150, pointerId: 1, pointerType });
    fireEvent.pointerUp(handle, { clientX: 150, pointerId: 1, pointerType });
    return { start, handle };
  };

  it('with the mouse changes the width and saves it under the type key', () => {
    const { start } = widthAfterDrag('mouse');
    expect(width('name')).toBe(clampColumnWidth(start + 50));
    expect(columnWidth(keyOf('name'))).toBe(clampColumnWidth(start + 50));
    // The other column is untouched (it has no saved width).
    expect(columnWidth(keyOf('note'))).toBeNull();
  });

  it('with touch does the same', () => {
    const { start } = widthAfterDrag('touch');
    expect(width('name')).toBe(clampColumnWidth(start + 50));
    expect(columnWidth(keyOf('name'))).toBe(clampColumnWidth(start + 50));
  });

  it('does not save while the pointer is still down, and a move after the release is ignored', () => {
    setup();
    const handle = separator('name');
    const start = width('name');
    fireEvent.pointerDown(handle, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 20, pointerId: 1 });
    expect(columnWidth(keyOf('name'))).toBeNull();
    fireEvent.pointerUp(handle, { clientX: 20, pointerId: 1 });
    expect(columnWidth(keyOf('name'))).toBe(clampColumnWidth(start + 20));
    fireEvent.pointerMove(handle, { clientX: 90, pointerId: 1 });
    expect(width('name')).toBe(clampColumnWidth(start + 20));
  });

  it('keeps the pointer captured: leaving the separator does not end the drag', () => {
    const capture = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: capture,
    });
    try {
      setup();
      const handle = separator('name');
      const start = width('name');
      fireEvent.pointerDown(handle, { button: 0, clientX: 0, pointerId: 7 });
      expect(capture).toHaveBeenCalledWith(7);
      fireEvent.pointerLeave(handle, { pointerId: 7 });
      fireEvent.pointerOut(handle, { pointerId: 7 });
      fireEvent.pointerMove(handle, { clientX: 25, pointerId: 7 });
      expect(width('name')).toBe(clampColumnWidth(start + 25));
      fireEvent.pointerUp(handle, { clientX: 25, pointerId: 7 });
      expect(columnWidth(keyOf('name'))).toBe(clampColumnWidth(start + 25));
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
    }
  });

  it('a canceled drag ends and keeps the width shown', () => {
    setup();
    const handle = separator('name');
    const start = width('name');
    fireEvent.pointerDown(handle, { button: 0, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 10, pointerId: 1 });
    fireEvent.pointerCancel(handle, { pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 99, pointerId: 1 });
    expect(width('name')).toBe(clampColumnWidth(start + 10));
  });

  it('a secondary button does not start a drag', () => {
    setup();
    const handle = separator('name');
    const start = width('name');
    fireEvent.pointerDown(handle, { button: 2, clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 50, pointerId: 1 });
    expect(width('name')).toBe(start);
  });
});

describe('TableGrid: the keyboard on a separator', () => {
  it('←/→ change the width by 16 px and Shift by 64 px, saving each step', async () => {
    const user = userEvent.setup();
    setColumnWidth(keyOf('name'), 300);
    setup();
    separator('name').focus();
    await user.keyboard('{ArrowRight}');
    expect(width('name')).toBe(316);
    expect(columnWidth(keyOf('name'))).toBe(316);
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(width('name')).toBe(284);
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(width('name')).toBe(348);
    await user.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    expect(width('name')).toBe(284);
    expect(columnWidth(keyOf('name'))).toBe(284);
  });

  it('clamps to the tokens', async () => {
    const user = userEvent.setup();
    setColumnWidth(keyOf('name'), COLUMN_MAX - 10);
    setColumnWidth(keyOf('note'), COLUMN_MIN + 10);
    setup();
    separator('name').focus();
    await user.keyboard('{ArrowRight}');
    expect(width('name')).toBe(COLUMN_MAX);
    separator('note').focus();
    await user.keyboard('{ArrowLeft}');
    expect(width('note')).toBe(COLUMN_MIN);
  });
});

describe('TableGrid: content widths', () => {
  const padding = CELL_PADDING;

  it('double-click saves the fitted width', () => {
    setColumnWidth(keyOf('name'), 500);
    setup();
    expect(width('name')).toBe(500);
    fireEvent.dblClick(separator('name'));
    const fitted = fitWidth(measure, {
      label: 'name',
      required: true,
      cells: ['alpha', 'be'],
    });
    expect(fitted).toBe(clampColumnWidth(50 + padding)); // "alpha": 5 characters
    expect(width('name')).toBe(fitted);
    expect(columnWidth(keyOf('name'))).toBe(fitted);
  });

  it('without a saved width the column takes the fitted width, and nothing is saved', () => {
    setup();
    expect(width('note')).toBe(
      fitWidth(measure, {
        label: 'note',
        required: false,
        cells: ['a long note here', 'x'],
      }),
    );
    expect(width('note')).toBe(clampColumnWidth(160 + padding));
    expect(columnWidth(keyOf('note'))).toBeNull();
  });

  it('a saved width wins over the fit', () => {
    setColumnWidth(keyOf('note'), 222);
    setup();
    expect(width('note')).toBe(222);
  });

  it('an edit to a cell does not refit the column', () => {
    const { props, rerender } = setup();
    const before = width('note');
    rerender(
      <TableGrid
        {...props}
        rows={[
          { _id: 'r1', name: 'alpha', note: 'a much much much longer note' },
          rows[1]!,
        ]}
      />,
    );
    expect(width('note')).toBe(before);
  });

  it('another field refits the columns', () => {
    const { props, rerender } = setup();
    const other: TableFieldDef = { ...field, key: 'other' };
    rerender(
      <TableGrid
        {...props}
        field={other}
        rows={[{ _id: 'q', name: 'x', note: 'abcdefghij' }]}
      />,
    );
    expect(width('note')).toBe(clampColumnWidth(100 + padding));
  });

  it('uses the injected cellText for the text of a column (a ref shows its label)', () => {
    setup({
      cellText: (row, column) => (column.key === 'note' ? `ref-${row._id}` : undefined),
    });
    expect(width('note')).toBe(clampColumnWidth(60 + padding));
  });

  it('an enum column fits its longest option plus the select arrow', () => {
    const withEnum: TableFieldDef = {
      key: 'items',
      type: 'table',
      columns: [{ key: 'kind', type: 'enum', options: ['aa', 'bbbbbb', 'c'] }],
    };
    setup({ field: withEnum, rows: [{ _id: 'r1', kind: 'c' }] });
    expect(width('kind')).toBe(clampColumnWidth(60 + padding + SELECT_ARROW));
  });

  it('a number column with suggestions adds the room of its arrow', () => {
    const withNumbers: TableFieldDef = {
      key: 'items',
      type: 'table',
      columns: [{ key: 'size', type: 'number', suggestions: [12, 14] }],
    };
    setup({ field: withNumbers, rows: [{ _id: 'r1', size: 123456 }] });
    expect(NUMBER_ARROW).toBeGreaterThan(0);
    expect(width('size')).toBe(clampColumnWidth(60 + padding + NUMBER_ARROW));
  });

  it('the template of the columns comes from the widths, in pixels', () => {
    setColumnWidth(keyOf('name'), 200);
    setColumnWidth(keyOf('note'), 120);
    setup();
    const grid = screen.getByRole('table', { name: 'items' });
    const template = grid.style.gridTemplateColumns;
    expect(template).toContain('200px 120px');
    expect(template).not.toContain('1fr 1fr');
  });
});

describe('TableGrid: enum cells are a select', () => {
  it.each([2, 3])(
    'an enum column of %i options has a select and no segmented group',
    (n) => {
      const options = ['one', 'two', 'three'].slice(0, n);
      const withEnum: TableFieldDef = {
        key: 'items',
        type: 'table',
        rowLabel: 'name',
        columns: [
          { key: 'name', type: 'string' },
          { key: 'kind', type: 'enum', options },
        ],
      };
      setup({ field: withEnum, rows: [{ _id: 'r1', name: 'x', kind: 'two' }] });
      const select = screen.getByRole('combobox', { name: 'kind (x)' });
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['(none)', ...options]);
      expect(screen.queryByRole('group', { name: 'kind (x)' })).toBeNull();
    },
  );
});

describe('TableGrid: structure', () => {
  it('the header row is the first child of the grid (the sticky rule needs it)', () => {
    setup();
    const grid = screen.getByRole('table', { name: 'items' });
    expect(grid.firstElementChild?.classList.contains('grid-head')).toBe(true);
    expect(grid.firstElementChild?.getAttribute('role')).toBe('row');
  });

  it('draws the sub-table cells after the value columns', () => {
    const open = vi.fn();
    setup({
      subTables: [
        {
          key: 'children',
          label: 'Children',
          count: (row) => (row._id === 'r1' ? 3 : 1),
          open,
        },
      ],
    });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toContain('Children');
    const first = screen.getByRole('button', { name: /^3 rows/ });
    expect(screen.getByRole('button', { name: /^1 row/ })).toBeTruthy();
    fireEvent.click(first);
    expect(open).toHaveBeenCalledWith(rows[0]);
    // After the value columns, before the actions.
    const cells = first.closest('[role="row"]')!.querySelectorAll('[role="cell"]');
    const index = [...cells].indexOf(first.closest('[role="cell"]')!);
    expect(index).toBe(cells.length - 2);
  });

  it('has the table role and a name without rows', () => {
    setup({ rows: [] });
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('No rows.')).toBeTruthy();
  });
});

describe('TableGrid: an object column (stage #4557, OB7)', () => {
  const withObject: TableFieldDef = {
    key: 'items',
    type: 'table',
    columns: [
      { key: 'name', type: 'string' },
      { key: 'price', type: 'object', fields: [{ key: 'amount', type: 'number' }] },
    ],
  };

  it('draws the cell the caller gives, read-only, with the focus key of the column', () => {
    setup({
      field: withObject,
      rows: [{ _id: 'r1', name: 'Hat', price: { amount: 3 } }],
      renderObjectCell: ({ row, column }) => (
        <span data-testid="object-cell">{`${column.key}:${row._id}`}</span>
      ),
    });
    const cell = screen.getByTestId('object-cell');
    expect(cell.textContent).toBe('price:r1');
    expect(cell.closest('[data-focus]')?.getAttribute('data-focus')).toBe(
      'items:r1:price',
    );
    expect(cell.closest('[data-cell-value]')?.querySelector('input')).toBeNull();
  });

  it('leaves the cell empty without a renderer (the creation form)', () => {
    setup({
      field: withObject,
      rows: [{ _id: 'r1', name: 'Hat', price: { amount: 3 } }],
    });
    expect(screen.queryByText('3')).toBeNull();
  });
});

// Stage #5789, decisions 20 and 55: a yes/no cell shows only its checkbox.
describe('TableGrid: a yes/no cell', () => {
  const columns: TableFieldDef['columns'] = [
    { key: 'name', type: 'string' },
    { key: 'on', type: 'string' },
  ];
  const booleanField: TableFieldDef = { ...field, columns };
  const booleanRows: TableRow[] = [{ _id: 'r1', name: 'alpha', on: false }];
  const columnControls: TableGridProps['columnControls'] = {
    columns: [
      { id: 'name', name: 'name', type: 'string', fixed: false, required: false },
      { id: 'on', name: 'on', type: 'boolean', fixed: false, required: false },
    ],
    sections: false,
    onAdd: () => OK,
    onRename: () => OK,
    onType: () => OK,
    onMove: () => OK,
    onRemove: () => OK,
    onSectionTitle: () => OK,
  };

  const setupBoolean = (over: Partial<TableGridProps> = {}) =>
    setup({ field: booleanField, rows: booleanRows, columnControls, ...over });

  it('keeps its name (column and row) for screen readers only', () => {
    setupBoolean();
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'on (alpha)' });
    expect(box.checked).toBe(false);
    expect(screen.getByText('on (alpha)').closest('.visually-hidden')).not.toBeNull();
  });

  it('toggles by a click on the label that fills the cell', async () => {
    const onSetCell = vi.fn(() => OK);
    setupBoolean({ onSetCell });
    const box = screen.getByRole('checkbox', { name: 'on (alpha)' });
    await userEvent.setup().click(box.closest('label')!);
    expect(onSetCell).toHaveBeenCalledWith('r1', 'on', true);
  });

  it('is as narrow as its header: the value text does not widen the column', () => {
    setupBoolean();
    expect(width('on')).toBe(
      fitWidth(measure, { label: 'on', required: false, cells: [] }),
    );
  });
});

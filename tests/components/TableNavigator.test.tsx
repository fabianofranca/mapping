import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TableRow } from '../../src/model';
import type {
  TableLocation,
  TableSchema,
  TableView,
} from '../../src/store/tableNavigation';
import { TableNavigator } from '../../src/ui/table/TableNavigator';

// The Table window's navigator: panes, path, tabs and read-only levels over a synthetic
// four-level schema (sections › dishes › groups/sizes › extras).

afterEach(cleanup);

const extras: TableSchema = {
  key: 'extras',
  label: 'Extras',
  rowLabel: 'name',
  columns: [{ key: 'name', label: 'Name' }],
};
const groups: TableSchema = {
  key: 'groups',
  label: 'Groups',
  rowLabel: 'name',
  columns: [
    { key: 'name', label: 'Name' },
    { key: 'extras', label: 'Extras', table: extras },
  ],
};
const sizes: TableSchema = {
  key: 'sizes',
  label: 'Sizes',
  columns: [{ key: 'size', label: 'Size' }],
};
const dishes: TableSchema = {
  key: 'dishes',
  label: 'Dishes',
  rowLabel: 'name',
  columns: [
    { key: 'name', label: 'Name' },
    { key: 'groups', label: 'Groups', table: groups },
    { key: 'sizes', label: 'Sizes', table: sizes },
  ],
};
const sections: TableSchema = {
  key: 'sections',
  label: 'Sections',
  rowLabel: 'name',
  columns: [
    { key: 'name', label: 'Name' },
    { key: 'dishes', label: 'Dishes', table: dishes },
  ],
};
const notes: TableSchema = {
  key: 'notes',
  label: 'Notes',
  columns: [{ key: 'text', label: 'Text' }],
};

const rows: TableRow[] = [
  {
    _id: 'S1',
    name: 'Mains',
    dishes: [
      {
        _id: 'D1',
        name: 'Pasta',
        groups: [
          { _id: 'G1', name: 'Sauces', extras: [{ _id: 'E1', name: 'Pesto' }] },
          { _id: 'G2', name: 'Cheese' },
        ],
        sizes: [{ _id: 'Z1', size: 'L' }],
      },
      { _id: 'D2', name: 'Soup' },
    ],
  },
  { _id: 'S2', name: 'Desserts', dishes: [{ _id: 'D3', name: 'Cake' }] },
];

const start: TableLocation = {
  annotationId: 'A1',
  fieldKey: 'sections',
  steps: [],
  rowId: null,
};

interface HarnessProps {
  readonly initial?: TableLocation;
  readonly view?: TableView;
  readonly bound?: readonly string[];
  readonly tables?: readonly { schema: TableSchema; rows: readonly TableRow[] }[];
  readonly spy?: (next: TableLocation) => void;
}

function Harness({
  initial = start,
  view = 'two',
  bound = [],
  tables = [{ schema: sections, rows }],
  spy,
}: HarnessProps) {
  const [location, setLocation] = useState(initial);
  return (
    <TableNavigator
      annotationName="Menu"
      tables={tables}
      location={location}
      view={view}
      onLocation={(next) => {
        spy?.(next);
        setLocation(next);
      }}
      bindLevel={(level) =>
        bound.includes(level.schema.key)
          ? {
              render: (ctx) => (
                <div data-testid={`bound-${level.schema.key}`}>
                  {level.rows.map((r) => (
                    <div key={r._id} data-row-id={r._id} role="row">
                      {String(r._id)}
                      {ctx.subTables.map((s) => (
                        <button key={s.key} type="button" onClick={() => s.open(r)}>
                          {`open ${s.key} ${r._id}`}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              ),
            }
          : null
      }
    />
  );
}

const panes = (container: Element) =>
  [...container.querySelectorAll<HTMLElement>('section.table-pane')].map(
    (p) => p.dataset['level'],
  );
const path = (container: Element) =>
  container.querySelector<HTMLElement>('nav.table-path')!;
const row = (container: Element, id: string) =>
  container.querySelector<HTMLElement>(`[data-row-id="${id}"]`)!;

describe('TableNavigator', () => {
  it('one level: one pane, the path shows the annotation then the current field label', () => {
    const { container } = render(<Harness />);
    expect(panes(container)).toEqual(['0']);
    const nav = path(container);
    expect(nav.textContent).toContain('Menu');
    const current = within(nav).getByText('Sections');
    expect(current.getAttribute('aria-current')).toBe('location');
  });

  it('two levels: selecting another parent row swaps the child; "N rows" opens it', () => {
    const { container } = render(<Harness />);
    fireEvent.click(row(container, 'S1'));
    expect(panes(container)).toEqual(['0', '1']);
    expect(row(container, 'D1')).toBeTruthy();
    expect(row(container, 'D3')).toBeNull();
    expect(row(container, 'S1').classList.contains('is-current-row')).toBe(true);
    fireEvent.click(row(container, 'S2'));
    expect(row(container, 'D3')).toBeTruthy();
    expect(row(container, 'D1')).toBeNull();
    expect(row(container, 'S1').classList.contains('is-current-row')).toBe(false);
    expect(row(container, 'S2').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(row(container, 'S2').querySelector('button')!);
    expect(row(container, 'D3')).toBeTruthy();
    // the bound pane's own "N rows" buttons open too
  });

  it('a bound pane gets the sub-table cells and opens a child through them', () => {
    const spy = vi.fn();
    const { container } = render(<Harness bound={['sections']} spy={spy} />);
    fireEvent.click(screen.getByText('open dishes S2'));
    expect(spy).toHaveBeenLastCalledWith(
      expect.objectContaining({ steps: [{ rowId: 'S2', column: 'dishes' }] }),
    );
    expect(row(container, 'D3')).toBeTruthy();
  });

  it('going to level 3 slides the panes and the path gains crumbs; a crumb goes back', () => {
    const { container } = render(
      <Harness
        initial={{
          ...start,
          steps: [
            { rowId: 'S1', column: 'dishes' },
            { rowId: 'D1', column: 'groups' },
          ],
        }}
      />,
    );
    expect(panes(container)).toEqual(['1', '2']);
    const nav = path(container);
    expect(nav.textContent).toMatch(/Sections.*Mains.*Dishes.*Pasta.*Groups/);
    expect(within(nav).getByText('Groups').getAttribute('aria-current')).toBe('location');
    fireEvent.click(within(nav).getByText('Dishes'));
    expect(panes(container)).toEqual(['0', '1']);
    expect(path(container).textContent).not.toContain('Pasta');
  });

  it('a row with two sub-table columns shows tabs in its child pane', () => {
    const { container } = render(
      <Harness initial={{ ...start, steps: [{ rowId: 'S1', column: 'dishes' }] }} />,
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    fireEvent.click(row(container, 'D1'));
    const tabs = screen.getByRole('tablist', { name: /./ });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((x) => x.textContent),
    ).toEqual(['Groups', 'Sizes']);
    expect(row(container, 'G1')).toBeTruthy();
    fireEvent.click(within(tabs).getByText('Sizes'));
    expect(row(container, 'Z1')).toBeTruthy();
    expect(row(container, 'G1')).toBeNull();
    // the column last used is remembered at that level
    fireEvent.click(row(container, 'D2'));
    expect(container.querySelector('[data-level="2"]')).toBeTruthy();
    fireEvent.click(row(container, 'D1'));
    expect(row(container, 'Z1')).toBeTruthy();
  });

  it('an annotation with two table fields shows tabs in its first pane', () => {
    const { container } = render(
      <Harness
        tables={[
          { schema: sections, rows },
          { schema: notes, rows: [{ _id: 'N1', text: 'hi' }] },
        ]}
      />,
    );
    const tabs = screen.getByRole('tablist');
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((x) => x.textContent),
    ).toEqual(['Sections', 'Notes']);
    fireEvent.click(within(tabs).getByText('Notes'));
    expect(row(container, 'N1')).toBeTruthy();
    expect(row(container, 'S1')).toBeNull();
    expect(path(container).textContent).toContain('Notes');
  });

  it('focusing or clicking the row that is already open keeps the deeper path', () => {
    const initial = {
      ...start,
      steps: [
        { rowId: 'S1', column: 'dishes' },
        { rowId: 'D1', column: 'groups' },
      ],
    };
    const spy = vi.fn();
    const { container } = render(
      <Harness initial={initial} view="columns" bound={['sections']} spy={spy} />,
    );
    fireEvent.focusIn(row(container, 'S1'));
    fireEvent.click(row(container, 'S1'));
    expect(spy).not.toHaveBeenCalled();
    expect(panes(container)).toEqual(['0', '1', '2']);
  });

  it('columns view draws one pane per level', () => {
    const { container } = render(
      <Harness
        view="columns"
        initial={{
          ...start,
          steps: [
            { rowId: 'S1', column: 'dishes' },
            { rowId: 'D1', column: 'groups' },
          ],
        }}
      />,
    );
    expect(panes(container)).toEqual(['0', '1', '2']);
  });

  it('a level with no binding is read-only: no input, select, menu or editable cell', () => {
    const { container } = render(
      <Harness initial={{ ...start, steps: [{ rowId: 'S1', column: 'dishes' }] }} />,
    );
    expect(container.querySelector('input, select, textarea')).toBeNull();
    expect(container.querySelector('[contenteditable]')).toBeNull();
    expect(container.querySelector('[aria-haspopup]')).toBeNull();
    expect(container.querySelector('[draggable="true"]')).toBeNull();
    expect(within(container as HTMLElement).getAllByText('Mains').length).toBeGreaterThan(
      0,
    );
    const buttons = [...container.querySelectorAll('.table-pane button')].map(
      (b) => b.textContent,
    );
    expect(buttons.length).toBeGreaterThan(0);
  });
});

describe('object columns and the side pane (stage #4557, OB7)', () => {
  const tiers: TableSchema = {
    key: 'tiers',
    label: 'Tiers',
    columns: [{ key: 'from', label: 'From' }],
  };
  const items: TableSchema = {
    key: 'items',
    label: 'Items',
    rowLabel: 'name',
    columns: [
      { key: 'name', label: 'Name' },
      {
        key: 'price',
        label: 'Price',
        fields: [{ key: 'tiers', label: 'Tiers', table: tiers }],
      },
    ],
  };
  const itemRows: TableRow[] = [
    { _id: 'I1', name: 'Hat', price: { tiers: [{ _id: 'T1', from: 1 }] } },
    { _id: 'I2', name: 'Cap' },
  ];

  function Nav({ initial }: { readonly initial: TableLocation }) {
    const [location, setLocation] = useState(initial);
    return (
      <TableNavigator
        annotationName="List"
        tables={[{ schema: items, rows: itemRows }]}
        location={location}
        view="two"
        onLocation={setLocation}
        bindLevel={(level) =>
          level.schema.key === 'items'
            ? {
                render: () => (
                  <div>
                    {level.rows.map((r) => (
                      <div key={r._id} data-row-id={r._id} role="row">
                        {String(r._id)}
                      </div>
                    ))}
                  </div>
                ),
                aside: (ctx, rowId) => (
                  <aside data-testid="aside">{`pane of ${rowId}: ${ctx.subTables
                    .map(
                      (s) =>
                        `${s.key}=${s.count(itemRows.find((r) => r._id === rowId)!)}`,
                    )
                    .join(',')}`}</aside>
                ),
              }
            : null
        }
      />
    );
  }

  const first: TableLocation = {
    annotationId: 'L',
    fieldKey: 'items',
    steps: [],
    rowId: null,
  };

  it('draws the side pane beside the level of the selected row, none without one', () => {
    render(<Nav initial={first} />);
    expect(screen.queryByTestId('aside')).toBeNull();
    cleanup();
    render(<Nav initial={{ ...first, rowId: 'I2' }} />);
    expect(screen.getByTestId('aside').textContent).toBe('pane of I2: price.tiers=0');
  });

  it('a row with a table inside its object opens it as the next level, the pane staying on the row', () => {
    const { container } = render(<Nav initial={first} />);
    fireEvent.click(container.querySelector('[data-row-id="I1"]')!);
    // The count of a table inside an object reads the cell through its dotted path.
    expect(screen.getByTestId('aside').textContent).toBe('pane of I1: price.tiers=1');
    expect(container.querySelector('[data-level="1"]')?.getAttribute('aria-label')).toBe(
      'Table: Tiers',
    );
    // The crumb names the table inside the object by its path label.
    expect(
      within(container.querySelector('.table-path')!).getByText('Price › Tiers'),
    ).toBeTruthy();
  });
});

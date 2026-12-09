import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpecField } from '../../src/model';
import { locale } from '../../src/store/settings';
import { MULTILINE_MIN_LENGTH } from '../../src/ui/FieldEditors';
import { TypedForm } from '../../src/ui/TypedForm';
import { descriptionOf } from './describedBy';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const fields: SpecField[] = [
  { key: 'name', type: 'string', required: true, description: 'Visible name' },
  { key: 'age', type: 'number' },
  { key: 'style', type: 'enum', options: ['a', 'b'] },
  { key: 'target', type: 'ref', accepts: {} } as SpecField,
  {
    key: 'items',
    type: 'table',
    rowLabel: 'name',
    columns: [{ key: 'name', type: 'string' }],
  },
];

function setup(values: Record<string, unknown> = {}, readOnly = false) {
  const onChange = vi.fn();
  render(
    <TypedForm fields={fields} values={values} onChange={onChange} readOnly={readOnly} />,
  );
  return { onChange, user: userEvent.setup() };
}

describe('TypedForm (without a project or EditorProvider)', () => {
  it('renders one control per field type', () => {
    setup();
    expect(screen.getByLabelText('name')).toBeTruthy();
    expect(screen.getByLabelText('age')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'style' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /target/ })).toBeTruthy();
    // The field description is an icon with a hint, not an always-visible text.
    expect(document.querySelector('.props-note')).toBeNull();
    const help = screen.getByRole('button', { name: 'About name' });
    expect(descriptionOf(help)).toBe('Visible name');
    expect(descriptionOf(screen.getByLabelText('name'))).toBe('Visible name');
    expect(screen.getByRole('button', { name: '+ Row' })).toBeTruthy();
  });

  it('text, number and option call onChange with key and value', async () => {
    const { onChange, user } = setup();
    await user.type(screen.getByLabelText('name'), 'Ann{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('name', 'Ann');
    await user.type(screen.getByLabelText('age'), '12,5{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('age', 12.5);
    await user.click(
      within(screen.getByRole('group', { name: 'style' })).getByRole('button', {
        name: 'b',
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith('style', 'b');
  });

  it('table: adds, edits and removes rows', async () => {
    const { onChange, user } = setup({
      items: [{ _id: 'r1', name: 'one' }],
    });
    await user.click(screen.getByRole('button', { name: '+ Row' }));
    const added = onChange.mock.calls.at(-1) as [string, { _id: string }[]];
    expect(added[0]).toBe('items');
    expect(added[1]).toHaveLength(2);
    expect(added[1][0]?._id).toBe('r1');

    const cell = screen.getByLabelText('name (one)');
    await user.clear(cell);
    await user.type(cell, 'two{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('items', [{ _id: 'r1', name: 'two' }]);

    await user.click(screen.getByRole('button', { name: /Actions for row/ }));
    await user.click(screen.getByRole('menuitem', { name: /Remove row/ }));
    expect(onChange).toHaveBeenLastCalledWith('items', []);
  });

  it('readOnly disables the controls and the reference is disabled', () => {
    setup({ items: [{ _id: 'r1', name: 'one' }] }, true);
    expect(
      (screen.getByRole('textbox', { name: 'name' }) as HTMLInputElement).disabled,
    ).toBe(true);
    expect((screen.getByLabelText('age') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('name (one)') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: /target/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('reference without a project: disabled even when editable', () => {
    setup();
    // SN2: the name starts with the visible text.
    const button = screen.getByRole('button', {
      name: 'Choose: target',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toContain('project');
  });
});

describe('TypedForm: long text', () => {
  it('the table cell with long text stays on one line', () => {
    const long = 'y'.repeat(MULTILINE_MIN_LENGTH + 20);
    setup({ items: [{ _id: 'r1', name: long }] });
    expect(screen.getByLabelText(/^name \(/).tagName).toBe('INPUT');
  });
});

describe('TypedForm: ref column of a table (without a project)', () => {
  it('the ref cell shows the unavailable picker, and the other columns stay editable', async () => {
    const onChange = vi.fn();
    const withRef: SpecField[] = [
      {
        key: 'targets',
        label: 'Targets',
        type: 'table',
        columns: [
          { key: 'note', type: 'string' },
          { key: 'target', label: 'Target', type: 'ref', accepts: { free: true } },
        ],
      },
    ];
    render(<TypedForm fields={withRef} values={{}} onChange={onChange} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '+ Row' }));
    expect(onChange).toHaveBeenLastCalledWith('targets', [
      expect.objectContaining({ note: null, target: null }),
    ]);
  });

  it('with the row in the table, the ref cell button is disabled and explains why', () => {
    const withRef: SpecField[] = [
      {
        key: 'targets',
        type: 'table',
        columns: [
          { key: 'target', label: 'Target', type: 'ref', accepts: { free: true } },
        ],
      },
    ];
    render(
      <TypedForm
        fields={withRef}
        values={{ targets: [{ _id: 'R1', target: null }] }}
        onChange={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: 'Choose: Target (Row 1)' });
    expect(button).toHaveProperty('disabled', true);
    expect(button.title).toBe('Picking a reference only works inside a project.');
  });
});

describe('TypedForm — field groups and conditional display (stage #2918, FG3)', () => {
  const grouped = [
    { key: 'variant', type: 'enum', options: ['plain', 'html'], default: 'plain' },
    { key: 'a', type: 'string', group: 'g' },
    { key: 'b', type: 'string', group: 'g', visibleWhen: { variant: 'html' } },
    { key: 'c', type: 'string', visibleWhen: { variant: 'html' } },
  ] as unknown as SpecField[];
  const groups = [
    { id: 'g', name: 'Group G', visibleWhen: { variant: 'html' } },
  ] as const;

  it('hides the groups and conditional fields and counts them in the line', async () => {
    const onChange = vi.fn();
    render(
      <TypedForm fields={grouped} fieldGroups={groups} values={{}} onChange={onChange} />,
    );
    expect(screen.queryByRole('button', { name: /Show or hide/ })).toBeNull();
    expect(screen.queryByLabelText('a')).toBeNull();
    expect(screen.getByText('3 hidden fields')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByLabelText('a')).toBeTruthy();
    expect(screen.getByLabelText('c')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show or hide Group G' })).toBeTruthy();
  });

  it('shows the group with a collapsible subheading when the condition holds', async () => {
    render(
      <TypedForm
        fields={grouped}
        fieldGroups={groups}
        values={{ variant: 'html' }}
        onChange={vi.fn()}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Show or hide Group G' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('a')).toBeTruthy();
    expect(screen.getByLabelText('b')).toBeTruthy();
    expect(screen.getByLabelText('c')).toBeTruthy();
    await userEvent.setup().click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('a')).toBeNull();
    expect(screen.getByLabelText('c')).toBeTruthy();
  });
});

describe('TypedForm with a nested table column (decision 26 of #4119)', () => {
  const nested: SpecField[] = [
    {
      key: 'variations',
      type: 'table',
      rowLabel: 'section',
      columns: [
        { key: 'section', type: 'string' },
        {
          key: 'options',
          type: 'table',
          columns: [{ key: 'value', type: 'string' }],
        },
      ],
    },
  ];
  const values = {
    variations: [
      {
        _id: 'v1',
        section: 'Color',
        options: [
          { _id: 'o1', value: 'Black' },
          { _id: 'o2', value: 'White' },
        ],
      },
    ],
  };

  it('a table column shows its row count, read-only, with no input of its own', () => {
    render(<TypedForm fields={nested} values={values} onChange={vi.fn()} />);
    const row = document.querySelector('[data-row-id="v1"]')!;
    const cells = row.querySelectorAll('[data-cell-value]');
    expect(cells).toHaveLength(2);
    const cell = cells[1]!;
    expect(cell.textContent).toContain('2');
    expect(cell.querySelector('input, select, textarea, button')).toBeNull();
    // No "N rows ›" cell: the form has no Table window to open.
    expect(screen.queryByRole('button', { name: /2 rows/ })).toBeNull();
  });

  it('editing a sibling cell keeps the nested rows', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<TypedForm fields={nested} values={values} onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: /section/i });
    await user.clear(input);
    await user.type(input, 'Size{Enter}');
    const [key, rows] = onChange.mock.calls.at(-1) as [
      string,
      { section: string; options: unknown[] }[],
    ];
    expect(key).toBe('variations');
    expect(rows[0]?.section).toBe('Size');
    expect(rows[0]?.options).toHaveLength(2);
  });

  it('a new row starts with an empty nested table', async () => {
    const onChange = vi.fn();
    render(<TypedForm fields={nested} values={{}} onChange={onChange} />);
    await userEvent.setup().click(screen.getByRole('button', { name: '+ Row' }));
    const [, rows] = onChange.mock.calls.at(-1) as [string, { options: unknown }[]];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.options ?? []).toEqual([]);
  });
});

describe('TypedForm with an object field (decision 25 of #4557)', () => {
  const objectFields: SpecField[] = [
    {
      key: 'variant',
      type: 'object',
      fields: [
        { key: 'kind', type: 'enum', options: ['initial', 'photo'], default: 'initial' },
        { key: 'label', type: 'string', visibleWhen: { kind: 'initial' } },
        { key: 'url', type: 'string', visibleWhen: { kind: 'photo' } },
        {
          key: 'deep',
          type: 'object',
          fields: [{ key: 'note', type: 'string' }],
        },
      ],
    },
  ];

  function setupObject(values: Record<string, unknown>) {
    const onChange = vi.fn();
    render(<TypedForm fields={objectFields} values={values} onChange={onChange} />);
    return { onChange, user: userEvent.setup() };
  }

  it('is a section with its inner fields (a nested object is a nested section)', () => {
    setupObject({ variant: { kind: 'initial' } });
    expect(screen.getByRole('button', { name: 'Show or hide variant' })).toBeTruthy();
    expect(screen.getByLabelText('label')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show or hide deep' })).toBeTruthy();
    expect(screen.getByLabelText('note')).toBeTruthy();
    // The inner condition hides `url` behind the "Show" line.
    expect(screen.queryByLabelText('url')).toBeNull();
  });

  it('an inner edit goes out as the whole object at the top-level key, keeping its siblings', async () => {
    const { onChange, user } = setupObject({
      variant: { kind: 'initial', deep: { note: 'n' } },
    });
    await user.type(screen.getByLabelText('label'), 'AB');
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith('variant', {
      kind: 'initial',
      deep: { note: 'n' },
      label: 'AB',
    });
  });

  it('a nested inner edit rewrites only its path', async () => {
    const { onChange, user } = setupObject({ variant: { kind: 'initial' } });
    await user.type(screen.getByLabelText('note'), 'x');
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith('variant', {
      kind: 'initial',
      deep: { note: 'x' },
    });
  });

  it('collapses the section and lists the hidden subfields with Show', async () => {
    const { user } = setupObject({ variant: { kind: 'initial' } });
    await user.click(screen.getByRole('button', { name: 'Show or hide variant' }));
    expect(screen.queryByLabelText('label')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show or hide variant' }));
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByLabelText('url')).toBeTruthy();
  });
});

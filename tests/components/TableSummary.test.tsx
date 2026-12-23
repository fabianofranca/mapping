// A `table` field of Details (decisions 12, 13, 37 and 38 of #5789): one control with the row count, the
// pending warning and the table icon; a click opens the Table window. No cell is edited in Details.
import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { typeOfAnnotation, type Project, type SpecField } from '../../src/model';
import { locale } from '../../src/store/settings';
import { setFollow, setTableLocation, tableLocation } from '../../src/store/tableWindow';
import {
  hideToolWindow,
  isToolWindowOpen,
  showToolWindow,
} from '../../src/store/toolWindows';
import {
  DetailsExtensionContext,
  type DetailsExtension,
} from '../../src/ui/DetailsExtension';
import { TableField } from '../../src/ui/TableField';
import { annotationOf, createHarness, renderLive, type Harness } from './harness';
import { summaryProject, type SummaryRows } from './tableSummaryFixtures';

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  setFollow(true);
  setTableLocation(null);
  hideToolWindow('table');
});
afterEach(cleanup);

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

function fieldOf(p: Project, key: string): TableFieldDef {
  const type = typeOfAnnotation(p, annotationOf(p, 'A1'))?.type;
  const field = type?.fields.find((f) => f.key === key);
  if (field?.type !== 'table') throw new Error(`no table ${key}`);
  return field;
}

const gone = (name: string) => () => {
  throw new Error(`unexpected ${name}`);
};

function setup(
  rows: SummaryRows,
  options: { readonly extension?: Partial<DetailsExtension>; readOnly?: boolean } = {},
) {
  const harness: Harness = createHarness(summaryProject(rows), options.readOnly);
  const extension = options.extension
    ? (new Proxy(options.extension, {
        get: (target, prop) =>
          prop in target ? target[prop as keyof typeof target] : () => null,
      }) as unknown as DetailsExtension)
    : null;
  const view = (p: Project) => (
    <TableField
      field={fieldOf(p, 'items')}
      project={p}
      annotation={annotationOf(p, 'A1')}
      readOnly={harness.store.readOnly.value}
      onGoToAnnotation={gone('go to annotation')}
    />
  );
  renderLive(harness, (p) =>
    extension ? (
      <DetailsExtensionContext.Provider value={extension}>
        {view(p)}
      </DetailsExtensionContext.Provider>
    ) : (
      view(p)
    ),
  );
  return { harness, user: userEvent.setup() };
}

const names = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
const control = () =>
  screen.getByRole('button', { name: /^Items: .*(Edit|Open) table$/ });
const described = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
const warning = () => document.querySelector('.table-control .table-summary-warning');

describe('the control', () => {
  it('counts the rows: "3 rows", "1 row", "No rows"', () => {
    setup({ items: ['a', 'b', 'c'] });
    expect(control().textContent).toContain(t('typed.rowsMany', { count: 3 }));
    cleanup();
    setup({ items: ['a'] });
    expect(control().textContent).toContain(t('typed.rowsOne'));
    cleanup();
    setup({ items: [] });
    expect(control().textContent).toContain(t('typed.rowsNone'));
  });

  it('is one button with the table icon, no row name and no section count', () => {
    setup({ items: ['alpha', 'beta'] });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(control().querySelector('.icon')).not.toBeNull();
    expect(screen.queryByText('alpha')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(control().textContent).not.toContain(t('typed.sectionsOne'));
  });

  it('is named "{field}: {count}. Edit table"', () => {
    setup({ items: ['a', 'b'] });
    expect(control().getAttribute('aria-label')).toBe('Items: 2 rows. Edit table');
  });

  it('is named "… Open table" when read-only', () => {
    setup({ items: ['a'] }, { readOnly: true });
    expect(control().getAttribute('aria-label')).toBe('Items: 1 row. Open table');
  });

  it('keeps the field label and the data attributes', () => {
    setup({ items: ['alpha'] });
    expect(screen.getByText('Items')).toBeTruthy();
    expect(document.querySelector('[data-field="items"]')).not.toBeNull();
    expect(document.querySelector('[data-focus="items"]')).not.toBeNull();
  });

  it('shows the warning inside the control, with its reasons in the description', () => {
    setup({ items: ['alpha', ''] });
    expect(warning()?.getAttribute('title')).toMatch(/Name/);
    expect(described(control())).toMatch(/Name/);
  });

  it('has no warning with no pending item', () => {
    setup({ items: ['alpha'] });
    expect(warning()).toBeNull();
  });

  it('warns for a pending item in any row', () => {
    setup({ items: [...names('n', 9), ''] });
    expect(warning()?.getAttribute('title')).toMatch(/Name/);
  });
});

describe('the ways into the window', () => {
  it('a click opens the window at the field and selects the item', async () => {
    const { harness, user } = setup({ items: ['alpha', 'beta'] });
    await user.click(control());
    expect(tableLocation.value).toEqual({
      annotationId: 'A1',
      fieldKey: 'items',
      steps: [],
      rowId: null,
    });
    expect(isToolWindowOpen('table')).toBe(true);
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
  });
});

describe('the shown mark', () => {
  it('is-shown while the window shows this field', () => {
    setup({ items: ['alpha'] });
    const root = () => document.querySelector('.table-control');
    expect(root()?.classList.contains('is-shown')).toBe(false);
    showToolWindow('table');
    setTableLocation({ annotationId: 'A1', fieldKey: 'items', steps: [], rowId: null });
    return waitFor(() => expect(root()?.classList.contains('is-shown')).toBe(true));
  });

  it('is not shown while the window shows another field or is closed', async () => {
    setup({ items: ['alpha'], extras: ['x'] });
    const root = () => document.querySelector('.table-control');
    showToolWindow('table');
    setTableLocation({ annotationId: 'A1', fieldKey: 'extras', steps: [], rowId: null });
    await Promise.resolve();
    expect(root()?.classList.contains('is-shown')).toBe(false);
    hideToolWindow('table');
    setTableLocation({ annotationId: 'A1', fieldKey: 'items', steps: [], rowId: null });
    await Promise.resolve();
    expect(root()?.classList.contains('is-shown')).toBe(false);
  });
});

describe('the review extension', () => {
  it('draws the field mark and the line with the counts that are not zero', () => {
    setup(
      { items: ['alpha', 'beta'] },
      {
        extension: {
          mark: (_id, field) =>
            field === 'values.items' ? <span data-testid="mark">changed</span> : null,
          tableRows: () => ({
            added: new Set(['r2']),
            addedLabel: 'New row',
            note: null,
            counts: { added: 1, removed: 2, changed: 0 },
          }),
        },
      },
    );
    expect(screen.getByTestId('mark')).toBeTruthy();
    expect(screen.getByText('1 new · 2 leave')).toBeTruthy();
  });
});

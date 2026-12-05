// The Details summary of a `table` field (TW4, decision 13 of #4118): the count, the row names, the
// "Edit table" button and the ways into the Table window. No cell is edited in Details.
import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../src/app/EditorPanel';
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
import { EditorContext } from '../../src/ui/EditorContext';
import { TableField } from '../../src/ui/TableField';
import { TableWindow } from '../../src/ui/table/TableWindow';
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
const rowButtons = () =>
  screen.getAllByRole('button', { name: /^Open row / }) as HTMLElement[];

describe('the count and the names', () => {
  it('counts the rows: "3 rows", "1 row", "No rows"', () => {
    setup({ items: ['a', 'b', 'c'] });
    expect(screen.getByText(t('typed.rowsMany', { count: 3 }))).toBeTruthy();
    cleanup();
    setup({ items: ['a'] });
    expect(screen.getByText(t('typed.rowsOne'))).toBeTruthy();
    cleanup();
    setup({ items: [] });
    expect(screen.getByText(t('typed.rowsNone'))).toBeTruthy();
    expect(rowButtons).toThrow();
  });

  it('names the rows by their rowLabel value, or "Row n" when it is empty', () => {
    setup({ items: ['alpha', '', 'gamma'] });
    const buttons = rowButtons();
    expect(buttons.map((b) => b.textContent)).toEqual(['alpha', 'Row 2', 'gamma']);
    expect(buttons[1]?.getAttribute('aria-label')).toBe(
      t('tableWindow.openRow', { row: 'Row 2' }),
    );
  });

  it('10 rows show 8 names and "and 2 more"', () => {
    setup({ items: names('n', 10) });
    expect(rowButtons().map((b) => b.textContent)).toEqual(names('n', 8));
    expect(screen.getByRole('button', { name: t('tableWindow.moreRows', { count: 2 }) }));
  });

  it('exactly 8 rows have no "and N more"', () => {
    setup({ items: names('n', 8) });
    expect(rowButtons()).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /^and \d+ more$/ })).toBeNull();
  });

  it('a row with a pending item has the warning icon with its reason', () => {
    setup({ items: ['alpha', ''] });
    const items = screen.getAllByRole('listitem');
    expect(within(items[0]!).queryByRole('img')).toBeNull();
    const icon = within(items[1]!).getByRole('img');
    expect(icon.getAttribute('aria-label')).toMatch(/Name/);
  });

  it('a pending item on a row past the 8 names shows on "and N more"', () => {
    setup({ items: [...names('n', 9), ''] });
    const more = screen
      .getByRole('button', { name: t('tableWindow.moreRows', { count: 2 }) })
      .closest('li') as HTMLElement;
    expect(within(more).getByRole('img').getAttribute('aria-label')).toMatch(/Name/);
  });

  it('has no cell editor', () => {
    setup({ items: ['alpha', 'beta'] });
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(document.querySelector('[data-cell-value]')).toBeNull();
    expect(document.querySelector('[data-drag-row]')).toBeNull();
  });

  it('keeps the field label, the data attributes and the row ids for Ctrl+C', () => {
    setup({ items: ['alpha'] });
    expect(screen.getByText('Items')).toBeTruthy();
    expect(document.querySelector('[data-field="items"]')).not.toBeNull();
    expect(document.querySelector('[data-focus="items"]')).not.toBeNull();
    expect(document.querySelector('[data-row-id="r1"]')).not.toBeNull();
  });
});

describe('the ways into the window', () => {
  it('a name button opens the window at the row and selects the item', async () => {
    const { harness, user } = setup({ items: ['alpha', 'beta'] });
    await user.click(rowButtons()[1]!);
    expect(tableLocation.value).toEqual({
      annotationId: 'A1',
      fieldKey: 'items',
      steps: [],
      rowId: 'r2',
    });
    expect(isToolWindowOpen('table')).toBe(true);
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('"Edit table" opens the window at the field, with no row', async () => {
    const { user } = setup({ items: ['alpha', 'beta'] });
    await user.click(screen.getByRole('button', { name: t('tableWindow.edit') }));
    expect(tableLocation.value).toEqual({
      annotationId: 'A1',
      fieldKey: 'items',
      steps: [],
      rowId: null,
    });
    expect(isToolWindowOpen('table')).toBe(true);
  });

  it('"and N more" opens the window at the field', async () => {
    const { user } = setup({ items: names('n', 10) });
    await user.click(
      screen.getByRole('button', { name: t('tableWindow.moreRows', { count: 2 }) }),
    );
    expect(tableLocation.value?.rowId).toBeNull();
    expect(isToolWindowOpen('table')).toBe(true);
  });

  it('the first cell of the row takes the focus once the window draws it', async () => {
    const harness: Harness = createHarness(summaryProject({ items: ['alpha', 'beta'] }));
    const panel = {
      busy: false,
      onGoToAnnotation: vi.fn(),
    } as unknown as EditorPanelProps;
    const p = harness.project();
    render(
      <EditorContext.Provider value={harness.context}>
        <TableField
          field={fieldOf(p, 'items')}
          project={p}
          annotation={annotationOf(p, 'A1')}
          readOnly={false}
          onGoToAnnotation={gone('go to annotation')}
        />
        <div class="editor-center">
          <TableWindow panel={panel} />
        </div>
      </EditorContext.Provider>,
    );
    await userEvent.setup().click(rowButtons()[1]!);
    await waitFor(() => {
      const cell = document.activeElement;
      expect(cell?.closest('[data-window="table"] [data-row-id="r2"]')).not.toBeNull();
      expect(cell?.closest('[data-cell-value]')).not.toBeNull();
    });
  });
});

describe('the shown mark', () => {
  it('is-shown while the window shows this field', () => {
    setup({ items: ['alpha'] });
    const root = () => document.querySelector('.table-summary');
    expect(root()?.classList.contains('is-shown')).toBe(false);
    showToolWindow('table');
    setTableLocation({ annotationId: 'A1', fieldKey: 'items', steps: [], rowId: null });
    return waitFor(() => expect(root()?.classList.contains('is-shown')).toBe(true));
  });

  it('is not shown while the window shows another field or is closed', async () => {
    setup({ items: ['alpha'], extras: ['x'] });
    const root = () => document.querySelector('.table-summary');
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
  it('draws the field mark, the "New row" badge and the removed-rows note', () => {
    setup(
      { items: ['alpha', 'beta'] },
      {
        extension: {
          mark: (_id, field) =>
            field === 'values.items' ? <span data-testid="mark">changed</span> : null,
          tableRows: () => ({
            added: new Set(['r2']),
            addedLabel: 'New row',
            note: 'One row goes away',
          }),
        },
      },
    );
    expect(screen.getByTestId('mark')).toBeTruthy();
    const items = screen.getAllByRole('listitem');
    expect(within(items[0]!).queryByRole('img', { name: 'New row' })).toBeNull();
    expect(within(items[1]!).getByRole('img', { name: 'New row' })).toBeTruthy();
    expect(screen.getByText('One row goes away')).toBeTruthy();
  });
});

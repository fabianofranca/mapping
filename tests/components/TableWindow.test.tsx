import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../src/app/EditorPanel';
import { t } from '../../src/i18n';
import { tableRows } from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import {
  follow,
  setFollow,
  setTableLocation,
  tableLocation,
} from '../../src/store/tableWindow';
import {
  isBottomMaximized,
  showToolWindow,
  tableMaximized,
} from '../../src/store/toolWindows';
import { EditorContext } from '../../src/ui/EditorContext';
import { TableWindow } from '../../src/ui/table/TableWindow';
import { cadastroProject } from '../model/specFixtures';
import { annotationOf, createHarness, type Harness } from './harness';

// The Table window (TW3, decisions 9, 10 and 18 of #4118): follows the selection and edits level 1.
// pt-BR kept: shared fixture data (cadastroProject) asserted by tests/model

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
  setIdentity('Marina Alves', 'marina@example.com');
  setFollow(true);
  setTableLocation(null);
  showToolWindow('table');
});
afterEach(cleanup);

function setup(readOnly = false) {
  const harness: Harness = createHarness(cadastroProject(), readOnly);
  const panel = {
    busy: false,
    onGoToAnnotation: vi.fn(),
  } as unknown as EditorPanelProps;
  render(
    <EditorContext.Provider value={harness.context}>
      <div class="editor-center">
        <TableWindow panel={panel} />
      </div>
    </EditorContext.Provider>,
  );
  return { harness, user: userEvent.setup() };
}

const rowsOf = (h: Harness) =>
  tableRows(annotationOf(h.project(), 'AC').values?.attributes);

describe('TableWindow follow selection', () => {
  it('shows the first table of the selected marking, the empty state of one with none', async () => {
    const { harness } = setup();
    expect(screen.getByText(t('tableWindow.emptyNoSelection'))).toBeTruthy();
    harness.ui.selection.value = { kind: 'marking', id: 'MF' };
    await waitFor(() =>
      expect(document.querySelector('[data-row-id="R1"]')).not.toBeNull(),
    );
    harness.ui.selection.value = { kind: 'marking', id: 'MT' };
    await waitFor(() =>
      expect(screen.getByText(t('tableWindow.emptyNoTable'))).toBeTruthy(),
    );
    expect(document.querySelector('[data-row-id="R1"]')).toBeNull();
  });

  it('with follow off the table stays when the selection changes', async () => {
    const { harness, user } = setup();
    harness.ui.selection.value = { kind: 'marking', id: 'MF' };
    await waitFor(() =>
      expect(document.querySelector('[data-row-id="R1"]')).not.toBeNull(),
    );
    await user.click(screen.getByRole('button', { name: t('tableWindow.follow') }));
    expect(follow.value).toBe(false);
    harness.ui.selection.value = { kind: 'marking', id: 'MT' };
    await Promise.resolve();
    expect(document.querySelector('[data-row-id="R1"]')).not.toBeNull();
  });
});

describe('TableWindow editing', () => {
  async function shown() {
    const ctx = setup();
    ctx.harness.ui.selection.value = { kind: 'marking', id: 'MF' };
    await waitFor(() =>
      expect(document.querySelector('[data-row-id="R1"]')).not.toBeNull(),
    );
    return ctx;
  }

  it('edits a cell of the real annotation in one undo entry', async () => {
    const { harness, user } = await shown();
    const input = screen.getAllByRole('textbox')[0]!;
    await user.clear(input);
    await user.type(input, 'mail');
    fireEvent.blur(input);
    await waitFor(() => expect(rowsOf(harness)[0]?.name).toBe('mail'));
    expect(harness.store.undo()).toBe(true);
    expect(rowsOf(harness)[0]?.name).toBe('email');
  });

  it('Alt+Enter adds a row in one undo entry', async () => {
    const { harness } = await shown();
    const before = rowsOf(harness).length;
    fireEvent.keyDown(document.querySelector('[data-field="attributes"]')!, {
      key: 'Enter',
      altKey: true,
    });
    expect(rowsOf(harness)).toHaveLength(before + 1);
    harness.store.undo();
    expect(rowsOf(harness)).toHaveLength(before);
  });

  it('moving a row by keyboard is one undo entry', async () => {
    const { harness } = await shown();
    fireEvent.keyDown(document.querySelector('[data-field="attributes"]')!, {
      key: 'Enter',
      altKey: true,
    });
    const order = () => rowsOf(harness).map((r) => r._id);
    const [first, second] = order();
    const row = document.querySelector(`[data-row-id="${first}"]`) as HTMLElement;
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true, shiftKey: true });
    expect(order()).toEqual([second, first]);
    harness.store.undo();
    expect(order()).toEqual([first, second]);
  });

  it('read-only disables the edits and keeps copy, cite and comment in the menu', async () => {
    const harness = createHarness(cadastroProject(), true);
    harness.ui.selection.value = { kind: 'marking', id: 'MF' };
    render(
      <EditorContext.Provider value={harness.context}>
        <TableWindow
          panel={
            { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps
          }
        />
      </EditorContext.Provider>,
    );
    const add = await screen.findByRole('button', { name: t('typed.addRow') });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Actions for row email' }));
    const menu = screen.getByRole('menu');
    for (const label of [t('copy.reference'), t('cite.insert'), t('comments.comment')])
      expect(menu.textContent).toContain(label);
  });

  it('undoing the row the location points to clears rowId', async () => {
    const { harness } = await shown();
    fireEvent.keyDown(document.querySelector('[data-field="attributes"]')!, {
      key: 'Enter',
      altKey: true,
    });
    const added = rowsOf(harness)[1]!._id;
    const cell = document.querySelector(`[data-row-id="${added}"] input`) as HTMLElement;
    fireEvent.focusIn(cell);
    cell.focus();
    await waitFor(() => expect(tableLocation.value?.rowId).toBe(added));
    harness.store.undo();
    await waitFor(() => expect(tableLocation.value?.rowId).toBeNull());
  });
});

describe('TableWindow maximize', () => {
  it('toggles the center class and the label, and survives a reload', async () => {
    const { user } = setup();
    const button = () =>
      screen.getByRole('button', {
        name: isBottomMaximized() ? t('tableWindow.restore') : t('tableWindow.maximize'),
      });
    expect(tableMaximized.value).toBe(false);
    await user.click(button());
    expect(tableMaximized.value).toBe(true);
    expect(isBottomMaximized()).toBe(true);
    expect(screen.getByRole('button', { name: t('tableWindow.restore') })).toBeTruthy();
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect(fresh.tableMaximized.value).toBe(true);
    } finally {
      vi.resetModules();
    }
    await user.click(screen.getByRole('button', { name: t('tableWindow.restore') }));
    expect(isBottomMaximized()).toBe(false);
    expect(screen.getByRole('button', { name: t('tableWindow.maximize') })).toBeTruthy();
  });
});

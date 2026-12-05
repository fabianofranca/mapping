// BoundTable (TW3, decision 18 of #4118): the grid bound to an annotation's `table` field, shared by
// the Details (`chrome="field"`) and the Table window (`chrome="pane"`).
// pt-BR kept: shared fixture data (cadastroProject) asserted by tests/model
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { tableRows, typeOfAnnotation, type Project } from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { BoundTable } from '../../src/ui/table/BoundTable';
import type { SubTableCell } from '../../src/ui/table/TableGrid';
import { cadastroProject } from '../model/specFixtures';
import { annotationOf, createHarness, renderLive, type Harness } from './harness';

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
  setIdentity('Marina Alves', 'marina@example.com');
});
afterEach(cleanup);

function setup(
  readOnly = false,
  extra: { chrome?: 'field' | 'pane'; subTables?: readonly SubTableCell[] } = {},
) {
  const harness: Harness = createHarness(cadastroProject(), readOnly);
  renderLive(harness, (p: Project) => {
    const annotation = annotationOf(p, 'AC');
    const field = typeOfAnnotation(p, annotation)?.type.fields.find(
      (f) => f.key === 'attributes' && f.type === 'table',
    );
    if (!field || field.type !== 'table') throw new Error('no table');
    return (
      <BoundTable
        field={field}
        annotation={annotation}
        project={p}
        readOnly={harness.store.readOnly.value}
        onGoToAnnotation={() => undefined}
        {...extra}
      />
    );
  });
  return { harness, user: userEvent.setup() };
}

const rowsOf = (h: Harness) =>
  tableRows(annotationOf(h.project(), 'AC').values?.attributes);

describe('BoundTable', () => {
  it('editing a cell writes the value in one undo entry', async () => {
    const { harness, user } = setup();
    const input = screen.getAllByRole('textbox')[0]!;
    await user.clear(input);
    await user.type(input, 'mail');
    fireEvent.blur(input);
    await waitFor(() => expect(rowsOf(harness)[0]?.name).toBe('mail'));
    expect(harness.store.undo()).toBe(true);
    expect(rowsOf(harness)[0]?.name).toBe('email');
  });

  it('Alt+Enter adds a row', () => {
    const { harness } = setup();
    const before = rowsOf(harness).length;
    fireEvent.keyDown(document.querySelector('[data-field="attributes"]')!, {
      key: 'Enter',
      altKey: true,
    });
    expect(rowsOf(harness)).toHaveLength(before + 1);
  });

  it('chrome="pane" shows the count and "+ Row" but no field label', () => {
    setup(false, { chrome: 'pane' });
    expect(screen.getByRole('button', { name: t('typed.addRow') })).toBeTruthy();
    expect(screen.getByText(t('typed.rowsOne'))).toBeTruthy();
    expect(document.querySelector('.table-field-head .props-label')).toBeNull();
  });

  it('the default chrome keeps the field head with its label', () => {
    setup();
    expect(document.querySelector('.table-field-head .props-label')).not.toBeNull();
  });

  it('the pane wrapper carries data-annotation and data-field; a row has data-row-id', () => {
    setup(false, { chrome: 'pane' });
    const wrapper = document.querySelector('[data-field="attributes"]');
    expect(wrapper?.getAttribute('data-annotation')).toBe('AC');
    expect(wrapper?.getAttribute('data-focus')).toBe('attributes');
    expect(wrapper?.querySelector('[data-row-id="R1"]')).not.toBeNull();
  });

  it('read-only disables the edits but keeps copy, cite and comment in the ⋯ menu', async () => {
    const { user } = setup(true);
    expect(
      (
        screen.getByRole('button', {
          name: t('typed.addRow'),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Actions for row email' }));
    const menu = screen.getByRole('menu');
    for (const label of [t('copy.reference'), t('cite.insert'), t('comments.comment')]) {
      expect(within(menu).getByRole('menuitem', { name: label })).toBeTruthy();
    }
    expect(
      within(menu)
        .getByRole('menuitem', { name: t('typed.removeRow') })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('subTables renders the "N rows ›" cell and opens it', async () => {
    const open = vi.fn();
    const { user } = setup(false, {
      subTables: [{ key: 'sub', label: 'Sub', count: () => 3, open }],
    });
    const button = screen.getByRole('button', { name: /3 rows/ });
    await user.click(button);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

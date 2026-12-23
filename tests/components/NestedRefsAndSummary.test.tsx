import { cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFieldValue, typeOfAnnotation, type Project } from '../../src/model';
import { locale } from '../../src/store/settings';
import { TableField } from '../../src/ui/TableField';
import { TypedField } from '../../src/ui/TypedFields';
import { nestedWorld } from '../model/nestedFixtures';
import { annotationOf, createHarness, renderLive } from './harness';

// The `ref` picker and cell over nested rows, and the Details summary's pending icon (NT7, decision 25 of #4119).

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function field(p: Project, annotationId: string, key: string) {
  const f = typeOfAnnotation(p, annotationOf(p, annotationId))?.type.fields.find(
    (x) => x.key === key,
  );
  if (!f) throw new Error(`no field ${key}`);
  return f;
}

describe('the ref picker over nested rows', () => {
  it('lists the rows of a nested table with the tag as <outer row> › <row>', async () => {
    const harness = createHarness(nestedWorld());
    renderLive(harness, (p) => (
      <TypedField
        field={field(p, 'C', 'pick')}
        project={p}
        annotation={annotationOf(p, 'C')}
        readOnly={false}
        onGoToAnnotation={vi.fn()}
      />
    ));
    await userEvent.setup().click(document.querySelector<HTMLElement>('.ref-control')!);
    const dialog = await screen.findByRole('dialog');
    const labels = within(dialog)
      .getAllByRole('option')
      .map((o) => o.querySelector('.picker-option-label')?.textContent);
    // The rows of `variations` are not accepted (another tag); the options are, each named by its variation.
    expect(labels).toEqual([
      'Picker.Color › Black',
      'Picker.Color › White',
      'Picker.Size › #1',
    ]);
  });

  it('a picked nested row shows its path and is stored as an ordinary row reference', async () => {
    const harness = createHarness(nestedWorld());
    renderLive(harness, (p) => (
      <TypedField
        field={field(p, 'C', 'pick')}
        project={p}
        annotation={annotationOf(p, 'C')}
        readOnly={false}
        onGoToAnnotation={vi.fn()}
      />
    ));
    const user = userEvent.setup();
    await user.click(document.querySelector<HTMLElement>('.ref-control')!);
    await user.click(await screen.findByRole('option', { name: /Color › White/ }));
    expect(annotationOf(harness.project(), 'C').values?.pick).toEqual({
      annotationId: 'P',
      key: 'variations',
      rowId: 'O2',
    });
    expect(screen.getByRole('button', { name: /Picker\.Color › White/ })).toBeTruthy();
  });
});

describe('the Details summary of a field with nested rows', () => {
  function summary(project: Project) {
    const harness = createHarness(project);
    renderLive(harness, (p) => {
      const f = field(p, 'P', 'variations');
      if (f.type !== 'table') throw new Error('not a table');
      return (
        <TableField
          field={f}
          project={p}
          annotation={annotationOf(p, 'P')}
          readOnly={false}
          onGoToAnnotation={vi.fn()}
        />
      );
    });
  }

  const reason = () =>
    document
      .querySelector('.table-control .table-summary-warning')
      ?.getAttribute('title');

  it('the control warns for a pending item in a row at any level', () => {
    summary(nestedWorld());
    // `O3` (under `V2`) has no `value` and `X1` (under `V1` › `O1`) no `note`, both required: one warning names
    // each cell by the rows above it.
    expect(reason()).toContain('variations › Size');
    expect(reason()).toContain('variations › Color › Black');
  });

  it('the control counts the top-level rows only', () => {
    summary(setFieldValue(nestedWorld(), 'C', 'pick', null));
    expect(document.querySelector('.table-control-count')?.textContent).toBe('2 rows');
  });
});

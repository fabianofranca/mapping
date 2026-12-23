import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMergeProposal,
  convertAnnotationToFree,
  mergeProjects,
  removeAnnotation,
  renameAnnotation,
  renameMarking,
  setFieldValue,
  setMarkingRect,
  specFiles,
  updateEntry,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { sampleProject } from '../../model/fixtures';
import { objectProject } from '../../model/objectFixtures';
import {
  rv3FieldCell,
  rv3OpenField,
  showReviewPanel,
  type ReviewHarness,
} from './reviewHarness';

// The merge conflict of a field (stage #5731, decisions 15 to 19 and 66 to 73): the field shows the value that
// will be used and whose it is, and the list below it is decided by tapping a line.

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function scenario(
  ours: (p: Project) => Project,
  theirs: (p: Project) => Project,
): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const result = mergeProjects(base, ours(base), theirs(base));
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

const renamed = () =>
  scenario(
    (p) => renameMarking(p, 'M1', 'Ours M1'),
    (p) => renameMarking(p, 'M1', 'Theirs M1'),
  );

async function show(s: { project: Project; proposal: Proposal }) {
  return showReviewPanel(
    { project: s.project, proposals: [s.proposal] },
    { level: 'item', id: 'M1' },
  );
}

const field = () => document.querySelector<HTMLElement>('[data-merge-value]')!;
const tagOf = () => field().querySelector('.merge-value-tag')?.textContent;
const contentOf = () => field().querySelector('.merge-value-content')?.textContent;
const group = (name = 'Name') => screen.getByRole('radiogroup', { name });
const radios = (name = 'Name') => within(group(name)).getAllByRole('radio');
const checked = (name = 'Name') =>
  radios(name).map((r) => r.getAttribute('aria-checked'));
const decisions = (h: ReviewHarness) =>
  Object.values(h.review.derived.proposal.value?.decisions ?? {});

describe('the field of a conflict', () => {
  it('with no choice is empty, tagged No choice, and its list is open', async () => {
    await show(renamed());
    expect(screen.getByRole('button', { name: 'Values: Name' })).toBeTruthy();
    expect(tagOf()).toBe('No choice');
    expect(contentOf()).toBe('');
    expect(radios().map((r) => r.textContent)).toEqual([
      'OursOurs M1',
      'TheirsTheirs M1',
      'another value…',
    ]);
    expect(checked()).toEqual(['false', 'false', 'false']);
    expect(document.querySelector('.merge-options-base')?.textContent).toBe(
      'Base: Porta',
    );
  });

  it('shows the value of the decision whatever side the canvas shows, and clears it', async () => {
    const h = await show(renamed());
    for (const [index, tag, value] of [
      [0, 'Ours', 'Ours M1'],
      [1, 'Theirs', 'Theirs M1'],
    ] as const) {
      act(() => radios()[index]!.click());
      await waitFor(() => expect(tagOf()).toBe(tag));
      for (const view of ['before', 'after', 'both'] as const) {
        act(() => h.review.setView(view));
        expect(contentOf()).toBe(value);
        expect(tagOf()).toBe(tag);
      }
    }
    // Tapping the chosen side again clears it; the list stays open.
    act(() => radios()[1]!.click());
    await waitFor(() => expect(tagOf()).toBe('No choice'));
    expect(contentOf()).toBe('');
    expect(decisions(h)).toEqual([]);
    expect(group()).toBeTruthy();
  });

  it('shows the edited value tagged Edited, and the Edit line reopens it', async () => {
    const h = await show(renamed());
    act(() => radios()[2]!.click());
    const editor = () => document.querySelector<HTMLElement>('[data-merge-edit]')!;
    const input = () => editor().querySelector('input')!;
    // With no choice the control starts with ours, and Cancel changes nothing.
    expect(input().value).toBe('Ours M1');
    fireEvent.input(input(), { target: { value: 'Mine' } });
    fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
    expect(editor()).toBeNull();
    expect(tagOf()).toBe('No choice');
    expect(decisions(h)).toEqual([]);

    act(() => radios()[2]!.click());
    fireEvent.input(input(), { target: { value: 'Both M1' } });
    expect(tagOf()).toBe('No choice');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(tagOf()).toBe('Edited'));
    expect(contentOf()).toBe('Both M1');
    expect(radios()[2]!.textContent).toBe('EditedBoth M1');
    expect(checked()).toEqual(['false', 'false', 'true']);
    act(() => radios()[2]!.click());
    expect(input().value).toBe('Both M1');
  });

  it('draws no struck value and no "Before"', async () => {
    await show(renamed());
    act(() => radios()[1]!.click());
    await waitFor(() => expect(tagOf()).toBe('Theirs'));
    expect(document.querySelector('del')).toBeNull();
    expect(document.body.textContent).not.toContain('Before');
    expect(screen.queryByRole('button', { name: 'Show previous' })).toBeNull();
  });

  it('a click on the field closes and opens its list', async () => {
    await show(renamed());
    act(() => rv3FieldCell().click());
    expect(screen.queryByRole('radiogroup')).toBeNull();
    act(() => field().click());
    expect(group()).toBeTruthy();
  });

  it('Show values and Hide values open and close every list', async () => {
    await show(
      scenario(
        (p) => renameAnnotation(renameMarking(p, 'M1', 'Ours'), 'A1', 'Ours A1'),
        (p) => renameAnnotation(renameMarking(p, 'M1', 'Theirs'), 'A1', 'Theirs A1'),
      ),
    );
    const all = () => screen.queryAllByRole('radiogroup').length;
    expect(all()).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Hide values' }));
    expect(all()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show values' }));
    expect(all()).toBe(2);
  });
});

describe('the keys on the option lines', () => {
  it('decide the field whose line has the focus, not the selected item', async () => {
    const h = await show(
      scenario(
        (p) => renameAnnotation(renameMarking(p, 'M1', 'Ours'), 'A1', 'Ours A1'),
        (p) => renameAnnotation(renameMarking(p, 'M1', 'Theirs'), 'A1', 'Theirs A1'),
      ),
    );
    const groups = screen.getAllByRole('radiogroup');
    act(() => within(groups[1]!).getAllByRole('radio')[0]!.focus());
    await userEvent.setup().keyboard('1');
    await waitFor(() => expect(decisions(h)).toHaveLength(1));
    expect(groups[1]!.dataset.mergeSide).toBe('ours');
    expect(groups[0]!.dataset.mergeSide).toBe('none');
  });
});

describe('a panel with nothing to decide', () => {
  it('locks the options of a conflict in a read-only review', async () => {
    const s = renamed();
    await showReviewPanel(
      { project: s.project, proposals: [s.proposal], readOnly: true },
      { level: 'item', id: 'M1' },
    );
    rv3OpenField();
    expect(radios().map((r) => r.getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
      'true',
    ]);
  });

  it('shows Base and Theirs, not struck, of a change that is not a conflict', async () => {
    const { proposal } = renamed();
    await show({ project: sampleProject(), proposal });
    const panel = rv3OpenField();
    expect(within(panel).queryByRole('radiogroup')).toBeNull();
    expect(panel.textContent).toContain('Base: Porta');
    expect(panel.textContent).toContain('Theirs: Theirs M1');
    expect(panel.querySelector('del')).toBeNull();
  });
});

describe('a conflict of the type', () => {
  it('shows its value box when the annotation in view is free', async () => {
    const base = objectProject();
    const result = mergeProjects(base, convertAnnotationToFree(base, 'A'), {
      ...base,
      annotations: base.annotations.map((a) =>
        a.id === 'A' ? { ...a, type: { specId: 'objects', typeId: 'list' } } : a,
      ),
    });
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const h = await showReviewPanel(
      {
        project: result.project,
        proposals: [proposal],
        files: Object.fromEntries(specFiles(base)),
      },
      { level: 'item', id: 'M1' },
    );
    act(() => h.review.setView('before'));
    const header = () => document.querySelector('[data-annotation="A"]')!;
    expect(header().classList.contains('annotation-typed')).toBe(false);
    expect(header().querySelector('[data-merge-value]')).toBeTruthy();
  });
});

describe('the options', () => {
  it('a position and size has two, and no Edit', async () => {
    await show(
      scenario(
        (p) => setMarkingRect(p, 'M1', { x: 1010, y: 1000, width: 1000, height: 1000 }),
        (p) => setMarkingRect(p, 'M1', { x: 1020, y: 1000, width: 1000, height: 1000 }),
      ),
    );
    const only = screen.getByRole('radiogroup');
    expect(within(only).getAllByRole('radio')).toHaveLength(2);
    act(() => within(only).getAllByRole('radio')[1]!.click());
    await waitFor(() => expect(tagOf()).toBe('Theirs'));
    expect(contentOf()).toContain('1020');
    // The position and size controls give their place to the value.
    expect(screen.queryByRole('spinbutton', { name: 'X' })).toBeNull();
  });

  it('a whole item has two sides in its header and no Edit', async () => {
    await show(
      scenario(
        (p) => renameAnnotation(p, 'A1', 'Ours A1'),
        (p) => removeAnnotation(p, 'A1'),
      ),
    );
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Theirs' }).length).toBeGreaterThan(0);
  });

  it('a pair shows its value, with the list on a row of its own', async () => {
    await show(
      scenario(
        (p) => updateEntry(p, 'A1', 'E1', { key: 'tipo', value: 'ours value' }),
        (p) => updateEntry(p, 'A1', 'E1', { key: 'tipo', value: 'theirs value' }),
      ),
    );
    const only = screen.getByRole('radiogroup');
    expect(only.closest('.grid-row-note')).not.toBeNull();
    act(() => within(only).getAllByRole('radio')[0]!.click());
    await waitFor(() => expect(tagOf()).toBe('Ours'));
    expect(contentOf()).toBe('ours value');
  });

  it('the arrows move in the group; Space and Enter choose', async () => {
    const h = await show(renamed());
    const user = userEvent.setup();
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    act(() => radios()[0]!.focus());
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(radios()[1]);
    expect(decisions(h)).toEqual([]);
    await user.keyboard(' ');
    await waitFor(() => expect(tagOf()).toBe('Theirs'));
    await user.keyboard('{ArrowUp}{Enter}');
    await waitFor(() => expect(tagOf()).toBe('Ours'));
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(radios()[2]);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(radios()[0]);
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it('a field of a type gives its control to the value, with its look', async () => {
    const base = objectProject();
    const result = mergeProjects(
      base,
      setFieldValue(base, 'A', ['variant', 'label'], 'Ours label'),
      setFieldValue(base, 'A', ['variant', 'label'], 'Theirs label'),
    );
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    await showReviewPanel(
      {
        project: result.project,
        proposals: [proposal],
        files: Object.fromEntries(specFiles(base)),
      },
      { level: 'item', id: 'M1' },
    );
    const only = screen.getByRole('radiogroup');
    // An object goes below the label, one `label: value` line for each filled subfield.
    expect(within(only).getAllByRole('radio')[0]!.textContent).toContain(
      'label: Ours label',
    );
    act(() => within(only).getAllByRole('radio')[1]!.click());
    await waitFor(() => expect(tagOf()).toBe('Theirs'));
    expect(contentOf()).toContain('label: Theirs label');
    expect(field().classList.contains('is-stacked')).toBe(true);
    expect(screen.queryByDisplayValue('Ours label')).toBeNull();
  });

  it('says it in pt-BR', async () => {
    locale.value = 'pt-BR';
    await show(renamed());
    expect(tagOf()).toBe('Sem escolha');
    expect(screen.getByRole('button', { name: 'Ocultar valores' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'outro valor…' })).toBeTruthy();
  });
});

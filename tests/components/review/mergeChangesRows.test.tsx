import { act, cleanup, fireEvent, screen } from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addTypedAnnotation,
  applySpecialization,
  buildMergeProposal,
  createMarking,
  createTag,
  mergeProjects,
  parseSpecText,
  removeMarking,
  renameMarking,
  setFieldValue,
  specFiles,
  type JsonValue,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ChangesWindow } from '../../../src/ui/history/ChangesWindow';
import { emptyProject } from '../../model/fixtures';
import { openReviewHarness, renderInEditor, showReviewPanel } from './reviewHarness';

// The rows of Changes in a merge (stage #5731, decisions 6, 22, 42 and 70): an expanded row shows the looks of the
// types, never stored ids or JSON, and every entry that waits for a side says so.

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function baseProject(): Project {
  const parsed = parseSpecText(
    readFileSync('tests/fixtures/merge-fields/merge-fields.spec.json', 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LUI' });
  for (const id of ['M1', 'M2']) {
    p = createMarking(p, {
      id,
      containerId: null,
      name: id,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
  }
  for (const id of ['T1', 'T2', 'T3']) {
    p = createTag(p, { id, set: 'topics', name: `tag ${id}`, color: '#1E88E5' });
  }
  return addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: 'merge-fields', typeId: 'all' },
  });
}

const withValues = (p: Project, values: Readonly<Record<string, JsonValue>>): Project =>
  Object.entries(values).reduce((q, [k, v]) => setFieldValue(q, 'A1', k, v), p);

async function open(base: Project, ours: Project, theirs: Project) {
  const result = mergeProjects(base, ours, theirs);
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  const h = await openReviewHarness({
    project: result.project,
    proposals: [proposal],
    files: Object.fromEntries(specFiles(result.project)),
  });
  expect(h.review.open('P1').ok).toBe(true);
  renderInEditor(h, <ChangesWindow />, { form: false });
  return { h, proposal };
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-change]')];

describe('the rows of Changes in a merge', () => {
  it('show the looks of the types in an expanded annotation, never ids or JSON', async () => {
    const base = withValues(baseProject(), { topics: ['T1'], box: { width: 1 } });
    const ours = withValues(base, {
      topics: ['T2'],
      box: { width: 2 },
      due: '2026-01-02',
    });
    const theirs = withValues(base, {
      topics: ['T3'],
      box: { width: 3 },
      due: '2026-03-04',
    });
    await open(base, ours, theirs);
    act(() => void fireEvent.click(rows()[0]!));
    const inline = document.querySelector<HTMLElement>('[data-change-inline]')!;
    const values = [...inline.querySelectorAll('dd')].map((d) => d.textContent);
    expect(values).toContain('tag T2');
    expect(values).toContain('tag T3');
    expect(values).toContain('width: 2');
    expect(values).toContain('Mar 4, 2026');
    expect(inline.textContent).not.toMatch(/T2 |\{"|2026-0/);
    // An edited conflict has neither side chosen (decision 25).
    const id = [...inline.querySelectorAll('[data-merge-side]')];
    expect(id.map((el) => el.getAttribute('data-merge-side'))).toEqual([
      'none',
      'none',
      'none',
    ]);
    // Nothing struck in a merge (decision 16).
    expect(inline.querySelector('.diff-value-before, .diff-value-after')).toBeNull();
  });

  it('show the Edited value in the expanded row of an edited conflict', async () => {
    const base = withValues(baseProject(), { topics: ['T1'] });
    const { h, proposal } = await open(
      base,
      withValues(base, { topics: ['T2'] }),
      withValues(base, { topics: ['T3'] }),
    );
    const [change] = proposal.changes;
    await act(async () => {
      await h.review.decideEdited(change!.id, ['T1', 'T2']);
    });
    act(() => void fireEvent.click(rows()[0]!));
    const inline = document.querySelector<HTMLElement>('[data-change-inline]')!;
    const labels = [...inline.querySelectorAll('dt')].map((d) => d.textContent);
    expect(labels).toContain('Edited');
    const values = [...inline.querySelectorAll('dd')].map((d) => d.textContent);
    expect(values).toContain('tag T1tag T2');
  });

  it('badge an entry that waits for a side although the current project lacks it', async () => {
    // Theirs renamed what ours removed: the whole marking comes as a creation, to be taken or not.
    const base = baseProject();
    const { h, proposal } = await open(
      base,
      removeMarking(base, 'M2'),
      renameMarking(base, 'M2', 'Theirs lock'),
    );
    expect(proposal.changes.map((c) => c.kind)).toEqual(['create']);
    const side = () => rows()[0]!.querySelector('[data-merge-side]');
    expect(side()?.textContent).toBe('No choice');
    await act(async () => {
      await h.review.decide({ level: 'proposal', id: null }, 'accepted');
    });
    expect(side()?.textContent).toBe('Theirs');
  });
});

describe('choosing on a field of a merge', () => {
  it('never scrolls the panel when a press on its list selects its change', async () => {
    const base = withValues(baseProject(), { text: 'base', count: 1 });
    const ours = withValues(base, { text: 'ours', count: 2 });
    const theirs = withValues(base, { text: 'theirs', count: 3 });
    const result = mergeProjects(base, ours, theirs);
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const h = await showReviewPanel(
      {
        project: result.project,
        proposals: [proposal],
        files: Object.fromEntries(specFiles(result.project)),
      },
      { level: 'item', id: 'M1' },
    );
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const list = screen.getByRole('radiogroup', { name: 'count · All fields' });
    // The press focuses the line, which selects the change; a scroll now would move it from under the pointer.
    act(() => list.querySelector<HTMLElement>('[role="radio"]')!.focus());
    const count = proposal.changes.find((c) => c.field === 'values.count')!;
    expect(h.review.selected.value).toEqual({ level: 'change', id: count.id });
    expect(scrolled).not.toHaveBeenCalled();
    // A selection that comes from elsewhere still scrolls to its field.
    const text = proposal.changes.find((c) => c.field === 'values.text')!;
    act(() => h.review.select({ level: 'change', id: text.id }));
    expect(scrolled).toHaveBeenCalled();
  });
});

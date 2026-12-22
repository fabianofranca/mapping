import { act, cleanup, screen, within } from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  applyStyle,
  buildMergeProposal,
  createMarking,
  createTag,
  mergeProjects,
  parseSpecText,
  removeAnnotation,
  renameMarking,
  setFieldValue,
  setMarkingRect,
  setTableCell,
  type Project,
  type Proposal,
} from '../../../src/model';
import {
  incomingChanges,
  incomingReviewProposal,
} from '../../../src/store/mergeIncoming';
import { locale } from '../../../src/store/settings';
import { addChip, addStyle, chipProject } from '../../model/styleFixtures';
import { emptyProject, sampleProject } from '../../model/fixtures';
import {
  openReviewHarness,
  PanelWithShortcuts,
  renderInEditor,
  showReviewPanel,
} from './reviewHarness';

// The fields a merge brought in with no conflict (stage #5731, decisions 28, 30, 31 and 89 to 92): Details marks
// them with a thin blue bar and the tag Theirs, and their arrow opens Ours, Theirs and Base, read only.

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

interface Scenario {
  readonly head: Project;
  readonly project: Project;
  readonly proposal: Proposal;
}

/** Ours is `head`; theirs changes what `theirs` changes. `conflict` renames M2 on both sides. */
function scenario(
  base: Project,
  theirs: (p: Project) => Project,
  conflict = false,
): Scenario {
  const ours = conflict ? renameMarking(base, 'M2', 'Ours M2') : base;
  const other = theirs(base);
  const result = mergeProjects(
    base,
    ours,
    conflict ? renameMarking(other, 'M2', 'Theirs M2') : other,
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { head: ours, project: result.project, proposal };
}

async function show(s: Scenario, id = 'M1', { connected = true } = {}) {
  // The session reads each specialization from its own file.
  const files = Object.fromEntries(
    s.project.specializations.map((x) => [x.file, JSON.stringify(x.spec)]),
  );
  const h = await showReviewPanel(
    { project: s.project, proposals: [s.proposal], files },
    { level: 'item', id },
  );
  if (connected) {
    act(() => {
      h.review.incoming.value = {
        head: s.head,
        changes: incomingChanges(s.head, s.project, s.proposal),
      };
    });
  }
  return h;
}

const marked = () => [...document.querySelectorAll<HTMLElement>('[data-incoming]')];
const tags = () => marked().map((m) => m.querySelector('.merge-value-tag')?.textContent);
const toggles = () =>
  screen
    .queryAllByRole('button', { name: /^Came in directly: / })
    .map((b) => b.getAttribute('aria-label') ?? b.textContent);
const toggle = (name: string | RegExp) =>
  screen.getByRole('button', {
    name: typeof name === 'string' ? `Came in directly: ${name}` : name,
  });
const panel = () => document.querySelector<HTMLElement>('[data-incoming-panel]')!;
const lines = () => [...panel().querySelectorAll('p')].map((p) => p.textContent);

function open(name: string | RegExp) {
  act(() => toggle(name).click());
  return panel();
}

function expectReadOnly() {
  expect(panel().textContent).toContain('Came in directly, no conflict');
  expect(within(panel()).queryAllByRole('button')).toEqual([]);
  expect(within(panel()).queryAllByRole('radio')).toEqual([]);
}

/** The project of the `merge-fields` fixture: M1 has one annotation with a field of each kind. */
function fieldsProject(): Project {
  const parsed = parseSpecText(
    readFileSync('tests/fixtures/merge-fields/merge-fields.spec.json', 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LUI' });
  for (const id of ['M1', 'M2']) {
    p = createMarking(p, {
      id,
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
  }
  p = createTag(p, { id: 'T1', set: 'topics', name: 'one', color: '#1E88E5' });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: 'merge-fields', typeId: 'all' },
  });
  return setFieldValue(p, 'A1', 'text', 'x');
}

const valueCases: readonly [string, (p: Project) => Project, string][] = [
  ['a color', (p) => setFieldValue(p, 'A1', 'tint', '#112233'), 'tint'],
  ['tags', (p) => setFieldValue(p, 'A1', 'topics', ['T1']), 'topics'],
  ['an object', (p) => setFieldValue(p, 'A1', 'box', { width: 2 }), 'box'],
  [
    'a table',
    (p) =>
      setTableCell(addTableRow(p, 'A1', 'rows', 'R1'), 'A1', 'rows', 'R1', 'name', 'a'),
    'rows',
  ],
];

describe('a field that came in directly', () => {
  it('shows the merged value with the tag Theirs, no warning background, and opens read only', async () => {
    await show(scenario(sampleProject(), (p) => renameMarking(p, 'M1', 'Theirs M1')));
    expect(marked()).toHaveLength(1);
    expect(tags()).toEqual(['Theirs']);
    expect(marked()[0]!.textContent).toContain('Theirs M1');
    expect(document.querySelector('.field-change')).toBeNull();
    expect(toggles()).toEqual(['Came in directly: Name']);
    expect(document.querySelector('[data-incoming-panel]')).toBeNull();
    open('Name');
    expectReadOnly();
    expect(lines()).toEqual([
      'Came in directly, no conflict',
      'Ours: Porta',
      'Theirs: Theirs M1',
      'Base: Porta',
    ]);
    act(() => toggle('Name').click());
    expect(document.querySelector('[data-incoming-panel]')).toBeNull();
  });

  it('opens with a click on the field, as a changed field does', async () => {
    await show(scenario(sampleProject(), (p) => renameMarking(p, 'M1', 'Theirs M1')));
    act(() => marked()[0]!.click());
    expectReadOnly();
  });

  it.each(valueCases)('marks %s', async (_, theirs, label) => {
    await show(scenario(fieldsProject(), theirs));
    expect(marked()).toHaveLength(1);
    expect(tags()).toEqual(['Theirs']);
    open(new RegExp(`^Came in directly: .*${label}`, 'i'));
    expectReadOnly();
    expect(lines()).toHaveLength(4);
  });

  it('marks the position', async () => {
    await show(
      scenario(sampleProject(), (p) =>
        setMarkingRect(p, 'M1', { x: 900, y: 1000, width: 1000, height: 1000 }),
      ),
    );
    expect(marked()).toHaveLength(1);
    expect(tags()).toEqual(['Theirs']);
    open(/^Came in directly: /);
    expectReadOnly();
    expect(lines()[2]).toContain('900');
  });

  it('marks the style row', async () => {
    let base = chipProject();
    base = addStyle(base, 'S1', { tint: '#FF0000' }, 'Alert');
    base = addChip(base, 'A1');
    await show(scenario(base, (p) => applyStyle(p, 'A1', 'S1')));
    expect(toggles().some((n) => /Style/.test(n ?? ''))).toBe(true);
    open(/^Came in directly: .*Style/);
    expectReadOnly();
    expect(lines()[2]).toContain('Alert');
  });

  it('is told apart from a conflict in the same item', async () => {
    const s = scenario(
      sampleProject(),
      (p) => setMarkingRect(p, 'M2', { x: 1100, y: 1200, width: 400, height: 200 }),
      true,
    );
    await show(s, 'M2');
    expect(marked()).toHaveLength(1);
    expect(document.querySelectorAll('.field-change')).toHaveLength(1);
  });

  it('is in pt-BR', async () => {
    locale.value = 'pt-BR';
    await show(scenario(sampleProject(), (p) => renameMarking(p, 'M1', 'Theirs M1')));
    act(() => screen.getByRole('button', { name: 'Entrou direto: Nome' }).click());
    expect(panel().textContent).toContain('Entrou direto, sem conflito');
  });
});

describe('an item with only incoming changes', () => {
  it('has Only changed and Show values', async () => {
    await show(
      scenario(sampleProject(), (p) => renameMarking(p, 'M1', 'Theirs M1'), true),
    );
    expect(screen.getByRole('checkbox', { name: 'Only changed' })).toBeTruthy();
    act(() => screen.getByRole('button', { name: 'Show values' }).click());
    expectReadOnly();
    act(() => screen.getByRole('button', { name: 'Hide values' }).click());
    expect(document.querySelector('[data-incoming-panel]')).toBeNull();
  });

  it('keeps the incoming field with Only changed', async () => {
    await show(
      scenario(fieldsProject(), (p) => setFieldValue(p, 'A1', 'tint', '#112233'), true),
    );
    act(() => screen.getByRole('checkbox', { name: 'Only changed' }).click());
    expect(marked()).toHaveLength(1);
  });

  it('is marked in the review in memory, with nothing to decide', async () => {
    const head = sampleProject();
    const project = renameMarking(head, 'M1', 'Theirs M1');
    const h = await openReviewHarness({ project });
    act(() => {
      h.review.openInMemory(
        incomingReviewProposal(project, {
          title: 'Merge',
          createdAt: '2026-12-01T10:00:00.000Z',
        }),
      );
      h.review.incoming.value = { head, changes: incomingChanges(head, project, null) };
      h.review.select({ level: 'item', id: 'M1' });
      h.ui.selection.value = { kind: 'marking', id: 'M1' };
    });
    renderInEditor(h, <PanelWithShortcuts />);
    expect(marked()).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: 'Only changed' })).toBeTruthy();
  });
});

describe('with no mark', () => {
  it('has none with no History connected', async () => {
    await show(
      scenario(sampleProject(), (p) => renameMarking(p, 'M1', 'Theirs M1'), true),
      'M1',
      { connected: false },
    );
    expect(marked()).toEqual([]);
    expect(toggles()).toEqual([]);
    expect(screen.queryByRole('checkbox', { name: 'Only changed' })).toBeNull();
  });

  it('has none on the fields of a new annotation', async () => {
    await show(
      scenario(sampleProject(), (p) =>
        addAnnotation(p, { id: 'NEW', markingId: 'M1', layerId: 'L1', name: 'New' }),
      ),
    );
    expect(marked()).toEqual([]);
    expect(toggles()).toEqual([]);
  });

  it('has none on a removed annotation', async () => {
    await show(scenario(sampleProject(), (p) => removeAnnotation(p, 'A1')));
    expect(marked()).toEqual([]);
    expect(toggles()).toEqual([]);
  });
});

import { act, cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addEntry,
  applyStyle,
  buildMergeProposal,
  mergeProjects,
  renameAnnotation,
  renameContainer,
  renameMarking,
  removeEntry,
  setMarkingLocked,
  setFieldValue,
  specFiles,
  updateEntry,
  type Project,
} from '../../../src/model';
import { incomingChanges } from '../../../src/store/mergeIncoming';
import { locale } from '../../../src/store/settings';
import { reviewExtension } from '../../../src/ui/review/reviewExtension';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { objectProject } from '../../model/objectFixtures';
import { arrowProject } from '../../model/arrowFixtures';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { addChip, addStyle, chipProject } from '../../model/styleFixtures';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// Stage #5229, RV4 (D5, prototype 2b): inside a changed item a new pair carries a "New" badge and a removed one is
// struck with a "Removed" badge; "Only changed" (off by default) hides the unchanged fields; "Show previous" opens
// every previous value at once and "Hide previous" closes them.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

async function openPanel(
  base: Project,
  after: Project,
  files: Record<string, string> = {},
  markingId = 'M1',
  id = 'P1',
) {
  const h = await openReviewHarness({
    project: base,
    proposals: [propose(base, after, { id })],
    files,
  });
  expect(h.review.open(id).ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: markingId }));
  renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
  return h;
}

/** A1 (free): E1 edited, E2 removed, E7 new. */
function pairs() {
  const base = sampleProject();
  let after = updateEntry(base, 'A1', 'E1', { key: 'tipo', value: 'arranhado' });
  after = removeEntry(after, 'A1', 'E2');
  after = addEntry(after, 'A1', { id: 'E7', key: 'cor', value: 'azul' });
  return { base, after };
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-entry="${id}"]`);
const removedRow = (id: string) =>
  document.querySelector<HTMLElement>(`[data-removed-entry="${id}"]`);
const badgeIn = (el: HTMLElement | null) =>
  el?.querySelector<HTMLElement>('.change-badge')?.textContent ?? null;

/** A typed annotation whose `title` changes; `variant` and the other fields do not. */
async function typed() {
  const base = objectProject();
  const after = setFieldValue(base, 'A', ['title'], 'Changed');
  return openPanel(base, after, Object.fromEntries(specFiles(base)));
}

describe('pairs inside a changed item', () => {
  it('a new pair has a "New" badge and a removed one is struck with "Removed"', async () => {
    const { base, after } = pairs();
    await openPanel(base, after);
    expect(badgeIn(row('E7'))).toBe('New');
    const removed = removedRow('E2');
    expect(removed).not.toBeNull();
    expect(removed?.querySelector('del')?.textContent).toBe('gravidade');
    expect(badgeIn(removed)).toBe('Removed');
    // An edited pair is a changed field: no new/removed badge.
    expect(badgeIn(row('E1'))).toBeNull();
  });
});

describe('"Only changed"', () => {
  it('is off by default: unchanged pairs and fields are listed', async () => {
    const { base, after } = pairs();
    await openPanel(base, after);
    const toggle = screen.getByRole('checkbox', { name: 'Only changed' });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    expect(row('E1')).not.toBeNull();
  });

  it('hides the unchanged pairs when on and brings them back when off', async () => {
    const base = sampleProject();
    let after = updateEntry(base, 'A1', 'E1', { key: 'tipo', value: 'arranhado' });
    after = addEntry(after, 'A1', { id: 'E7', key: 'cor', value: 'azul' });
    await openPanel(base, after);
    expect(row('E2')).not.toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only changed' }));
    expect(row('E2')).toBeNull();
    expect(row('E1')).not.toBeNull();
    expect(row('E7')).not.toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only changed' }));
    expect(row('E2')).not.toBeNull();
  });

  it('hides the unchanged typed fields', async () => {
    await typed();
    expect(screen.getByText('kind', { selector: '.props-label' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only changed' }));
    expect(screen.queryByText('kind', { selector: '.props-label' })).toBeNull();
    expect(screen.getByText(/^title$/i, { selector: '.props-label' })).toBeTruthy();
  });

  it('is not offered when the item has no changed field (a new annotation)', async () => {
    const base = sampleProject();
    const after = addAnnotation(base, {
      id: 'A9',
      markingId: 'M2',
      layerId: 'L1',
      name: 'Riscado',
    });
    await openPanel(base, after, {}, 'M2');
    expect(screen.queryByRole('checkbox', { name: 'Only changed' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show previous' })).toBeNull();
  });
});

describe('"Show previous"', () => {
  it('opens every previous value, then "Hide previous" closes them', async () => {
    const { base, after } = pairs();
    await openPanel(base, after);
    expect(document.querySelector('.field-change-before')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show previous' }));
    expect(document.querySelectorAll('.field-change-before').length).toBeGreaterThan(0);
    const hide = screen.getByRole('button', { name: 'Hide previous' });
    fireEvent.click(hide);
    expect(document.querySelector('.field-change-before')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show previous' })).toBeTruthy();
  });

  it('turns into "Hide previous" only when all of them are open', async () => {
    const { base, after } = pairs();
    await openPanel(base, after);
    fireEvent.click(screen.getByRole('button', { name: 'Show previous' }));
    // One closed by hand: the button offers to open them again.
    const toggle = screen.getAllByRole('button', { name: /^Previous value: / })[0]!;
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show previous' })).toBeTruthy();
  });
});

const onlyChanged = () =>
  fireEvent.click(screen.getByRole('checkbox', { name: 'Only changed' }));
const section = (name: string) => screen.queryByRole('region', { name });
const fieldLabels = () =>
  [...document.querySelectorAll('.review-panel .props-label')].map((e) => e.textContent);
const card = (id: string) => document.querySelector(`[data-annotation="${id}"]`);

/** A chip with a style (`S1` or `S2`) and two typed fields; M1 has no name. */
function chips() {
  let base = chipProject();
  base = addStyle(base, 'S1', { size: 's' }, 'One');
  base = addStyle(base, 'S2', { size: 'm' }, 'Two');
  base = addChip(base, 'A', { style: 'S1' });
  base = addChip(base, 'B');
  return base;
}

async function openChips(base: Project, after: Project) {
  return openPanel(base, after, Object.fromEntries(specFiles(base)));
}

describe('"Only changed" over the whole panel (stage #5731, E2)', () => {
  it('a changed text and weight show those two fields and nothing else', async () => {
    const base = chips();
    let after = setFieldValue(base, 'A', ['label'], 'Hi');
    after = setFieldValue(after, 'A', ['weight'], 700);
    await openChips(base, after);
    expect(section('Marking')).not.toBeNull();
    onlyChanged();
    expect(fieldLabels()).toEqual(['weight', 'label']);
    expect(screen.queryByRole('textbox', { name: /^Instance label/ })).toBeNull();
    expect(section('Marking')).toBeNull();
    expect(section('Anchor')).toBeNull();
    expect(section('Perspectives')).toBeNull();
    // The unchanged annotation leaves; the item identity stays.
    expect(card('B')).toBeNull();
    expect(card('A')).not.toBeNull();
    expect(document.querySelector('.details-identity, .identity-name')).not.toBeNull();
    onlyChanged();
    expect(section('Marking')).not.toBeNull();
    expect(card('B')).not.toBeNull();
    expect(screen.getAllByRole('textbox', { name: /^Instance label/ })).toHaveLength(2);
  });

  it('a changed name shows Marking with the name alone', async () => {
    const base = chips();
    const after = renameMarking(base, 'M1', 'Card');
    await openChips(base, after);
    onlyChanged();
    expect(section('Marking')).not.toBeNull();
    expect(fieldLabels()).toEqual(['Name']);
    expect(section('Annotations')).toBeNull();
  });

  it('a changed style shows the Style row', async () => {
    const base = chips();
    const after = applyStyle(base, 'A', 'S2');
    await openChips(base, after);
    onlyChanged();
    expect(fieldLabels()).toContain('Style');
    expect(card('B')).toBeNull();
  });

  it('keeps a non-empty instance label and a changed empty one', async () => {
    let base = chips();
    base = renameAnnotation(base, 'A', 'Primary');
    const after = setFieldValue(base, 'A', ['label'], 'Hi');
    await openChips(base, after);
    onlyChanged();
    expect(
      (screen.getByRole('textbox', { name: /^Instance label/ }) as HTMLInputElement)
        .value,
    ).toBe('Primary');
  });

  it('a layer left with no annotation leaves, a new annotation stays whole', async () => {
    const base = sampleProject();
    let after = updateEntry(base, 'A1', 'E1', { key: 'tipo', value: 'arranhado' });
    after = addAnnotation(after, {
      id: 'A9',
      markingId: 'M1',
      layerId: 'L1',
      name: 'Riscado',
    });
    after = addEntry(after, 'A9', { id: 'E9', key: 'cor', value: 'azul' });
    await openPanel(base, after);
    const layersBefore = document.querySelectorAll('[data-layer]').length;
    onlyChanged();
    expect(card('A9')).not.toBeNull();
    expect(row('E9')).not.toBeNull();
    expect(row('E2')).toBeNull();
    expect(layersBefore).toBeGreaterThan(0);
    const layers = [...document.querySelectorAll<HTMLElement>('[data-layer]')];
    expect(layers.every((l) => l.querySelector('[data-annotation]') !== null)).toBe(true);
  });

  it('keeps Other changes', async () => {
    const base = chips();
    const after = setMarkingLocked(base, 'M1', true);
    await openChips(base, after);
    onlyChanged();
    expect(document.querySelector('.review-other-changes, [data-change]')).not.toBeNull();
    expect(section('Marking')).toBeNull();
  });

  it('hides the unchanged rows of a container', async () => {
    const base = sampleProject();
    const after = renameContainer(base, 'I1', 'Front');
    const h = await openPanel(base, after, {}, 'M1');
    act(() => h.review.select({ level: 'image', id: 'I1' }));
    onlyChanged();
    expect(section('Image')).not.toBeNull();
    expect(fieldLabels()).toEqual(['Name']);
  });

  it('does not filter an item that offers no toggle, even when it was left on', async () => {
    const base = sampleProject();
    let after = updateEntry(base, 'A1', 'E1', { key: 'tipo', value: 'arranhado' });
    after = addAnnotation(after, { id: 'A9', markingId: 'M2', layerId: 'L1' });
    const h = await openPanel(base, after);
    onlyChanged();
    act(() => h.review.select({ level: 'item', id: 'M2' }));
    expect(screen.queryByRole('checkbox', { name: 'Only changed' })).toBeNull();
    expect(section('Marking')).not.toBeNull();
  });
});

describe('"Only changed" by item kind and origin (stage #5731, E2)', () => {
  it('an arrow item keeps the changed annotation and drops the arrow section', async () => {
    const base = arrowProject();
    const after = renameAnnotation(base, 'ra1', 'Path');
    await openPanel(base, after, {}, 'r1');
    expect(section('Arrow')).not.toBeNull();
    onlyChanged();
    expect(section('Arrow')).toBeNull();
    expect(card('ra1')).not.toBeNull();
    expect(card('ra2')).toBeNull();
    onlyChanged();
    expect(section('Arrow')).not.toBeNull();
  });

  it.each(['restore-abc1234', 'history-aaaaaaa-bbbbbbb'])(
    'works the same on a %s review',
    async (id) => {
      const base = chips();
      const after = renameMarking(base, 'M1', 'Card');
      await openPanel(base, after, Object.fromEntries(specFiles(base)), 'M1', id);
      onlyChanged();
      expect(fieldLabels()).toEqual(['Name']);
      expect(section('Anchor')).toBeNull();
    },
  );
});

describe('"Only changed" in a merge (stage #5731, E2)', () => {
  it('keeps the conflict and what came in directly, and nothing else', async () => {
    const base = chips();
    const ours = renameMarking(base, 'M1', 'Ours');
    const theirs = setFieldValue(
      renameMarking(base, 'M1', 'Theirs'),
      'A',
      ['weight'],
      700,
    );
    const result = mergeProjects(base, ours, theirs);
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const h = await openReviewHarness({
      project: result.project,
      proposals: [proposal],
      files: Object.fromEntries(specFiles(base)),
    });
    expect(h.review.open('P1').ok).toBe(true);
    act(() => {
      h.review.incoming.value = {
        head: ours,
        changes: incomingChanges(ours, result.project, proposal),
      };
      h.review.select({ level: 'item', id: 'M1' });
    });
    renderInEditor(h, <ReviewPanel onGoToAnnotation={() => {}} />);
    onlyChanged();
    expect(fieldLabels()).toEqual(['Name', 'weight']);
    expect(card('B')).toBeNull();
    expect(section('Anchor')).toBeNull();
  });
});

describe('what "Only changed" asks of the review (stage #5731, E2)', () => {
  const change = (field: string) =>
    ({ id: field, entity: 'marking', entityId: 'S1', field, from: null, to: 2 }) as never;
  const ext = (fields: readonly string[]) => {
    const index = {
      entities: new Map([
        ['S1', { whole: null, fields: new Map(fields.map((f) => [f, change(f)])) }],
      ]),
      annotationsOf: new Map(),
      leaving: new Map(),
    };
    const none = { entities: new Map(), annotationsOf: new Map(), leaving: new Map() };
    const p = sampleProject();
    return reviewExtension({
      kind: 'marking',
      id: 'S1',
      project: p,
      current: p,
      index,
      incoming: none,
    } as never);
  };

  it('keeps the changed row of "In the parent" and its section', () => {
    const e = ext(['weight']);
    expect(e.unchanged('S1', 'weight')).toBe(false);
    expect(e.unchanged('S1', 'align')).toBe(true);
    expect(e.changedSection({ kind: 'childLayout' })).toBe(true);
    expect(e.changedSection({ kind: 'anchor' })).toBe(false);
    expect(ext(['name']).changedSection({ kind: 'childLayout' })).toBe(false);
    expect(ext(['weightFill']).changedSection({ kind: 'childLayout' })).toBe(true);
  });
});

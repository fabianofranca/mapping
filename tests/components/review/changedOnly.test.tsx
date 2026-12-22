import { act, cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addEntry,
  applyStyle,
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
import { locale } from '../../../src/store/settings';
import { ReviewPanel } from '../../../src/ui/review/ReviewPanel';
import { objectProject } from '../../model/objectFixtures';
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
) {
  const h = await openReviewHarness({
    project: base,
    proposals: [propose(base, after, { id: 'P1' })],
    files,
  });
  expect(h.review.open('P1').ok).toBe(true);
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

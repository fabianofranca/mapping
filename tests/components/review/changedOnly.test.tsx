import { act, cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addEntry,
  removeEntry,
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

import { act, cleanup, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renameMarking, setMarkingRect } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { showReviewPanel } from './reviewHarness';

// The summary of an item in the review Details (stage #3206, RV5, decision 8; RV3 of #5229): the
// header with the old name struck and the decision card on top, then the item's fields, always
// shown read-only (no "What changes" section, no "Show all fields" toggle). pt-BR kept: shared
// fixture data (names Porta, Handle of sampleProject).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function renamed() {
  const base = sampleProject();
  const after = setMarkingRect(
    renameMarking(renameMarking(base, 'M1', 'Porta nova'), 'M2', 'Puxador'),
    'M1',
    {
      x: 1100,
      y: 1000,
      width: 1000,
      height: 1000,
    },
  );
  return { base, proposal: propose(base, after) };
}

const show = async (target: { level: 'item'; id: string }) => {
  const { base, proposal } = renamed();
  return showReviewPanel({ project: base, proposals: [proposal] }, target, {
    form: false,
  });
};

const follows = (a: Element | null, b: Element | null): boolean =>
  !!a && !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('review summary of an item', () => {
  it('starts with the header (the new name, the old one struck) and the decision card, then the fields', async () => {
    await show({ level: 'item', id: 'M1' });
    const summary = document.querySelector('.review-summary') as HTMLElement;
    const header = summary.querySelector('.review-summary-header') as HTMLElement;
    expect(header.querySelector('.identity-name')?.textContent).toBe('Porta nova');
    expect(header.querySelector('del')?.textContent).toBe('Porta');
    const card = summary.querySelector('.review-header');
    expect(follows(header, card)).toBe(true);
    expect(follows(card, document.querySelector('.props-value'))).toBe(true);
    expect(
      within(summary).getByRole('button', { name: 'Accept marking: Porta' }),
    ).toBeTruthy();
    expect(summary.querySelector('.what-changes')).toBeNull();
  });

  it('shows the fields at once, with no "Show all fields" toggle, on every item', async () => {
    const h = await show({ level: 'item', id: 'M1' });
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /all fields/i })).toBeNull();
    expect(screen.queryByText(/^What changes/)).toBeNull();
    act(() => h.review.select({ level: 'item', id: 'M2' }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
  });

  it('the fields do not repeat the decision card', async () => {
    await show({ level: 'item', id: 'M1' });
    expect(document.querySelectorAll('.review-header')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Accept marking/ })).toHaveLength(1);
  });

  it('is in Portuguese in pt-BR', async () => {
    locale.value = 'pt-BR';
    await show({ level: 'item', id: 'M1' });
    // The decision card is translated: no English name is left.
    expect(screen.queryByRole('button', { name: /^Accept marking/ })).toBeNull();
    expect(document.querySelectorAll('.review-header button').length).toBeGreaterThan(0);
  });
});

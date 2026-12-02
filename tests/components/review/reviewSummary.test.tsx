import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renameMarking, setMarkingRect } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { showReviewPanel } from './reviewHarness';

// The summary of an item in the review Details (stage #3206, RV5, decision 8): the header with
// the old name struck, the decision card, What changes and "Show all fields (N)". pt-BR kept:
// shared fixture data (names Porta, Handle of sampleProject).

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

describe('review summary of an item', () => {
  it('starts with the header (the new name, the old one struck), the decision card and What changes', async () => {
    await show({ level: 'item', id: 'M1' });
    const summary = document.querySelector('.review-summary') as HTMLElement;
    const header = summary.querySelector('.review-summary-header') as HTMLElement;
    expect(header.querySelector('.identity-name')?.textContent).toBe('Porta nova');
    expect(header.querySelector('del')?.textContent).toBe('Porta');
    const [headerEl, cardEl, changesEl] = [
      '.review-summary-header',
      '.review-header',
      '.what-changes',
    ].map((sel) => summary.querySelector(sel) as Element);
    // Document order: header, decision card, What changes.
    const follows = (a: Element | undefined, b: Element | undefined): boolean =>
      !!a &&
      !!b &&
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(headerEl, cardEl)).toBe(true);
    expect(follows(cardEl, changesEl)).toBe(true);
    expect(
      within(summary).getByRole('button', { name: 'Accept marking: Porta' }),
    ).toBeTruthy();
  });

  it('"Show all fields (N)" opens the full form, counts its field rows and is closed on every item', async () => {
    const h = await show({ level: 'item', id: 'M1' });
    // M1 has two annotations: Amassado (two pairs) and a free one with one pair.
    const button = screen.getByRole('button', { name: 'Show all fields (5)' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: 'Hide all fields' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    // Another item reached: the form is closed again.
    act(() => h.review.select({ level: 'item', id: 'M2' }));
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });

  it('the form no longer repeats the decision card', async () => {
    await show({ level: 'item', id: 'M1' });
    fireEvent.click(screen.getByRole('button', { name: /^Show all fields/ }));
    expect(document.querySelectorAll('.review-header')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Accept marking/ })).toHaveLength(1);
  });

  it('is in Portuguese in pt-BR', async () => {
    locale.value = 'pt-BR';
    await show({ level: 'item', id: 'M1' });
    expect(
      screen.getByRole('button', { name: 'Mostrar todos os campos (5)' }),
    ).toBeTruthy();
  });
});

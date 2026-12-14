import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Proposal } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { decided, propose } from '../../model/proposalFixtures';
import { richScenario } from '../../store/proposalHarness';
import { ProposalsWindow } from '../../../src/ui/review/ProposalsWindow';
import {
  openReviewHarness,
  renderInEditor,
  rv3OpenField,
  showReviewPanel,
} from './reviewHarness';

// Closed and superseded proposal (phase 9.6, HANDOFF-REVIEW-DETAILS 5.7): the applied one is
// view-only (decisions disabled with the reason, popover without buttons); the superseded one
// shows "Open the new one", the same / different / absent seals and does not let you decide
// what was left undecided.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** The whole richScenario accepted and applied. */
function appliedScenario() {
  const { base, proposal } = richScenario();
  const accepted = decided(proposal, base, { level: 'proposal', id: null }, 'accepted');
  return {
    ...accepted,
    status: 'applied' as const,
    applied: Object.fromEntries(
      proposal.changes.map((c) => [c.id, { at: '2026-10-10T10:00:00.000Z' }]),
    ),
  } satisfies Proposal;
}

describe('applied proposal', () => {
  it('view only: the notice, the decisions disabled with the reason and the field panel without buttons', async () => {
    await showReviewPanel(
      { proposals: [appliedScenario()] },
      { level: 'item', id: 'M1' },
    );
    expect(screen.getByText(/^Proposal applied on .*View only/)).toBeTruthy();

    const header = screen.getByRole('region', { name: 'Decision' });
    const accept = within(header).getByRole('button', {
      name: /^Accept marking: Porta$/,
    });
    expect((accept as HTMLButtonElement).disabled).toBe(true);
    const reason = document.getElementById(accept.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe('This proposal no longer takes decisions');

    // The field panel shows the previous value and the decision buttons disabled with the reason.
    const pop = rv3OpenField();
    expect(pop.querySelector('.field-change-before del')?.textContent).toBe('Porta');
    const accepted = within(pop).getByRole('button', { name: 'Accept: Name' });
    expect(accepted.getAttribute('aria-pressed')).toBe('true');
    expect((accepted as HTMLButtonElement).disabled).toBe(true);
    expect(
      (within(pop).getByRole('button', { name: 'Reject: Name' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(within(pop).getByText('Already applied to the project')).toBeTruthy();
  });
});

/** The whole richScenario rejected and concluded (stage #2085). */
function rejectedScenario() {
  const { base, proposal } = richScenario();
  const rejected = decided(proposal, base, { level: 'proposal', id: null }, 'rejected');
  return { ...rejected, status: 'rejected' as const } satisfies Proposal;
}

describe('rejected proposal (stage #2085)', () => {
  it('view only like the applied one: notice, decisions disabled and a field panel with the decision frozen', async () => {
    await showReviewPanel(
      { proposals: [rejectedScenario()] },
      { level: 'item', id: 'M1' },
    );
    expect(
      screen.getByText("Proposal rejected. View only: decisions can't change."),
    ).toBeTruthy();
    const header = screen.getByRole('region', { name: 'Decision' });
    const accept = within(header).getByRole('button', {
      name: /^Accept marking: Porta$/,
    });
    expect((accept as HTMLButtonElement).disabled).toBe(true);

    const pop = rv3OpenField();
    const rejectedBtn = within(pop).getByRole('button', { name: 'Reject: Name' });
    expect(rejectedBtn.getAttribute('aria-pressed')).toBe('true');
    expect((rejectedBtn as HTMLButtonElement).disabled).toBe(true);
    expect(
      (within(pop).getByRole('button', { name: 'Accept: Name' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe('superseded proposal', () => {
  async function superseded() {
    const { base, after } = richScenario();
    const old: Proposal = { ...propose(base, after, { id: 'P1' }), status: 'superseded' };
    const next = propose(base, after, {
      id: 'P2',
      title: 'Checkout v2',
      supersedes: 'P1',
    });
    const h = await showReviewPanel(
      { proposals: [old, next] },
      { level: 'item', id: 'M1' },
    );
    return { h, old, next };
  }

  it('warns, offers "Open the new one" and shows the same-in-the-new seal below the field', async () => {
    const { h } = await superseded();
    expect(screen.getByText('This proposal was superseded by another one.')).toBeTruthy();
    const open = screen.getByRole('button', { name: 'Open the new one: Checkout v2' });
    // The seal below the field control: the new one carries the same change.
    const below = document.querySelector('.change-below') as HTMLElement;
    expect(within(below).getByText('same in the new one')).toBeTruthy();
    fireEvent.click(open);
    expect(h.review.proposalId.value).toBe('P2');
  });

  it('in the review list the notice is one line: the full sentence only in the hint and for the screen reader; the X hides it and moves focus to the list', async () => {
    const { base, after } = richScenario();
    const old: Proposal = { ...propose(base, after, { id: 'P1' }), status: 'superseded' };
    const next = propose(base, after, {
      id: 'P2',
      title: 'Checkout v2',
      supersedes: 'P1',
    });
    const h = await openReviewHarness({ proposals: [old, next] });
    h.review.open('P1');
    renderInEditor(h, <ProposalsWindow onHelp={() => {}} />);
    const line = document.querySelector('.notice-box-line') as HTMLElement;
    expect(line.querySelector('.notice-box-text')?.textContent).toBe(
      'Proposal superseded',
    );
    expect(
      within(line).getByRole('button', { name: 'Open the new one: Checkout v2' }),
    ).toBeTruthy();
    const phrase = within(line).getAllByText(
      /This proposal was superseded by another one\./,
    );
    expect(phrase.some((n) => n.classList.contains('visually-hidden'))).toBe(true);
    expect(phrase.some((n) => n.getAttribute('data-tooltip') !== null)).toBe(true);
    fireEvent.click(within(line).getByRole('button', { name: 'Dismiss' }));
    expect(document.querySelector('.notice-box-line')).toBeNull();
    expect(h.review.supersededDismissed.value).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('tree'));
  });

  it('what was left undecided cannot be decided here: buttons disabled with the reason', async () => {
    await superseded();
    const pop = rv3OpenField();
    const accept = within(pop).getByRole('button', { name: 'Accept: Name' });
    expect((accept as HTMLButtonElement).disabled).toBe(true);
    const reason = document.getElementById(accept.getAttribute('aria-describedby') ?? '');
    // The field panel gives the generic closed reason (the superseded-specific one,
    // `review.pop.supersededPending`, is not wired into FieldChangePanel).
    expect(reason?.textContent).toBe('This proposal no longer takes decisions');
    expect(document.querySelector('.change-below')?.textContent).toContain(
      'same in the new one',
    );
  });
});

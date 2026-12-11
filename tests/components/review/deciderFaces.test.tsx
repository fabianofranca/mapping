import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  mergeProjects,
  renameMarking,
  setMarkingRect,
  PROPOSAL_MERGE_FORMAT_VERSION,
  PROPOSAL_REVIEWERS_FORMAT_VERSION,
  type Proposal,
  type ProposalNote,
  type ProposalPerson,
} from '../../../src/model';
import { buildMergeProposal } from '../../../src/model/mergeProposal';
import { sampleProject } from '../../model/fixtures';
import { locale } from '../../../src/store/settings';
import { AT, decided, propose } from '../../model/proposalFixtures';
import { richScenario } from '../../store/proposalHarness';
import { ProposalsWindow } from '../../../src/ui/review/ProposalsWindow';
import { openReviewHarness, renderInEditor, showReviewPanel } from './reviewHarness';

// The faces in the review (stage #4168, DB4, decisions 13 to 19): who accepted, rejected or applied each
// change and who wrote each note, with that person's face; "Reviewed by" at the proposal level and the
// deciders on the Proposals row. A proposal without `by` looks as before.

const ANA: ProposalPerson = { name: 'Ana Costa', email: 'ana@example.com' };
const MARINA: ProposalPerson = { name: 'Marina Alves', email: 'marina@example.com' };
const WHOLE = { level: 'proposal', id: null } as const;
const V19 = PROPOSAL_REVIEWERS_FORMAT_VERSION as Proposal['formatVersion'];
const V_MERGE = PROPOSAL_MERGE_FORMAT_VERSION as Proposal['formatVersion'];
const APPLIED_AT = '2026-10-10T10:00:00.000Z';

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** The whole rich scenario accepted; the name change by Marina, every other change by Ana. */
function acceptedBy(opts: { applied?: boolean; withBy?: boolean } = {}): Proposal {
  const { base, proposal, ids } = richScenario();
  const all = decided(proposal, base, WHOLE, 'accepted');
  const withBy = opts.withBy ?? true;
  const decisions = Object.fromEntries(
    Object.entries(all.decisions).map(([id, d]) => [
      id,
      withBy ? { ...d, by: id === ids.name ? MARINA : ANA } : d,
    ]),
  );
  const applied = opts.applied
    ? Object.fromEntries(
        proposal.changes.map((c) => [
          c.id,
          withBy ? { at: APPLIED_AT, by: MARINA } : { at: APPLIED_AT },
        ]),
      )
    : {};
  return {
    ...all,
    formatVersion: withBy ? PROPOSAL_REVIEWERS_FORMAT_VERSION : all.formatVersion,
    decisions,
    applied,
    ...(opts.applied ? { status: 'applied' as const } : {}),
  };
}

async function openItem(p: Proposal, options: { merge?: boolean } = {}) {
  const proposal = options.merge
    ? {
        ...p,
        formatVersion: V_MERGE,
        origin: 'git merge',
        merge: { kept: [] },
      }
    : p;
  return showReviewPanel({ proposals: [proposal] }, { level: 'item', id: 'M1' });
}

/** The text of an element without the initials of the faces inside it. */
function plain(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.avatar').forEach((a) => a.remove());
  return copy.textContent ?? '';
}

function openNamePopover() {
  const mark = screen.getByRole('button', { name: /^Name: changed/ });
  fireEvent.click(mark);
  return screen.getByRole('dialog');
}

describe('the change popover', () => {
  it('the state line reads "Accepted by Ana Costa" with the face', async () => {
    const p = acceptedBy();
    const ids = richScenario().ids;
    const decisions = {
      ...p.decisions,
      [ids.name]: { ...p.decisions[ids.name]!, by: ANA },
    };
    await openItem({ ...p, decisions });
    const pop = openNamePopover();
    const state = pop.querySelector('.change-popover-state') as HTMLElement;
    expect(plain(state)).toBe('Accepted by Ana Costa');
    expect(state.querySelector('.avatar')).not.toBeNull();
  });

  it('the closed line carries who accepted and who applied', async () => {
    await openItem(acceptedBy({ applied: true }));
    const pop = openNamePopover();
    expect(
      within(pop).getByText(
        /^Accepted on .* by Marina Alves · applied on .* by Marina Alves$/,
      ),
    ).toBeTruthy();
  });

  it('each part without a by drops its "by …"', async () => {
    const p = acceptedBy({ applied: true });
    const ids = richScenario().ids;
    const noBy = (({ at }) => ({ at }))(p.applied[ids.name]!);
    await openItem({ ...p, applied: { ...p.applied, [ids.name]: noBy } });
    const pop = openNamePopover();
    expect(
      within(pop).getByText(/^Accepted on [^·]* by Marina Alves · applied on [^·]*$/),
    ).toBeTruthy();
    expect(within(pop).queryByText(/applied on .* by /)).toBeNull();
  });

  it('a merge proposal uses its own words', async () => {
    const base = sampleProject();
    const result = mergeProjects(
      base,
      renameMarking(base, 'M1', 'Ours M1'),
      renameMarking(base, 'M1', 'Theirs M1'),
    );
    if ('refused' in result) throw new Error('merge refused');
    const merge = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: AT }),
      baseRevision: 3,
    };
    const change = merge.changes.find((c) => c.field === 'name');
    if (!change) throw new Error('no conflict');
    const by = (state: 'accepted' | 'rejected') => ({
      ...merge,
      formatVersion: V19,
      decisions: { [change.id]: { state, at: AT, by: ANA } },
    });
    await showReviewPanel(
      { project: result.project, proposals: [by('rejected')] },
      { level: 'item', id: 'M1' },
    );
    const popKept = openNamePopover();
    expect(plain(popKept.querySelector('.change-popover-state') as Element)).toBe(
      'Ours kept by Ana Costa',
    );
    cleanup();
    await showReviewPanel(
      { project: result.project, proposals: [by('accepted')] },
      { level: 'item', id: 'M1' },
    );
    const popTaken = openNamePopover();
    expect(plain(popTaken.querySelector('.change-popover-state') as Element)).toBe(
      'Theirs taken by Ana Costa',
    );
  });
});

describe('What changes', () => {
  it('a decided change shows a face named "Accepted by Ana Costa · <date>"', async () => {
    const base = sampleProject();
    let after = renameMarking(base, 'M1', 'Porta nova');
    after = setMarkingRect(after, 'M1', { x: 1100, y: 1000, width: 1000, height: 1000 });
    const proposal = propose(base, after);
    const accepted = decided(proposal, base, WHOLE, 'accepted');
    const decisions = Object.fromEntries(
      Object.entries(accepted.decisions).map(([id, d]) => [id, { ...d, by: ANA }]),
    );
    await showReviewPanel(
      {
        project: base,
        proposals: [{ ...accepted, formatVersion: V19, decisions }],
      },
      { level: 'item', id: 'M1' },
    );
    const section = screen.getByRole('region', { name: /^What changes/ });
    const faces = within(section).getAllByRole('img', {
      name: /^Accepted by Ana Costa · /,
    });
    expect(faces.length).toBe(2);
    expect(faces[0]?.querySelector('.avatar')).not.toBeNull();
  });

  it('no face without a by', async () => {
    const base = sampleProject();
    const proposal = propose(base, renameMarking(base, 'M1', 'Porta nova'));
    await showReviewPanel(
      { project: base, proposals: [decided(proposal, base, WHOLE, 'accepted')] },
      { level: 'item', id: 'M1' },
    );
    expect(screen.queryByRole('img', { name: /^Accepted by / })).toBeNull();
  });
});

describe('the proposal level and the Proposals row', () => {
  it('"Reviewed by" shows both faces at the proposal level', async () => {
    await showReviewPanel({ proposals: [acceptedBy()] }, WHOLE);
    expect(screen.getByText('Reviewed by')).toBeTruthy();
    const faces = screen.getByRole('img', {
      name: 'Reviewed by Ana Costa and Marina Alves',
    });
    expect(faces.querySelectorAll('.avatar').length).toBe(2);
    expect(faces.getAttribute('title')).toMatch(
      /^Ana Costa \(\d+\), Marina Alves \(1\)$/,
    );
  });

  it('the Proposals row has the same faces', async () => {
    const h = await openReviewHarness({ proposals: [acceptedBy()] });
    renderInEditor(h, <ProposalsWindow onHelp={() => {}} />);
    const row = document.querySelector('.proposal-row') as HTMLElement;
    const faces = within(row).getByRole('img', {
      name: 'Reviewed by Ana Costa and Marina Alves',
    });
    expect(faces.querySelectorAll('.avatar').length).toBe(2);
  });

  it('a proposal with no by shows none of these', async () => {
    const h = await openReviewHarness({ proposals: [acceptedBy({ withBy: false })] });
    renderInEditor(h, <ProposalsWindow onHelp={() => {}} />);
    expect(document.querySelector('.decider-faces')).toBeNull();
  });

  it('with no by: no "Reviewed by", the old state line and no decision face', async () => {
    await showReviewPanel({ proposals: [acceptedBy({ withBy: false })] }, WHOLE);
    expect(screen.queryByText('Reviewed by')).toBeNull();
    cleanup();
    await openItem(acceptedBy({ withBy: false }));
    expect(screen.queryByRole('img', { name: /^Accepted by / })).toBeNull();
    const pop = openNamePopover();
    expect(plain(pop.querySelector('.change-popover-state') as Element)).toBe(
      'Decision: Accepted',
    );
  });
});

describe('the note', () => {
  it('a note shows its author, with the face', async () => {
    const { proposal, ids } = richScenario();
    const note: ProposalNote = {
      id: 'N1',
      target: { level: 'change', id: ids.name },
      text: 'Keep the old name',
      at: AT,
      by: ANA,
    };
    await openItem({
      ...proposal,
      formatVersion: V19,
      notes: [note],
    });
    const pop = openNamePopover();
    const author = pop.querySelector('.review-note-author') as HTMLElement;
    expect(author.textContent).toMatch(/Ana Costa/);
    expect(author.querySelector('.avatar')).not.toBeNull();
  });
});

describe('the face of a by', () => {
  it('a profile with that email gives its current name and initials', async () => {
    const h = await showReviewPanel({ proposals: [acceptedBy()] }, WHOLE);
    const created = await h.context.session.people.create({
      name: 'Ana Souza',
      email: ANA.email,
    });
    if (!created.ok) throw new Error('profile not created');
    await waitFor(() =>
      expect(
        screen.getByRole('img', { name: 'Reviewed by Ana Souza and Marina Alves' }),
      ).toBeTruthy(),
    );
    expect(
      within(screen.getByRole('img', { name: /^Reviewed by/ })).getByText('AS'),
    ).toBeTruthy();
  });

  it('an email with no profile shows the stored name and its initials', async () => {
    await showReviewPanel({ proposals: [acceptedBy()] }, WHOLE);
    const faces = screen.getByRole('img', { name: /^Reviewed by/ });
    expect(within(faces).getByText('AC')).toBeTruthy();
    expect(within(faces).getByText('MA')).toBeTruthy();
  });
});

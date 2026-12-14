import { act, cleanup, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROPOSAL_MERGE_FORMAT_VERSION,
  addTypedAnnotation,
  createMarking,
  specFiles,
  updateSpecialization,
  type Project,
  type Proposal,
} from '../../../src/model';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import type { MergeInProgressState } from '../../../src/store/gitHistory';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { ProposalsWindow } from '../../../src/ui/review/ProposalsWindow';
import { decided, propose } from '../../model/proposalFixtures';
import { layerOf } from '../../model/specFixtures';
import { noticeProject, noticeSpec } from '../noticeFixtures';
import { fakeHistory } from '../history/historyFake';
import { PanelWithShortcuts, openReviewHarness, renderInEditor } from './reviewHarness';

// The proposal level of a merge proposal (stage #3231, MR5, decisions 21 to 25): the kept list in
// place of the description, the Merge tag in the Proposals list, "Used by N markings" on a library
// change and, once closed, the `git add .` sentence. en-US and pt-BR (the owner's decision P3 words).

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/app/historyView')>()),
  projectHistory: () => mocks.history,
}));

beforeEach(() => {
  mocks.history = null;
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** The notice project with a second marking typed by the same library: two markings use it. */
function current(): Project {
  let p = noticeProject();
  p = createMarking(p, {
    id: 'M2',
    containerId: 'I1',
    rect: { x: 200, y: 200, width: 50, height: 50 },
    name: 'Outro',
  });
  return addTypedAnnotation(p, {
    id: 'AB',
    markingId: 'M2',
    layerId: layerOf(p, 'avisos', 'componentes'),
    type: { specId: 'avisos', typeId: 'plain' },
    parentAnnotationId: null,
  });
}

/** A merge proposal with one library change that keeps a perspective, the project name and an arrow field. */
function mergeProposal(
  base: Project,
  status: Proposal['status'] = 'open',
): { proposal: Proposal; files: Record<string, string> } {
  const after = updateSpecialization(base, { ...noticeSpec(), version: 2 });
  const proposal: Proposal = {
    ...propose(base, after, { id: 'P1', title: 'Merge of theirs' }),
    formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
    origin: 'git merge',
    description: 'Kept as ours:\n- perspective P1',
    merge: {
      kept: [
        { entity: 'perspective', id: 'PS1', field: null },
        { entity: 'projectInfo', id: 'project', field: 'name' },
        { entity: 'arrow', id: 'AR1', field: 'color' },
      ],
    },
    status,
  };
  return { proposal, files: Object.fromEntries(specFiles(base)) };
}

/** The same proposal as an ordinary one: no merge marker. */
function withoutMerge(p: Proposal): Proposal {
  const copy: { merge?: unknown } & Proposal = { ...p };
  delete copy.merge;
  return copy;
}

async function openLevel(proposal: Proposal, files: Record<string, string>) {
  const h = await openReviewHarness({
    project: current(),
    proposals: [proposal],
    files,
  });
  const opened = h.review.open('P1');
  expect(opened.ok, JSON.stringify(opened)).toBe(true);
  act(() => h.review.select({ level: 'proposal', id: null }));
  renderInEditor(h, <PanelWithShortcuts />, { form: false });
  return h;
}

describe('the kept list (decision 21)', () => {
  it('lists what stayed as ours, with kind, name and field, and no description', async () => {
    const { proposal, files } = mergeProposal(current());
    await openLevel(proposal, files);
    const list = screen.getByRole('list', { name: 'Kept as ours (3)' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('Perspective');
    expect(rows[0]?.textContent).toContain('PS1');
    expect(rows[1]?.textContent).toContain('project');
    expect(rows[2]?.textContent).toContain('Arrow');
    expect(rows[2]?.textContent).toContain('AR1');
    expect(screen.queryByText(/^Kept as ours:/)).toBeNull();
  });

  it('pt-BR: Mantidos como o nosso (3)', async () => {
    locale.value = 'pt-BR';
    const { proposal, files } = mergeProposal(current());
    await openLevel(proposal, files);
    expect(screen.getByRole('list', { name: 'Mantidos como o nosso (3)' })).toBeTruthy();
  });

  it('an ordinary proposal keeps its description and shows no kept list', async () => {
    const { proposal, files } = mergeProposal(current());
    const ordinary = withoutMerge(proposal);
    await openLevel({ ...ordinary, description: 'Why this change' }, files);
    expect(screen.getByText('Why this change')).toBeTruthy();
    expect(screen.queryByRole('list', { name: /^Kept as ours/ })).toBeNull();
  });
});

describe('used by N markings (decision 22)', () => {
  it('a library change of a merge proposal says how many markings use it', async () => {
    const { proposal, files } = mergeProposal(current());
    await openLevel(proposal, files);
    expect(screen.getByText('Used by 2 markings')).toBeTruthy();
  });

  it('pt-BR: the usage count in Portuguese', async () => {
    locale.value = 'pt-BR';
    const { proposal, files } = mergeProposal(current());
    await openLevel(proposal, files);
    expect(screen.getByText(t('review.merge.usedBy', { count: 2 }))).toBeTruthy();
  });

  it('an ordinary proposal does not say it', async () => {
    const { proposal, files } = mergeProposal(current());
    const ordinary = withoutMerge(proposal);
    await openLevel(ordinary, files);
    expect(screen.queryByText(/^Used by /)).toBeNull();
  });
});

describe('a merge proposal in the list (decision 23, replaced by D27 of #5229)', () => {
  it('is not listed: the Proposals window shows only the ordinary one, with no Merge tag', async () => {
    const { proposal, files } = mergeProposal(current());
    const ordinary = withoutMerge(proposal);
    const h = await openReviewHarness({
      project: current(),
      proposals: [proposal, { ...ordinary, id: 'P2', title: 'Ordinary one' }],
      files,
    });
    renderInEditor(h, <ProposalsWindow onHelp={() => {}} />);
    const rows = screen.getAllByRole('listitem').filter((r) => r.dataset.proposal);
    expect(rows.map((r) => r.dataset.proposal)).toEqual(['P2']);
    expect(screen.queryByText('Merge')).toBeNull();
    expect(h.review.open('P1').ok).toBe(true);
  });
});

describe('the end of a merge (decision 24)', () => {
  const sentence = (): string => t('review.merge.endNotice');

  it('applied: the notice adds the git add sentence', async () => {
    const { proposal, files } = mergeProposal(current());
    const accepted = decided(
      proposal,
      current(),
      { level: 'proposal', id: null },
      'accepted',
    );
    await openLevel(
      {
        ...accepted,
        status: 'applied',
        applied: Object.fromEntries(
          proposal.changes.map((c) => [c.id, { at: '2026-10-10T10:00:00.000Z' }]),
        ),
      },
      files,
    );
    expect(sentence()).toContain('git add .');
    expect(screen.getByText(sentence(), { exact: false })).toBeTruthy();
  });

  it('rejected: the notice adds the same sentence; pt-BR says it in Portuguese', async () => {
    locale.value = 'pt-BR';
    const { proposal, files } = mergeProposal(current(), 'rejected');
    await openLevel(proposal, files);
    expect(t('review.merge.endNotice')).toContain('git add .');
    expect(screen.getByText(/Para terminar a mesclagem do git/)).toBeTruthy();
  });

  it('an ordinary proposal, applied or rejected, does not add it', async () => {
    const { proposal, files } = mergeProposal(current(), 'rejected');
    const ordinary = withoutMerge(proposal);
    await openLevel(ordinary, files);
    expect(screen.queryByText(/git add/)).toBeNull();
  });
});

describe('the merge in progress and the review (stage #4763, GWF2: G1 to G3)', () => {
  const OWN: MergeInProgressState = {
    mergeHead: 'd'.repeat(40),
    branchLabel: 'topic',
    subject: "Merge branch 'topic' into main",
    ownMerge: true,
    proposalId: 'P1',
  };

  function connect(merge: MergeInProgressState | null) {
    const history = fakeHistory();
    history.set.mergeInProgress(merge);
    mocks.history = history;
    return history;
  }

  async function applied() {
    const { proposal, files } = mergeProposal(current());
    const accepted = decided(
      proposal,
      current(),
      { level: 'proposal', id: null },
      'accepted',
    );
    return openLevel(
      {
        ...accepted,
        status: 'applied',
        applied: Object.fromEntries(
          proposal.changes.map((c) => [c.id, { at: '2026-10-10T10:00:00.000Z' }]),
        ),
      },
      files,
    );
  }

  it("G1: while the app's merge is in progress the notice points to Commit merge…, the terminal only as an alternative", async () => {
    connect(OWN);
    await applied();
    const text = document.querySelector('.review-merge-end')?.textContent ?? '';
    expect(text).toContain('Commit merge…');
    expect(text).toContain('git add .');
    expect(text.indexOf('Commit merge…')).toBeLessThan(text.indexOf('git add .'));
  });

  it('G2: once the merge is committed the notice goes away', async () => {
    connect(OWN).set.mergeInProgress(null);
    await applied();
    expect(document.querySelector('.review-merge-end')).toBeNull();
    expect(screen.queryByText(/git add/)).toBeNull();
  });

  it('a merge proposal with no merge in progress that the app never saw (rebase, cherry-pick, stash) is not concluded', async () => {
    connect(null);
    const { proposal, files } = mergeProposal(current());
    await openLevel(proposal, files);
    expect(screen.queryByText(t('review.merge.concluded'))).toBeNull();
  });

  it('G3: an open merge proposal whose merge was concluded says so and cannot be applied', async () => {
    connect(OWN).set.mergeInProgress(null);
    const { proposal, files } = mergeProposal(current());
    const accepted = decided(
      proposal,
      current(),
      { level: 'proposal', id: null },
      'accepted',
    );
    const h = await openLevel(accepted, files);
    expect(screen.getByText(t('review.merge.concluded'))).toBeTruthy();
    expect(h.review.derived.proposal.value?.status).toBe('open');
  });

  it('G3: while its merge is in progress the open proposal has no such notice', async () => {
    connect(OWN);
    const { proposal, files } = mergeProposal(current());
    await openLevel(proposal, files);
    expect(screen.queryByText(t('review.merge.concluded'))).toBeNull();
  });

  it('a merge started in the terminal keeps the terminal sentence', async () => {
    connect({ ...OWN, ownMerge: false, proposalId: null });
    await applied();
    expect(document.querySelector('.review-merge-end')?.textContent).toContain(
      'git add .',
    );
  });
});

describe('the merge review title (stage #5229, CL1: 4.5)', () => {
  const MERGE: MergeInProgressState = {
    mergeHead: 'd'.repeat(40),
    branchLabel: 'topic-conflict',
    subject: "Merge branch 'topic-conflict' into main",
    ownMerge: true,
    proposalId: 'P1',
  };

  it('the Details identity and the bar read "Merge of <theirs> → <ours>", not the stored title', async () => {
    const history = fakeHistory();
    history.set.mergeInProgress(MERGE);
    mocks.history = history;
    const { proposal, files } = mergeProposal(current());
    const h = await openReviewHarness({
      project: current(),
      proposals: [proposal],
      files,
    });
    expect(h.review.open('P1').ok).toBe(true);
    act(() => h.review.select({ level: 'proposal', id: null }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    renderInEditor(h, <ReviewBar onExit={() => {}} />, { form: false });
    expect(screen.queryAllByText('Merge of theirs')).toHaveLength(0);
    expect(screen.getAllByText('Merge of topic-conflict → main').length).toBeGreaterThan(
      0,
    );
  });
});

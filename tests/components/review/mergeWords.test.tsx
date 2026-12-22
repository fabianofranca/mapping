import { act, cleanup, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  setMarkingRect,
  type Project,
  type Proposal,
  type ReviewTarget,
} from '../../../src/model';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import { useEditor } from '../../../src/ui/EditorContext';
import { ExitReviewDialog } from '../../../src/ui/review/ExitReviewDialog';
import { ReviewUndoNotice } from '../../../src/ui/review/ProposalNotices';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { StatusBar } from '../../../src/ui/StatusBar';
import { sampleProject } from '../../model/fixtures';
import { richScenario } from '../../store/proposalHarness';
import {
  openReviewHarness,
  PanelWithShortcuts,
  renderInEditor,
  rv3OpenField,
  type ReviewHarness,
} from './reviewHarness';

// The words, marks and colors of a merge (stage #5731, C1): a merge says Ours, Theirs and no choice,
// never accept, reject or undecided; agent proposals keep their own words.
// pt-BR kept: the locale test checks the pt-BR text of the same surfaces.

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

const FORBIDDEN = {
  'en-US': /accept|reject|undecided/i,
  'pt-BR': /aceit|rejeit|sem decisão/i,
} as const;

/** Ours and theirs rename M1 and M4 and move M1 differently: several conflicts on M1, one on M4. */
function mergeScenario(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const side = (tag: string, x: number) =>
    setMarkingRect(
      renameMarking(renameMarking(base, 'M1', `${tag} M1`), 'M4', `${tag} M4`),
      'M1',
      { x, y: 20, width: 100, height: 50 },
    );
  const result = mergeProjects(base, side('Ours', 30), side('Theirs', 60));
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

/** Every text a person reads or hears: the text content, the accessible names and the tooltips. */
function spoken(): string {
  const parts = [document.body.textContent ?? ''];
  for (const el of document.body.querySelectorAll('[aria-label], [title]')) {
    parts.push(el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '');
  }
  return parts.join('\n');
}

function expectClean(where: string) {
  // The help of the annotation links says a type "accepts" an owner: not a decision.
  const bad = spoken()
    .replaceAll(t('annotation.ownerHelp'), '')
    .split('\n')
    .filter((line) => FORBIDDEN[locale.value].test(line));
  expect(bad, where).toEqual([]);
}

async function open(options: { project: Project; proposal: Proposal }) {
  const h = await openReviewHarness({
    project: options.project,
    proposals: [options.proposal],
  });
  expect(h.review.open('P1').ok).toBe(true);
  return h;
}

/** The reminder only exists with something to apply: with nothing, it leaves the review at once. */
function ExitWhenPending() {
  const pending = useEditor().review.derived.counts.value.acceptedPending;
  return pending > 0 ? <ExitReviewDialog onClose={() => {}} /> : null;
}

function Surfaces({ exit }: { readonly exit?: boolean }) {
  return (
    <>
      <ReviewBar onExit={() => {}} />
      <StatusBar />
      <ReviewUndoNotice />
      <PanelWithShortcuts />
      {exit && <ExitWhenPending />}
    </>
  );
}

async function decide(
  h: ReviewHarness,
  target: ReviewTarget,
  state: 'accepted' | 'rejected' | null,
) {
  await act(async () => {
    await h.review.decide(target, state);
  });
}

const select = (h: ReviewHarness, target: ReviewTarget) =>
  act(() => h.review.select(target));

const PROPOSAL: ReviewTarget = { level: 'proposal', id: null };
const header = () => document.querySelector<HTMLElement>('.review-header-state');
const mark = () => header()?.querySelector('[data-state]')?.getAttribute('data-state');

describe.each(['en-US', 'pt-BR'] as const)('a merge in %s', (lang) => {
  beforeEach(() => {
    locale.value = lang;
  });

  it('says no accept, reject or undecided on any surface', async () => {
    const h = await open(mergeScenario());
    renderInEditor(h, <Surfaces exit />, { form: false });
    for (const target of [
      PROPOSAL,
      { level: 'item', id: 'M4' },
      { level: 'item', id: 'M1' },
    ] satisfies ReviewTarget[]) {
      select(h, target);
      expectClean(`no choice, ${target.id}`);
      await decide(h, target, 'rejected');
      expectClean(`ours, ${target.id}`);
      await decide(h, target, 'accepted');
      expectClean(`theirs, ${target.id}`);
      await decide(h, target, null);
      expectClean(`cleared, ${target.id}`);
    }
  });

  it('says it too in the field panel and its announcement', async () => {
    const h = await open(mergeScenario());
    select(h, { level: 'item', id: 'M4' });
    renderInEditor(h, <Surfaces />);
    rv3OpenField();
    await decide(h, { level: 'item', id: 'M4' }, 'accepted');
    await waitFor(() => expect(spoken()).toMatch(/theirs|deles/i));
    expectClean('field, theirs');
    await decide(h, { level: 'item', id: 'M4' }, null);
    expectClean('field, cleared');
  });
});

describe('the header of a merge', () => {
  it('writes only the counts that exist and marks none, partial and chosen', async () => {
    const h = await open(mergeScenario());
    renderInEditor(h, <Surfaces />, { form: false });
    select(h, { level: 'item', id: 'M1' });
    const total = h.review.derived.tree.value?.changeIdsOf({ level: 'item', id: 'M1' });
    expect(total?.length).toBeGreaterThan(1);
    expect(mark()).toBe('none');
    expect(header()?.textContent).toContain(`${total?.length} no choice`);
    expect(header()?.textContent).not.toMatch(/ours|theirs|edited/);
    await decide(h, { level: 'change', id: total?.[0] ?? '' }, 'rejected');
    expect(mark()).toBe('partial');
    expect(header()?.textContent).toContain('1 ours');
    expect(header()?.textContent).not.toMatch(/theirs|edited/);
    await decide(h, { level: 'item', id: 'M1' }, 'accepted');
    expect(mark()).toBe('chosen');
    expect(header()?.textContent).not.toMatch(/no choice|ours/);
    expect(header()?.querySelector('[data-state]')?.getAttribute('data-tone')).toBe(
      'merge',
    );
  });

  it('draws one blue part in the progress bar and no awaiting item in the status bar', async () => {
    const h = await open(mergeScenario());
    renderInEditor(h, <Surfaces />, { form: false });
    await decide(h, PROPOSAL, 'accepted');
    const bar = document.querySelector('.review-bar .review-progress');
    expect(bar?.querySelectorAll('i')).toHaveLength(1);
    expect(bar?.querySelector('.review-progress-chosen')).not.toBeNull();
    expect(
      document.querySelector('.statusbar .status-item-ok.status-item-s4'),
    ).toBeNull();
  });
});

describe('an agent proposal', () => {
  it('keeps its words, marks and colors', async () => {
    const { proposal } = richScenario();
    const h = await openReviewHarness({ proposals: [proposal] });
    h.review.open('P1');
    renderInEditor(h, <Surfaces exit />, { form: false });
    await decide(h, { level: 'item', id: 'M1' }, 'accepted');
    select(h, { level: 'item', id: 'M1' });
    expect(header()?.textContent).toContain('accepted');
    expect(mark()).toBe('accepted');
    expect(document.querySelector('[data-tone="merge"]')).toBeNull();
    expect(document.querySelector('.review-progress-yes')).not.toBeNull();
    expect(
      document.querySelector('.statusbar .status-item-ok.status-item-s4'),
    ).not.toBeNull();
    expect(spoken()).toMatch(/Accept/);
  });
});

import { act, within, cleanup, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../../src/i18n';
import {
  addAnnotation,
  createMarking,
  removeMarking,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ProposalsWindow } from '../../../src/ui/review/ProposalsWindow';
import { QuickReviewBar } from '../../../src/ui/review/QuickReviewBar';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { sampleProject } from '../../model/fixtures';
import { richScenario } from '../../store/proposalHarness';
import { propose } from '../../model/proposalFixtures';
import {
  PanelWithShortcuts,
  firstImport,
  openReviewHarness,
  renderInEditor,
  rv3FieldCell,
  rv3OpenField,
  type ReviewHarness,
} from '../review/reviewHarness';
import { EditorContext } from '../../../src/ui/EditorContext';
import { COMMIT_TARGET, PAIR_TARGET, openHistoryContext } from './commitView';

// A git-history diff is shown as a read-only synthetic proposal (stage #3219, GH4, decision 8):
// the review is reused, but no decision control appears anywhere (Details, list, Replacement
// card, bar) and the decision shortcuts do nothing. A writable session still shows them all.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

/** `Hero` (400×300) is removed and `Promo` is created inside its area: a Replacement pair. */
function heroProject(): { base: Project; after: Project } {
  let base: Project = { ...sampleProject(), markings: [], annotations: [] };
  base = createMarking(base, {
    id: 'Hero',
    containerId: 'I1',
    rect: { x: 100, y: 100, width: 400, height: 300 },
    name: 'Hero',
  });
  base = addAnnotation(base, {
    id: 'AH',
    markingId: 'Hero',
    layerId: 'L1',
    name: 'Card',
    entries: [{ id: 'EH1', key: 'tone', value: 'dark' }],
  });
  let after = createMarking(removeMarking(base, 'Hero'), {
    id: 'Promo',
    containerId: 'I1',
    rect: { x: 150, y: 150, width: 100, height: 80 },
    name: 'Promo',
  });
  after = addAnnotation(after, {
    id: 'AP',
    markingId: 'Promo',
    layerId: 'L1',
    name: 'Banner',
    entries: [{ id: 'EP1', key: 'tone', value: 'light' }],
  });
  return { base, after };
}

function mustProject(h: ReviewHarness): Project {
  const project = h.session.store.project.value;
  if (!project) throw new Error('no project');
  return project;
}

/** The harness with the review of `P1` open; `readOnly` turns it into a history session. */
async function openReview(
  scenario: { base: Project; proposal: ReturnType<typeof propose> },
  readOnly: boolean,
): Promise<ReviewHarness> {
  const h = await openReviewHarness({
    project: scenario.base,
    proposals: [scenario.proposal],
  });
  if (readOnly) {
    act(() => h.session.store.load(mustProject(h), { readOnly: true }));
  }
  expect(h.review.decidable.value).toBe(!readOnly);
  expect(h.review.open('P1').ok).toBe(true);
  return h;
}

const heroScenario = () => {
  const { base, after } = heroProject();
  return { base, proposal: propose(base, after) };
};

const importScenario = () => {
  const { base, proposal } = firstImport();
  return { base, proposal };
};

/** Every button or group that decides, annotates or concludes. */
const DECISION_NAME = /^(accept|reject|keep|decide each|add note|apply|conclude|clear)/i;

function decisionControls(): HTMLElement[] {
  const groups = [...document.querySelectorAll<HTMLElement>('[data-decision-control]')];
  const buttons = screen
    .queryAllByRole('button', { hidden: true })
    .filter((b) => DECISION_NAME.test(b.getAttribute('aria-label') ?? b.textContent));
  return [...groups, ...buttons];
}

const names = (els: readonly HTMLElement[]) =>
  els.map((e) => e.getAttribute('aria-label') ?? e.textContent);

describe('history review: no decision control anywhere', () => {
  it('Details of an item: the decision card shows no ✓ ✕, no note, and the opened field has no controls', async () => {
    const h = await openReview(richScenario(), true);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    expect(document.querySelector('.review-header')).toBeTruthy();
    expect(rv3FieldCell()).toBeTruthy();
    // The opened field shows the previous value only.
    expect(rv3OpenField().querySelector('.field-change-before')).toBeTruthy();
    expect(names(decisionControls())).toEqual([]);
    expect(document.querySelector('.review-note-field')).toBeNull();
    expect(document.querySelector('[data-decision-control]')).toBeNull();
  });

  it('Details of the proposal level shows its title and no decision control', async () => {
    const scenario = importScenario();
    const h = await openReview(scenario, true);
    act(() => h.review.select({ level: 'proposal', id: null }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    expect(screen.getAllByText(scenario.proposal.title).length).toBeGreaterThan(0);
    expect(names(decisionControls())).toEqual([]);
  });

  it('Details of a change without an item has no decision control', async () => {
    const h = await openReview(importScenario(), true);
    const layer = h.review.derived.proposal.value?.changes.find(
      (c) => c.entity === 'layer',
    );
    expect(layer).toBeTruthy();
    act(() => h.review.select({ level: 'change', id: layer?.id ?? '' }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    expect(names(decisionControls())).toEqual([]);
  });

  it('the list shows only the change levels: no ✓ ✕, no decision filters, no apply or conclude', async () => {
    const h = await openReview(importScenario(), true);
    renderInEditor(h, <ProposalsWindow onHelp={() => {}} />);
    expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(0);
    expect(names(decisionControls())).toEqual([]);
    expect(document.querySelector('.decision-mark')).toBeNull();
    for (const key of [
      'review.acceptAll',
      'review.rejectAll',
      'review.applyTip',
    ] as const) {
      expect(screen.queryByRole('button', { name: t(key) })).toBeNull();
    }
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('the Replacement card has no Accept replacement, Keep, Decide each side or note', async () => {
    const h = await openReview(heroScenario(), true);
    act(() => h.review.select({ level: 'item', id: 'Hero' }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    expect(
      screen.getByRole('region', { name: t('review.replacement.title') }),
    ).toBeTruthy();
    expect(screen.queryByText(t('review.replacement.accept'))).toBeNull();
    expect(screen.queryByText(t('review.replacement.decideEach'))).toBeNull();
    expect(screen.queryByText(t('review.replacement.keep', { name: 'Hero' }))).toBeNull();
    expect(names(decisionControls())).toEqual([]);
  });

  it('the review bar and the quick review bar offer no decision', async () => {
    const h = await openReview(importScenario(), true);
    renderInEditor(
      h,
      <>
        <ReviewBar onExit={() => {}} />
        <QuickReviewBar />
      </>,
    );
    expect(names(decisionControls())).toEqual([]);
    expect(document.querySelector('.quick-bar')).toBeNull();
  });

  it('the shortcuts A, R and Backspace decide nothing', async () => {
    const h = await openReview(importScenario(), true);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    const user = userEvent.setup();
    await user.keyboard('ar{Backspace}');
    await act(async () => {});
    expect(h.review.derived.proposal.value?.decisions ?? {}).toEqual({});
    expect(await h.review.decide({ level: 'item', id: 'M1' }, 'accepted')).toEqual({
      ok: false,
      error: 'read-only',
    });
  });
});

describe('a writable session still shows every control', () => {
  it('Details of an item: the decision card, the opened field and the note buttons', async () => {
    const h = await openReview(richScenario(), false);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    expect(
      within(rv3OpenField()).getByRole('button', { name: /^Accept: / }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: t('review.note.add') }).length,
    ).toBeGreaterThan(0);
  });

  it('the Replacement card and the list keep their controls', async () => {
    const h = await openReview(heroScenario(), false);
    act(() => h.review.select({ level: 'item', id: 'Hero' }));
    renderInEditor(
      h,
      <>
        <PanelWithShortcuts />
        <ProposalsWindow onHelp={() => {}} />
      </>,
      { form: false },
    );
    expect(screen.getByText(t('review.replacement.accept'))).toBeTruthy();
    expect(screen.getByText(t('review.replacement.decideEach'))).toBeTruthy();
    expect(document.querySelector('.review-levels [data-decision-control]')).toBeTruthy();
  });

  it('shortcut A accepts the selected level', async () => {
    const h = await openReview(importScenario(), false);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    await userEvent.setup().keyboard('a');
    await waitFor(() =>
      expect(
        Object.values(h.review.derived.proposal.value?.decisions ?? {}).some(
          (d) => d.state === 'accepted',
        ),
      ).toBe(true),
    );
  });
});

describe('a commit view: a tap on a commit opens its diff at After (HC2, decisions 10 and 13)', () => {
  it('opens its review at After, with no first item selected', async () => {
    const { base, proposal } = importScenario();
    const view = await openHistoryContext(base, proposal, COMMIT_TARGET);
    expect(view.review.proposalId.value).toBe(proposal.id);
    expect(view.review.view.value).toBe('after');
    expect(view.review.selected.value?.level).toBe('proposal');
    expect(view.review.decidable.value).toBe(false);
  });

  it('Details shows the changed field and its previous value, and no decision control', async () => {
    const { base, proposal } = richScenario();
    const view = await openHistoryContext(base, proposal, COMMIT_TARGET);
    act(() => view.review.select({ level: 'item', id: 'M1' }));
    renderInEditor(
      { ...view, context: view.context } as unknown as ReviewHarness,
      <PanelWithShortcuts />,
      { form: false },
    );
    expect(rv3OpenField().querySelector('.field-change-before')).toBeTruthy();
    expect(names(decisionControls())).toEqual([]);
    expect(document.querySelector('[data-decision-control]')).toBeNull();
  });

  it("a pair still opens at Both, and the commit view's side is its own", async () => {
    const { base, proposal } = importScenario();
    const pair = await openHistoryContext(base, proposal, PAIR_TARGET);
    expect(pair.review.view.value).toBe('both');
    cleanup();
    const commit = await openHistoryContext(base, proposal, COMMIT_TARGET);
    expect(commit.review.view.value).toBe('after');
    render(
      <EditorContext.Provider value={commit.context}>
        <PanelWithShortcuts />
      </EditorContext.Provider>,
    );
    expect(commit.review.view.value).toBe('after');
  });

  it('a snapshot with no diff (an unreadable parent) opens no review', async () => {
    const { base, proposal } = importScenario();
    const view = await openHistoryContext(base, proposal, COMMIT_TARGET, null);
    expect(view.review.proposalId.value).toBeNull();
  });
});

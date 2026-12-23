import { act, cleanup, fireEvent, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewHeader } from '../../../src/ui/review/ReviewHeader';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { sampleProject } from '../../model/fixtures';
import {
  openReviewHarness,
  renderInEditor,
  rv3OpenField,
  showReviewPanel,
} from './reviewHarness';

// "Edit" of a merge conflict (stage #5229, RV7, D8; stage #5731, decisions 17 to 19): the Edit line of the list opens
// its editor prefilled with Ours, Ours, Theirs and Base stay visible around it, the edit is a decision with its own
// `value` (formatVersion 21), reads "Edited" and counts as resolved ("edited" in the bar).

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function mergeScenario(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const result = mergeProjects(
    base,
    renameMarking(base, 'M1', 'Ours M1'),
    renameMarking(base, 'M1', 'Theirs M1'),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

const decisions = (h: Awaited<ReturnType<typeof openReviewHarness>>) =>
  Object.values(h.review.derived.proposal.value?.decisions ?? {});

describe('Editar', () => {
  it('opens the editor prefilled with Ours, in the Edit line of the list, and saves the value', async () => {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const pop = rv3OpenField();
    const side = pop.querySelector<HTMLElement>('[data-merge-side]') as HTMLElement;
    const buttons = side.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    act(() => (buttons[2] as HTMLButtonElement).click());
    const editor = document.querySelector('[data-merge-edit]') as HTMLElement;
    expect(editor).not.toBeNull();
    expect(pop.textContent).toContain('Ours M1');
    expect(pop.textContent).toContain('Theirs M1');
    expect(pop.textContent).toContain('Base: Porta');
    const input = editor.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('Ours M1');
    fireEvent.input(input, { target: { value: 'Both M1' } });
    act(() => (editor.querySelectorAll('button')[0] as HTMLButtonElement).click());
    await waitFor(() => expect(decisions(h)).toHaveLength(1));
    const d = decisions(h)[0]!;
    expect(d).toMatchObject({ state: 'accepted', value: 'Both M1' });
    expect(h.review.derived.proposal.value?.formatVersion).toBe(
      PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
    );
    expect(document.querySelector('[data-merge-edited]')).not.toBeNull();
    expect(h.review.derived.counts.value.edited).toBe(1);
    expect(h.review.derived.counts.value.theirs).toBe(0);
  });

  it('refuses an empty name, with the same validation as Properties', async () => {
    const { project, proposal } = mergeScenario();
    await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const pop = rv3OpenField();
    const side = pop.querySelector<HTMLElement>('[data-merge-side]') as HTMLElement;
    act(() => (side.querySelectorAll('button')[2] as HTMLButtonElement).click());
    const editor = document.querySelector('[data-merge-edit]') as HTMLElement;
    fireEvent.input(editor.querySelector('input') as HTMLInputElement, {
      target: { value: '   ' },
    });
    expect((editor.querySelectorAll('button')[0] as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('Edit on an already edited conflict reopens the editor with the saved value', async () => {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const pop = rv3OpenField();
    const editButton = () =>
      pop
        .querySelector<HTMLElement>('[data-merge-side]')
        ?.querySelectorAll('button')[2] as HTMLButtonElement | undefined;
    act(() => editButton()?.click());
    const first = document.querySelector('[data-merge-edit]') as HTMLElement;
    fireEvent.input(first.querySelector('input') as HTMLInputElement, {
      target: { value: 'Both M1' },
    });
    act(() => (first.querySelectorAll('button')[0] as HTMLButtonElement).click());
    await waitFor(() => expect(decisions(h)[0]?.value).toBe('Both M1'));
    await waitFor(() => expect(document.querySelector('[data-merge-edit]')).toBeNull());
    act(() => editButton()?.click());
    const again = document.querySelector('[data-merge-edit]') as HTMLElement | null;
    expect(again).not.toBeNull();
    expect(again?.querySelector('input')?.value).toBe('Both M1');
  });

  it('picking a side afterwards drops the edit', async () => {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const id = [...h.review.derived.conflictIds.value][0] as string;
    await h.review.decideEdited(id, 'Mine');
    await waitFor(() => expect(decisions(h)[0]?.value).toBe('Mine'));
    await h.review.decide({ level: 'change', id }, 'accepted');
    await waitFor(() => expect(decisions(h)[0]?.value).toBeUndefined());
    expect(decisions(h)[0]?.state).toBe('accepted');
  });
});

describe('an edit that could not be saved', () => {
  const refused = { ok: false, error: 'unknown-proposal' } as const;

  async function type(value: string) {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    const pop = rv3OpenField();
    const side = pop.querySelector<HTMLElement>('[data-merge-side]') as HTMLElement;
    act(() => (side.querySelectorAll('button')[2] as HTMLButtonElement).click());
    const editor = document.querySelector('[data-merge-edit]') as HTMLElement;
    fireEvent.input(editor.querySelector('input') as HTMLInputElement, {
      target: { value },
    });
    return { h, editor, side };
  }

  it('keeps the draft when Save is refused', async () => {
    const { h, editor } = await type('Typed');
    vi.spyOn(h.session.proposalActions, 'decideEdited').mockResolvedValue(refused);
    await act(async () =>
      (editor.querySelectorAll('button')[0] as HTMLButtonElement).click(),
    );
    await waitFor(() =>
      expect(
        document.querySelector<HTMLInputElement>('[data-merge-edit] input')?.value,
      ).toBe('Typed'),
    );
  });

  it('keeps the draft when choosing a side is refused', async () => {
    const { h } = await type('Typed');
    const id = [...h.review.derived.conflictIds.value][0] as string;
    vi.spyOn(h.session.proposalActions, 'decide').mockResolvedValue(refused);
    await act(async () => {
      await h.review.decide({ level: 'change', id }, 'accepted');
    });
    expect(h.review.drafts.value.has(id)).toBe(true);
  });
});

describe('the bar', () => {
  it('counts an edit as "edited" and not as unresolved', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(h, <ReviewBar onExit={() => {}} />);
    const id = [...h.review.derived.conflictIds.value][0] as string;
    await h.review.decideEdited(id, 'Mine');
    await waitFor(() => {
      const bar = document.body.textContent ?? '';
      expect(bar).toMatch(/1\s*edited|edited\s*1/);
    });
  });
});

/** Two conflicts (M1, M2): the first is resolved with Edit, the second is left open. */
function twoConflicts(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const result = mergeProjects(
    renameMarking(base, 'M2', 'Base M2'),
    renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M2', 'Ours M2'),
    renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M2', 'Theirs M2'),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

type Harness = Awaited<ReturnType<typeof openReviewHarness>>;

/** Edits the first conflict and returns its id and the other one's. */
async function editFirst(h: Harness): Promise<{ edited: string; other: string }> {
  const [edited, other] = [...h.review.derived.conflictIds.value] as [string, string];
  await h.review.decideEdited(edited, 'Mine');
  await waitFor(() =>
    expect(h.review.derived.proposal.value?.decisions[edited]?.value).toBe('Mine'),
  );
  return { edited, other };
}

describe('a bulk decision skips an edited conflict (#5283)', () => {
  it.each([
    ['ours', 'rejected'],
    ['theirs', 'accepted'],
  ] as const)(
    'All %s keeps the edit and decides the other conflict',
    async (side, state) => {
      const { project, proposal } = twoConflicts();
      const h = await openReviewHarness({ project, proposals: [proposal] });
      expect(h.review.open('P1').ok).toBe(true);
      renderInEditor(h, <ReviewBar onExit={() => {}} />);
      const { edited, other } = await editFirst(h);
      const before = h.review.derived.counts.value.edited;
      act(() =>
        (
          document.querySelector(`[data-merge-all="${side}"]`) as HTMLButtonElement
        ).click(),
      );
      await waitFor(() =>
        expect(h.review.derived.proposal.value?.decisions[other]?.state).toBe(state),
      );
      const d = h.review.derived.proposal.value?.decisions ?? {};
      expect(d[edited]).toMatchObject({ state: 'accepted', value: 'Mine' });
      expect(h.review.derived.counts.value.edited).toBe(before);
    },
  );

  it.each([
    ['Ours', 'rejected'],
    ['Theirs', 'accepted'],
  ] as const)(
    'the header %s keeps the edit and decides the other conflict',
    async (label, state) => {
      const { project, proposal } = twoConflicts();
      const h = await openReviewHarness({ project, proposals: [proposal] });
      expect(h.review.open('P1').ok).toBe(true);
      renderInEditor(h, <ReviewHeader target={{ level: 'proposal', id: null }} />);
      const { edited, other } = await editFirst(h);
      const side = document.querySelector('.review-header-actions [data-merge-side]');
      const button = [...(side?.querySelectorAll('button') ?? [])].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;
      act(() => button.click());
      await waitFor(() =>
        expect(h.review.derived.proposal.value?.decisions[other]?.state).toBe(state),
      );
      const d = h.review.derived.proposal.value?.decisions ?? {};
      expect(d[edited]).toMatchObject({ state: 'accepted', value: 'Mine' });
    },
  );

  it('picking a side on the edited conflict alone still drops the edit', async () => {
    const { project, proposal } = twoConflicts();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    const { edited } = await editFirst(h);
    await h.review.decide({ level: 'change', id: edited }, 'accepted');
    await waitFor(() =>
      expect(h.review.derived.proposal.value?.decisions[edited]?.value).toBeUndefined(),
    );
    expect(h.review.derived.counts.value.edited).toBe(0);
  });
});

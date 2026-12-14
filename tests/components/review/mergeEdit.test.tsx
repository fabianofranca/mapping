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
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { sampleProject } from '../../model/fixtures';
import {
  openReviewHarness,
  renderInEditor,
  rv3OpenField,
  showReviewPanel,
} from './reviewHarness';

// "Editar" of a merge conflict (stage #5229, RV7, D8): the field becomes its editor prefilled with Ours, Base,
// Ours and Theirs stay visible above it, the edit is a decision with its own `value` (formatVersion 21), carries
// an "Edited" badge and counts as resolved ("edited" in the bar).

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
  it('opens the editor prefilled with Ours, with Base/Ours/Theirs above, and saves the value', async () => {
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
    expect(editor.textContent).toContain('Ours M1');
    expect(editor.textContent).toContain('Theirs M1');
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

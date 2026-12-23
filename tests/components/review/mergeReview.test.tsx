import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { act, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROPOSAL_MERGE_FORMAT_VERSION,
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  replaceContainer,
  setMarkingRect,
  type Project,
  type Proposal,
} from '../../../src/model';
import {
  hideToolWindow,
  isToolWindowAvailable,
  leaveBottomReview,
  leaveChangesReviewLayout,
  openToolWindows,
  openWindowOf,
  showToolWindow,
} from '../../../src/store/toolWindows';
import { openReviewIn } from '../../../src/ui/review/useReviewCommands';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import { useReviewSync } from '../../../src/app/useReviewSync';
import { EditorPanel } from '../../../src/app/EditorPanel';
import type { EditorDialogs } from '../../../src/app/useEditorDialogs';
import { EditorContext } from '../../../src/ui/EditorContext';
import { ImageCompare } from '../../../src/ui/review/ImageCompare';
import {
  ReviewCanvasControls,
  ReviewLegend,
} from '../../../src/ui/review/ReviewCanvasControls';
import { isMergeProposal } from '../../../src/ui/review/mergeText';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import { richScenario } from '../../store/proposalHarness';
import {
  PanelWithShortcuts,
  firstImport,
  openReviewHarness,
  renderInEditor,
  rv3OpenField,
  showReviewPanel,
} from './reviewHarness';

// The review of a merge proposal speaks of Ours and Theirs (stage #3231, MR4, decisions 15 to 20 and
// 25): the views, Take theirs / Keep ours, the value labels, the "Not in …" notices and the level
// hint. An ordinary proposal keeps Before / After. pt-BR kept in the locale checks: the owner's
// decision P3 words (Nosso / Deles, Usar o deles / Manter o nosso).

const panelProps = () => ({
  busy: false,
  dialogs: {} as EditorDialogs,
  onReplace: () => {},
  onGoToAnnotation: () => {},
});

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

/** Any proposal as a merge proposal (the format the driver writes). */
function asMerge(p: Proposal): Proposal {
  return {
    ...p,
    formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
    origin: 'git merge',
    merge: { kept: [] },
  };
}

/** Ours and theirs rename M1 differently: one conflict, the merged project is ours. */
function mergeScenario(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const result = mergeProjects(
    base,
    renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M4', 'Ours M4'),
    renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M4', 'Theirs M4'),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

const labelsOf = (group: HTMLElement) =>
  [...group.querySelectorAll('button')].map((el) => el.textContent?.trim());

async function mountToggle(proposal: Proposal, project?: Project) {
  const h = await openReviewHarness({ project, proposals: [proposal] });
  expect(h.review.open('P1').ok).toBe(true);
  render(
    <EditorContext.Provider value={h.context}>
      <ReviewCanvasControls />
      <PanelWithShortcuts />
    </EditorContext.Provider>,
  );
  return h;
}

describe('the views', () => {
  it('a merge proposal reads Both / Ours / Theirs; the P key still toggles', async () => {
    const { project, proposal } = mergeScenario();
    const h = await mountToggle(proposal, project);
    const group = screen.getByRole('group', { name: 'Canvas view' });
    expect(labelsOf(group)).toEqual(['Both', 'Ours', 'Theirs']);
    act(() => {
      fireEvent.keyDown(document.body, { key: 'p' });
    });
    expect(h.review.view.value).toBe('before');
  });

  it('the legend of a merge review names Both / Ours / Theirs in its views line', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    act(() => {
      h.ui.reviewLegend.value = true;
    });
    render(
      <EditorContext.Provider value={h.context}>
        <ReviewLegend />
      </EditorContext.Provider>,
    );
    const notes = [...document.querySelectorAll('.review-legend p.muted')].map(
      (p) => p.textContent,
    );
    expect(notes[0]).toBe(
      'Marks show only in Both; Ours and Theirs show the project without them.',
    );
  });

  it('pt-BR: Ambos / Nosso / Deles', async () => {
    locale.value = 'pt-BR';
    const { project, proposal } = mergeScenario();
    await mountToggle(proposal, project);
    const group = screen.getByRole('group', { name: t('review.view.label') });
    expect(labelsOf(group)).toEqual(['Ambos', 'Nosso', 'Deles']);
  });

  it('an ordinary proposal still reads Both / Before / After', async () => {
    const { proposal } = richScenario();
    await mountToggle(proposal);
    const group = screen.getByRole('group', { name: 'Canvas view' });
    expect(labelsOf(group)).toEqual(['Both', 'Before', 'After']);
  });

  it('isMergeProposal is the one test: `merge` set', () => {
    expect(isMergeProposal(mergeScenario().proposal)).toBe(true);
    expect(isMergeProposal(richScenario().proposal)).toBe(false);
    expect(isMergeProposal(null)).toBe(false);
  });
});

describe('the decision of a conflicting field', () => {
  async function openName() {
    const { project, proposal } = mergeScenario();
    const h = await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'item', id: 'M1' },
    );
    return { h, pop: rv3OpenField() };
  }

  // The per-field control of a merge is the list of options (stage #5731, decision 74, `mergeOptions.test.tsx`), not
  // accept/reject and with no struck "Before".
  it('a conflicting field of a merge lists the values and has no accept/reject buttons', async () => {
    const { pop } = await openName();
    expect(pop.querySelector('.field-change-before')).toBeNull();
    expect(within(pop).getByRole('radiogroup', { name: 'Name' })).toBeTruthy();
    expect(within(pop).queryByRole('button', { name: /: Name$/ })).toBeNull();
    expect(pop.textContent).not.toContain('Overwrite');
    expect(pop.textContent).not.toContain('Keep current');
  });

  it('pt-BR: the list of a merge field says "Base" and no "Antes"', async () => {
    locale.value = 'pt-BR';
    const { pop } = await openName();
    expect(pop.textContent).toContain('Base: ');
    expect(pop.textContent).not.toContain(t('review.fieldChange.before'));
    expect(pop.querySelector('del')).toBeNull();
  });
});

describe('the item preview and the image comparison', () => {
  it('ImageCompare of a merge says Ours / Theirs', () => {
    render(
      <ImageCompare
        before={undefined}
        after={undefined}
        beforeName="a.png"
        afterName="b.png"
        merge
      />,
    );
    expect(screen.getByText('Ours: a.png · Theirs: b.png')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Theirs: b.png' })).toBeTruthy();
  });

  it('a container change of a merge proposal compares Ours and Theirs', async () => {
    const before = sampleProject();
    const after = replaceContainer(before, 'I2', {
      file: 'images/front-2.jpg',
      width: 2000,
      height: 2000,
    });
    await showReviewPanel(
      { project: before, proposals: [asMerge(propose(before, after))] },
      { level: 'image', id: 'I2' },
      { form: false },
    );
    const summary = document.querySelector('.review-preview-compare') as HTMLElement;
    expect(summary.querySelector('.image-compare')).not.toBeNull();
    expect(summary.textContent).toContain('Ours');
    expect(summary.textContent).toContain('Theirs');
    expect(summary.textContent).not.toContain('Before');
  });

  it('the thumbnails of a marking say Ours / Theirs', async () => {
    const base = sampleProject();
    const after = setMarkingRect(base, 'M1', {
      x: 1100,
      y: 1000,
      width: 1000,
      height: 1000,
    });
    await showReviewPanel(
      { project: base, proposals: [asMerge(propose(base, after))] },
      { level: 'item', id: 'M1' },
      { form: false },
    );
    // One side at a time (D6): Ours / Theirs, Theirs by default (D25), no Before / After.
    const preview = within(document.querySelector<HTMLElement>('.review-preview')!);
    expect(preview.getByRole('button', { name: 'Ours' })).toBeTruthy();
    expect(
      preview.getByRole('button', { name: 'Theirs' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('img', { name: /^Theirs: / })).toBeTruthy();
    expect(document.body.textContent ?? '').not.toMatch(/\bBefore\b|\bAfter\b/);
  });
});

describe('the "Not in …" notices', () => {
  it('an item theirs creates says "Not in Ours" with a "See Theirs" button', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({
      project: base,
      proposals: [asMerge(proposal)],
    });
    expect(h.review.open('P1').ok).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    render(
      <EditorContext.Provider value={h.context}>
        <PanelWithShortcuts />
      </EditorContext.Provider>,
    );
    act(() => h.review.setView('before'));
    expect(screen.getByText(/^Not in Ours\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See Theirs' }));
    expect(h.review.view.value).toBe('after');
  });
});

describe('the level hint', () => {
  it('is the merge variant on a merge proposal and the ordinary one otherwise', async () => {
    const { project, proposal } = mergeScenario();
    await showReviewPanel(
      { project, proposals: [proposal] },
      { level: 'proposal', id: null },
    );
    const hint = document.querySelector('.review-header')?.textContent ?? '';
    expect(hint).toContain('takes theirs');
    cleanup();
    const ordinary = richScenario().proposal;
    await showReviewPanel({ proposals: [ordinary] }, { level: 'proposal', id: null });
    const plain = document.querySelector('.review-header')?.textContent ?? '';
    expect(plain).toContain('accepting overwrites the current value');
  });
});

describe('what a review opens (#5731, decision 35)', () => {
  beforeEach(() => {
    hideToolWindow('proposals');
    hideToolWindow('details');
  });

  it('a merge review opens Details and Changes, and no Proposals', async () => {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    renderInEditor(h, <EditorPanel {...panelProps()} />);
    act(() => {
      expect(openReviewIn(h.context, 'P1')).toBe(true);
    });
    expect(openToolWindows.value.has('details')).toBe(true);
    expect(openToolWindows.value.has('changes')).toBe(true);
    expect(openToolWindows.value.has('proposals')).toBe(false);
  });

  it('an agent proposal still opens Proposals', async () => {
    const h = await openReviewHarness({ proposals: [richScenario('P1').proposal] });
    act(() => {
      expect(openReviewIn(h.context, 'P1')).toBe(true);
    });
    expect(openToolWindows.value.has('proposals')).toBe(true);
  });
});

describe('giving the bottom panel back with Details closed (#5731, decision 33)', () => {
  // The memory is module state: the tests above unmount the panel with a merge still open.
  beforeEach(() => {
    leaveBottomReview();
    leaveChangesReviewLayout();
  });

  function Sync() {
    useReviewSync();
    return null;
  }

  async function reviewing() {
    const { project, proposal } = mergeScenario();
    const h = await openReviewHarness({ project, proposals: [proposal] });
    showToolWindow('comments');
    const sync = renderInEditor(h, <Sync />, { form: false });
    const panel = renderInEditor(h, <EditorPanel {...panelProps()} />, { form: false });
    act(() => {
      expect(h.review.open('P1').ok).toBe(true);
    });
    await waitFor(() => expect(openWindowOf('bottom')).toBeNull());
    // Details closed: its panel is no longer there to notice the end of the review.
    panel.unmount();
    return { h, sync };
  }

  it('the review closing restores it', async () => {
    const { h } = await reviewing();
    act(() => {
      h.review.close();
    });
    expect(openWindowOf('bottom')).toBe('comments');
    expect(isToolWindowAvailable('changes')).toBe(false);
  });

  it('the project closing restores it', async () => {
    const { sync } = await reviewing();
    sync.unmount();
    await waitFor(() => expect(openWindowOf('bottom')).toBe('comments'));
    expect(isToolWindowAvailable('changes')).toBe(false);
  });
});

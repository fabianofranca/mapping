import { act, cleanup, fireEvent } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  createMarking,
  mergeProjects,
  buildMergeProposal,
  removeMarking,
  renameAnnotation,
  renameMarking,
  replaceContainer,
  setMarkingLocked,
  setMarkingRect,
  type Project,
  type Proposal,
  type ReviewTarget,
} from '../../../src/model';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import { StatusBar } from '../../../src/ui/StatusBar';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { CompareDialog, ReviewLegend } from '../../../src/ui/review/ReviewCanvasControls';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import {
  openReviewHarness,
  PanelWithShortcuts,
  renderInEditor,
  type ReviewHarness,
} from './reviewHarness';

// The surfaces of a merge that only some conflicts reach (stage #5731, the integration sweep): a removed or created
// item, a swapped image, a replacement pair, a locked item, the legend.
// pt-BR kept: the locale test checks the pt-BR text of the same surfaces.

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  localStorage.clear();
});
afterEach(cleanup);

const FORBIDDEN = {
  'en-US': /accept|reject|undecided/i,
  'pt-BR': /aceit|rejeit|sem decisão/i,
} as const;

function expectClean(where: string) {
  const parts = [document.body.textContent ?? ''];
  for (const el of document.body.querySelectorAll('[aria-label], [title]')) {
    parts.push(el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '');
  }
  const bad = parts
    .join('\n')
    .replaceAll(t('annotation.ownerHelp'), '')
    .split('\n')
    .filter((line) => FORBIDDEN[locale.value].test(line));
  expect(bad, where).toEqual([]);
}

/** The proposal from `base` to `theirs` as a merge one, opened over `ours`. */
function asMerge(base: Project, theirs: Project): Proposal {
  const marker = mergeProjects(
    base,
    renameMarking(base, 'M1', 'a'),
    renameMarking(base, 'M1', 'b'),
  );
  if ('refused' in marker) throw new Error('merge refused');
  const { merge } = buildMergeProposal(marker, {
    id: 'P1',
    createdAt: '2026-11-29T12:00:00.000Z',
  });
  return { ...propose(base, theirs), formatVersion: 16, merge };
}

/** A removed item, a created one, a swapped image and a changed annotation, each in conflict. */
function conflictsScenario() {
  const base = sampleProject();
  const swap = (file: string) =>
    replaceContainer(
      base,
      'I1',
      { file, width: 1000, height: 1000 },
      { confirmAspectChange: true },
    );
  let theirs = renameAnnotation(swap('images/theirs.webp'), 'A4', 'theirs');
  theirs = removeMarking(theirs, 'M2');
  theirs = createMarking(theirs, {
    id: 'M9',
    containerId: 'I2',
    rect: { x: 5, y: 5, width: 50, height: 50 },
    name: 'New',
  });
  theirs = addAnnotation(theirs, { id: 'A9', markingId: 'M4', layerId: 'L1' });
  let ours = renameAnnotation(swap('images/ours.webp'), 'A4', 'ours');
  ours = renameMarking(ours, 'M2', 'ours');
  ours = createMarking(ours, {
    id: 'M9',
    containerId: 'I2',
    rect: { x: 9, y: 9, width: 50, height: 50 },
    name: 'Mine',
  });
  ours = addAnnotation(ours, { id: 'A9', markingId: 'M4', layerId: 'L2' });
  ours = setMarkingLocked(ours, 'M4', true);
  theirs = setMarkingRect(theirs, 'M4', { x: 1, y: 1, width: 100, height: 100 });
  return { project: ours, proposal: asMerge(base, theirs) };
}

/** `M2` is removed and `Promo` created inside its area: a replacement pair. */
function pairScenario() {
  const base = sampleProject();
  const rect = base.markings.find((m) => m.id === 'M2')?.rect;
  if (!rect) throw new Error('no M2');
  const theirs = createMarking(removeMarking(base, 'M2'), {
    id: 'Promo',
    containerId: 'I1',
    rect: { ...rect, width: rect.width - 2 },
    name: 'Promo',
  });
  const ours = setMarkingLocked(renameMarking(base, 'M2', 'ours'), 'M2', true);
  return { project: ours, proposal: asMerge(base, theirs) };
}

async function open(options: { project: Project; proposal: Proposal }) {
  const h = await openReviewHarness({
    project: options.project,
    proposals: [options.proposal],
  });
  expect(h.review.open('P1').ok).toBe(true);
  renderInEditor(
    h,
    <>
      <StatusBar />
      <PanelWithShortcuts />
      <ReviewLegend />
      <CompareDialog />
    </>,
    { form: false },
  );
  act(() => {
    h.ui.reviewLegend.value = true;
  });
  return h;
}

/** Opens the form, the fields and every change popover of the item shown. */
function openEverything(where: string) {
  const buttons = () =>
    document.querySelectorAll<HTMLButtonElement>(
      '.review-show-fields[aria-expanded="false"], .review-panel [aria-expanded="false"]',
    );
  for (const button of buttons()) act(() => void fireEvent.click(button));
  expectClean(`${where}, open`);
  for (const mark of document.querySelectorAll<HTMLElement>('.change-mark')) {
    act(() => void fireEvent.click(mark));
    expectClean(`${where}, popover of ${mark.getAttribute('aria-label')}`);
    act(() => void fireEvent.keyDown(document.activeElement ?? mark, { key: 'Escape' }));
  }
}

async function walk(h: ReviewHarness, state: 'accepted' | 'rejected' | null) {
  await act(async () => {
    await h.review.decide({ level: 'proposal', id: null }, state);
  });
  const tree = h.review.derived.tree.value;
  const targets: ReviewTarget[] = [...(tree?.nodes.values() ?? [])].map((n) => ({
    level: n.level,
    id: n.id,
  }));
  for (const target of targets) {
    act(() => h.review.select(target));
    openEverything(`${state} ${target.level} ${target.id}`);
  }
  const image = h.review.derived.proposal.value?.changes.find(
    (c) => c.entity === 'image' && c.kind === 'update',
  );
  if (image) {
    act(() => {
      h.ui.compareImage.value = image.entityId;
    });
    expectClean(`${state} compare`);
    act(() => {
      h.ui.compareImage.value = null;
    });
  }
}

describe.each(['en-US', 'pt-BR'] as const)('the rest of a merge in %s', (lang) => {
  beforeEach(() => {
    locale.value = lang;
  });

  it('says ours and theirs on a replacement pair decided side by side', async () => {
    const h = await open(pairScenario());
    const [pair] = h.review.derived.replacements.value.pairs;
    if (!pair) throw new Error('no replacement pair');
    for (const id of pair.changeIds) {
      const change = h.review.derived.proposal.value?.changes.find((c) => c.id === id);
      const removal = change?.entityId === pair.removed;
      await act(async () => {
        await h.review.decide({ level: 'change', id }, removal ? 'rejected' : 'accepted');
      });
    }
    act(() => h.review.select({ level: 'item', id: pair.created }));
    expect(document.querySelector('.review-replacement-warning')).not.toBeNull();
    expectClean('separate pair');
  });

  it('says it is applying the choices on Exit', async () => {
    const h = await open(pairScenario());
    renderInEditor(h, <ReviewBar onExit={() => {}} />, { form: false });
    await act(async () => {
      await h.review.decide({ level: 'proposal', id: null }, 'accepted');
    });
    // The write of `proposal.json` never answers: the review stays in the middle of the apply.
    const write = vi
      .spyOn(h.storage, 'writeProposal')
      .mockImplementation(() => new Promise(() => undefined));
    await act(async () => {
      void h.review.apply();
      await vi.waitFor(() => expect(write).toHaveBeenCalled());
    });
    expect(document.body.querySelector(`[title="${t('review.applying')}"]`)).toBeNull();
    expect(
      document.body.querySelector(`[title="${t('review.merge.applying')}"]`),
    ).not.toBeNull();
  });

  it.each([conflictsScenario, pairScenario])('%o says ours and theirs', async (make) => {
    const h = await open(make());
    for (const state of [null, 'rejected', 'accepted'] as const) await walk(h, state);
  });
});

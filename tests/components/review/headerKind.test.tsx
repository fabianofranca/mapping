import { act, cleanup, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  createMarking,
  entryCount,
  PROPOSAL_MERGE_FORMAT_VERSION,
  renameContainer,
  replaceContainer,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { sampleProject } from '../../model/fixtures';
import { propose } from '../../model/proposalFixtures';
import {
  openReviewHarness,
  PanelWithShortcuts,
  renderInEditor,
  showReviewPanel,
} from './reviewHarness';

// Bug 4.1: the container header said "Image changed" even when the proposal does not
// replace the image (file or dimensions).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

describe('ReviewHeader › container label', () => {
  it('a proposal that only renames the container does not say "Image changed"', async () => {
    const base = sampleProject();
    const proposal = propose(base, renameContainer(base, 'I2', 'New front'));
    await showReviewPanel(
      { project: base, proposals: [proposal] },
      { level: 'image', id: 'I2' },
    );
    const header = screen.getByRole('region', { name: 'Decision' });
    expect(within(header).queryByText('Image changed')).toBeNull();
    expect(within(header).getByText('Container changed')).toBeTruthy();
  });

  it('a proposal that replaces the file still says "Image changed"', async () => {
    const base = sampleProject();
    const after = replaceContainer(base, 'I2', {
      file: 'images/front-2.jpg',
      width: 2000,
      height: 2000,
    });
    await showReviewPanel(
      { project: base, proposals: [propose(base, after)] },
      { level: 'image', id: 'I2' },
    );
    const header = screen.getByRole('region', { name: 'Decision' });
    expect(within(header).getByText('Image changed')).toBeTruthy();
  });
});

// Stage #5229, RV1 (D1, D16): the proposal-level header is named by where the review came from;
// only an agent proposal says "Proposal".
describe('ReviewHeader › one title per review origin', () => {
  const titleOf = async (id: string, extra: Record<string, unknown> = {}) => {
    const base = sampleProject();
    const proposal = {
      ...propose(base, renameContainer(base, 'I2', 'New front'), { id }),
      ...extra,
    };
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open(id).ok).toBe(true);
    act(() => h.review.select({ level: 'proposal', id }));
    renderInEditor(h, <PanelWithShortcuts />);
    const header = screen.getByRole('region', { name: 'Decision' });
    return header.querySelector('.review-header-state b')?.textContent ?? '';
  };

  it('an agent proposal says Proposal', async () => {
    expect(await titleOf('P1')).toBe('Proposal');
  });

  it('a History comparison says Commit <hash> · N changes', async () => {
    expect(await titleOf('history-abc1234-def5678')).toMatch(
      /^Commit def5678 · \d+ changes?$/,
    );
  });

  it('a restore says Restore version <hash>', async () => {
    expect(await titleOf('restore-abc1234')).toBe('Restore version abc1234');
  });

  it('a merge does not say Proposal', async () => {
    const title = await titleOf('P1', {
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
      origin: 'git merge',
      merge: { kept: [] },
    });
    expect(title).not.toBe('Proposal');
  });
});

// Stage #5229, CL1 (4.3, D21): the History header counts entries, like the Changes window.
describe('ReviewHeader › History counts entries', () => {
  it('a new item with its annotation is one entry: "Commit <hash> · 1 change"', async () => {
    const base = sampleProject();
    let after = createMarking(base, {
      id: 'M9',
      containerId: 'I1',
      rect: { x: 10, y: 10, width: 100, height: 50 },
      name: 'Button',
    });
    after = addAnnotation(after, { id: 'A9', markingId: 'M9', layerId: 'L1' });
    const proposal = propose(base, after, { id: 'history-abc1234-def5678' });
    expect(proposal.changes.length).toBeGreaterThan(1);
    expect(entryCount(proposal)).toBe(1);
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open(proposal.id).ok).toBe(true);
    act(() => h.review.select({ level: 'proposal', id: null }));
    renderInEditor(h, <PanelWithShortcuts />);
    const header = screen.getByRole('region', { name: 'Decision' });
    expect(header.querySelector('.review-header-state b')?.textContent).toBe(
      'Commit def5678 · 1 change',
    );
  });
});

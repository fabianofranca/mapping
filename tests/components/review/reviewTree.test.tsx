import { act, cleanup, screen } from '@testing-library/preact';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { EditorScreen } from '../../../src/app/Editor';
import {
  addContainer,
  createMarking,
  removeContainer,
  removeMarking,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { selectedItems } from '../../../src/store/ui';
import { showToolWindow } from '../../../src/store/toolWindows';
import { TreeWindow } from '../../../src/ui/TreeWindow';
import { installFakeCanvas } from '../../canvas/harness';
import { AT, propose } from '../../model/proposalFixtures';
import { openReviewHarness, renderInEditor } from './reviewHarness';
import { projectWithLayer } from '../../support/projectWithLayer';

// Finding 12 of the 2026-10-11 report: in the review of a new import (project without
// images with a proposal that creates images and markings), the Tree said "No images
// yet." and the canvas empty state appeared over the proposed images, because both read
// the current project and not the preview ("how it would look") of the Proposed view.

beforeAll(() => {
  installFakeCanvas();
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
  showToolWindow('tree');
});
afterEach(cleanup);
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Freshly created project (no images) and the proposal that creates the first image with one item. */
function firstImport() {
  const base = projectWithLayer({
    name: 'Import',
    now: AT,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
  });
  let after = addContainer(base, {
    id: 'I1',
    file: 'images/cadastro.webp',
    width: 800,
    height: 600,
  });
  after = createMarking(after, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 200, height: 100 },
    name: 'Form',
  });
  return { base, proposal: propose(base, after, { id: 'P1', title: 'Import' }) };
}

const TREE_EMPTY = 'No images yet.';
// The editor opens in View, so the empty canvas says to choose Edit.
const CANVAS_EMPTY = 'No images yet. Choose Edit to add photos.';

describe('review of a new import', () => {
  it('the Tree reads the preview in the Proposed view (created images and items) and the current one in the Current view', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    expect(h.review.view.value).toBe('both');
    const onSelect = vi.fn();
    renderInEditor(h, <TreeWindow onSelect={onSelect} />);
    expect(screen.queryByText(TREE_EMPTY)).toBeNull();
    expect(screen.getByRole('button', { name: /^images\/cadastro\.webp/ })).toBeTruthy();
    const item = screen.getByRole('button', { name: /^Form/ });
    item.click();
    expect(onSelect).toHaveBeenCalledWith({ kind: 'marking', id: 'M1' });

    // In the Current view, the project as it is: still without images.
    act(() => h.review.setView('before'));
    expect(screen.getByText(TREE_EMPTY)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Form/ })).toBeNull();

    // Outside the review, the current project.
    act(() => {
      h.review.close();
    });
    expect(screen.getByText(TREE_EMPTY)).toBeTruthy();
  });

  it('the canvas empty state does not appear over the proposed images', async () => {
    const { base, proposal } = firstImport();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    const { container } = renderInEditor(h, <EditorScreen />);
    expect(screen.queryByText(CANVAS_EMPTY)).toBeNull();
    expect(container.querySelector('.canvas-empty')).toBeNull();

    act(() => h.review.setView('before'));
    expect(screen.getByText(CANVAS_EMPTY)).toBeTruthy();

    act(() => {
      h.review.close();
    });
    expect(screen.getByText(CANVAS_EMPTY)).toBeTruthy();
    expect(container.querySelector('.canvas-empty')).toBeTruthy();
  });
});

// Stage #3206, RV4 (decision 7): in Both the Tree lists the removed markings and containers struck, in
// their place; Before lists them as ordinary rows (the committed project) and After does not list them.

/** A screen with a "Hero card" that has a "Badge" inside, and a second screen; the proposal removes them. */
function removals() {
  let base = projectWithLayer({
    name: 'Removals',
    now: AT,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
  });
  base = addContainer(base, {
    id: 'I1',
    file: 'images/home.webp',
    width: 390,
    height: 844,
  });
  base = addContainer(base, {
    id: 'I2',
    file: 'images/other.webp',
    width: 390,
    height: 844,
  });
  base = createMarking(base, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 16, y: 88, width: 358, height: 300 },
    name: 'Hero card',
  });
  base = createMarking(base, {
    id: 'M2',
    containerId: 'I1',
    rect: { x: 40, y: 100, width: 100, height: 40 },
    name: 'Badge',
  });
  base = createMarking(base, {
    id: 'M3',
    containerId: 'I1',
    rect: { x: 16, y: 500, width: 100, height: 40 },
    name: 'Footer',
  });
  const marking = removeMarking(base, 'M1');
  return {
    base,
    marking: propose(base, marking, { id: 'P1', title: 'Remove' }),
    container: propose(base, removeContainer(base, 'I2'), { id: 'P1', title: 'Remove' }),
  };
}

describe('review Tree: what leaves (stage #3206, RV4)', () => {
  it('Both lists the removed marking and its descendant struck, in their place; selecting a row selects it', async () => {
    const { base, marking } = removals();
    const h = await openReviewHarness({ project: base, proposals: [marking] });
    expect(h.review.open('P1').ok).toBe(true);
    expect(h.review.view.value).toBe('both');
    const onSelect = vi.fn();
    const { container } = renderInEditor(h, <TreeWindow onSelect={onSelect} />);
    const rows = Array.from(container.querySelectorAll('.tree-row-removed'));
    expect(rows.map((r) => r.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Hero card')]),
    );
    // The accessible name says it is removed by the proposal.
    const hero = screen.getByRole('button', {
      name: 'Hero card, removed by the proposal',
    });
    expect(hero.closest('.tree-row-removed')).not.toBeNull();
    // The kept marking is an ordinary row.
    expect(
      screen.getByRole('button', { name: /^Footer/ }).closest('.tree-row-removed'),
    ).toBeNull();
    hero.click();
    expect(onSelect).toHaveBeenCalledWith({ kind: 'marking', id: 'M1' });
  });

  it('a Shift+click on a removed row selects it alone and does not group it', async () => {
    const { base, marking } = removals();
    const h = await openReviewHarness({ project: base, proposals: [marking] });
    expect(h.review.open('P1').ok).toBe(true);
    const onSelect = vi.fn();
    renderInEditor(h, <TreeWindow onSelect={onSelect} />);
    const hero = screen.getByRole('button', {
      name: 'Hero card, removed by the proposal',
    });
    act(() => {
      hero.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    });
    expect(onSelect).toHaveBeenCalledWith({ kind: 'marking', id: 'M1' });
    expect(selectedItems(h.ui)).toEqual([]);
  });

  it('Before lists it as an ordinary row; After does not list it', async () => {
    const { base, marking } = removals();
    const h = await openReviewHarness({ project: base, proposals: [marking] });
    expect(h.review.open('P1').ok).toBe(true);
    const { container } = renderInEditor(h, <TreeWindow onSelect={vi.fn()} />);
    act(() => h.review.setView('before'));
    expect(screen.getByRole('button', { name: /^Hero card/ })).toBeTruthy();
    expect(container.querySelector('.tree-row-removed')).toBeNull();
    act(() => h.review.setView('after'));
    expect(screen.queryByRole('button', { name: /^Hero card/ })).toBeNull();
    expect(container.querySelector('.tree-row-removed')).toBeNull();
  });

  it('a rejected removal is an ordinary row in Both', async () => {
    const { base, marking } = removals();
    const h = await openReviewHarness({ project: base, proposals: [marking] });
    expect(h.review.open('P1').ok).toBe(true);
    await act(async () => {
      await h.review.decide({ level: 'item', id: 'M1' }, 'rejected');
    });
    const { container } = renderInEditor(h, <TreeWindow onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Hero card/ })).toBeTruthy();
    expect(container.querySelector('.tree-row-removed')).toBeNull();
  });

  it('a removed container is a struck row at the end of the containers', async () => {
    const { base, container: proposal } = removals();
    const h = await openReviewHarness({ project: base, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    const onSelect = vi.fn();
    const { container } = renderInEditor(h, <TreeWindow onSelect={onSelect} />);
    const removed = container.querySelectorAll('.tree-row-removed');
    expect(removed).toHaveLength(1);
    const button = screen.getByRole('button', {
      name: 'images/other.webp, removed by the proposal',
    });
    // It is the last top-level container.
    const images = Array.from(container.querySelectorAll('.tree-image'));
    expect(images[images.length - 1]).toBe(button);
    button.click();
    expect(onSelect).toHaveBeenCalledWith({ kind: 'image', id: 'I2' });
  });
});

import { cleanup, render, screen } from '@testing-library/preact';
import { buildMergeProposal, mergeProjects, renameMarking } from '../../../src/model';
import { ChangesWindow } from '../../../src/ui/history/ChangesWindow';
import { MergeSide } from '../../../src/ui/review/MergeSide';
import { sampleProject } from '../../model/fixtures';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../../src/store/settings';
import { ReviewLevels } from '../../../src/ui/review/ReviewLevels';
import { NEW_IMAGE_PATH, richScenario } from '../../store/proposalHarness';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// Review shortcuts footer: in a narrow window (up to BREAKPOINTS.compact) shows only
// Accept, Reject and Next pending; above that, all six.

/** `matchMedia` that matches `max-width` queries only when `narrow` is true. */
function stubMatchMedia(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: /max-width/.test(query) ? narrow : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderMergeSide() {
  render(<MergeSide value={null} name="Name" onDecide={() => {}} onEdit={() => {}} />);
}

async function renderLevels() {
  const { proposal } = richScenario();
  const h = await openReviewHarness({
    proposals: [proposal],
    files: { [NEW_IMAGE_PATH]: 'image' },
  });
  expect(h.review.open('P1').ok).toBe(true);
  renderInEditor(h, <ReviewLevels />);
  return screen.getByLabelText('Review shortcuts');
}

describe('review shortcuts footer', () => {
  it('in a narrow window shows only the three main shortcuts', async () => {
    stubMatchMedia(true);
    const footer = await renderLevels();
    expect(footer.querySelectorAll('span')).toHaveLength(3);
    expect(footer.className).toContain('review-footer-compact');
  });

  it('in a wide window shows all six shortcuts', async () => {
    stubMatchMedia(false);
    const footer = await renderLevels();
    expect(footer.querySelectorAll('span')).toHaveLength(6);
    expect(footer.className).not.toContain('review-footer-compact');
  });
});

/** A merge review with one conflict: ours and theirs rename M1 differently. */
async function renderMergeChanges() {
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
  const h = await openReviewHarness({ project: result.project, proposals: [proposal] });
  expect(h.review.open('P1').ok).toBe(true);
  renderInEditor(h, <ChangesWindow />);
}

const entries = (footer: Element) =>
  [...footer.querySelectorAll('span')].map((s) => [
    s.querySelector('kbd')?.textContent,
    s.textContent?.slice(s.querySelector('kbd')?.textContent?.length),
  ]);

// Stage #5731, decisions 13 and 55.
describe('the shortcut foot of Changes in a merge', () => {
  it.each([
    [
      'en-US',
      'Review shortcuts',
      [
        ['1', 'Ours'],
        ['2', 'Theirs'],
        ['N', 'Next with no choice'],
        ['C', 'Next conflict'],
        ['P', 'Switch Ours / Theirs on the canvas'],
        ['Ctrl+Enter', 'Conclude'],
      ],
    ],
    [
      'pt-BR',
      'Atalhos da revisão',
      [
        ['1', 'Nosso'],
        ['2', 'Deles'],
        ['N', 'Próximo sem escolha'],
        ['C', 'Próximo conflito'],
        ['P', 'Alternar Nosso / Deles no canvas'],
        ['Ctrl+Enter', 'Concluir'],
      ],
    ],
  ] as const)('has the six keys and their words in %s', async (language, name, keys) => {
    locale.value = language;
    stubMatchMedia(true); // a narrow window wraps the foot, it does not cut entries
    await renderMergeChanges();
    expect(entries(screen.getByLabelText(name))).toEqual(keys);
  });

  it('is below the list, not inside it', async () => {
    stubMatchMedia(false);
    await renderMergeChanges();
    const footer = screen.getByLabelText('Review shortcuts');
    expect(footer.parentElement?.className).toBe('changes-window');
    expect(footer.previousElementSibling?.getAttribute('role')).toBe('tree');
  });
});

// Decision 54.
describe('the side buttons', () => {
  it('carry their key in aria-keyshortcuts and in the tooltip', () => {
    renderMergeSide();
    for (const [name, key] of [
      ['Ours', '1'],
      ['Theirs', '2'],
    ] as const) {
      const button = screen.getByRole('button', { name });
      expect(button.getAttribute('aria-keyshortcuts')).toBe(key);
      expect(button.closest('.tooltip-host, span')?.textContent).toContain(key);
    }
    expect(
      screen.getByRole('button', { name: 'Edit' }).hasAttribute('aria-keyshortcuts'),
    ).toBe(false);
  });
});

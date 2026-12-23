import { act, cleanup, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeSpec } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { base13, oldNamesProposal, update14 } from '../../model/renamedProposalFixtures';
import { openReviewHarness, PanelWithShortcuts, renderInEditor } from './reviewHarness';

// A proposal that still says Card, reviewed at notes 14 (stage #5789, decisions 25 and 26).

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

// pt-BR kept: the test checks the pt-BR text of the old-name conflict sentence
const SENTENCES = {
  'en-US':
    'The field "card" is now "Type". Reject this change or ask the agent to redo it.',
  'pt-BR':
    'O campo "card" agora se chama "Type". Rejeite esta alteração ou peça ao agente para refazê-la.',
} as const;

async function review() {
  const base = base13();
  const project = update14(base);
  const spec = project.specializations[0]!;
  const h = await openReviewHarness({
    project,
    // The project's copy of the library, with its migrations.
    files: { [spec.file]: serializeSpec(spec.spec!) },
    proposals: [oldNamesProposal(base)],
  });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: 'M1' }));
  renderInEditor(
    h,
    <>
      <PanelWithShortcuts />
      <ReviewBar onExit={() => {}} />
    </>,
    { form: false },
  );
  return h;
}

const panelText = () => document.body.textContent ?? '';
const noteCount = (h: Awaited<ReturnType<typeof review>>) =>
  h.session.store.project.value!.annotations.length;

describe('an old name in a pending proposal', () => {
  it.each(['en-US', 'pt-BR'] as const)(
    'the item shows the conflict and the sentence (%s)',
    async (language) => {
      locale.value = language;
      const h = await review();
      const creation = h.review.derived.proposal.value!.changes.find(
        (c) => c.entityId === 'A1',
      )!;
      expect(h.review.derived.conflictIds.value.has(creation.id)).toBe(true);
      expect(panelText()).toContain(SENTENCES[language]);
    },
  );

  it('Apply accepted with it accepted applies nothing and says the same', async () => {
    const h = await review();
    const before = noteCount(h);
    await act(async () => {
      await h.review.decide({ level: 'item', id: 'M1' }, 'accepted');
    });
    expect(h.review.derived.validation.value?.ok).toBe(false);
    const issues = screen.getAllByRole('alert');
    expect(issues.some((n) => within(n).queryByText(SENTENCES['en-US']) !== null)).toBe(
      true,
    );
    expect(panelText().split(SENTENCES['en-US'])).toHaveLength(2);
    await act(async () => {
      await h.review.apply();
    });
    expect(noteCount(h)).toBe(before);
  });

  it('rejected, the rest applies', async () => {
    const h = await review();
    const before = noteCount(h);
    const changes = h.review.derived.proposal.value!.changes;
    await act(async () => {
      await h.review.decide({ level: 'proposal', id: null }, 'accepted');
      for (const id of h.review.derived.conflictIds.value) {
        await h.review.decide({ level: 'change', id }, 'rejected');
      }
    });
    expect(h.review.derived.validation.value?.ok).toBe(true);
    await act(async () => {
      await h.review.apply();
    });
    expect(noteCount(h)).toBe(before);
    const applied = Object.keys(h.review.derived.proposal.value!.applied);
    expect(applied.length).toBe(changes.length - h.review.derived.conflictIds.value.size);
  });
});

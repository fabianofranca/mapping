import { beforeEach, expect, it } from 'vitest';
import { fixtureProject, fixtureProposal } from '../../e2e/proposalFixture';
import { locale } from '../../../src/store/settings';
import { issueText } from '../../../src/ui/review/ReviewHeader';

beforeEach(() => {
  locale.value = 'en-US';
});

it('missing-image: readable text, without the internal code', () => {
  const current = fixtureProject();
  const names = { current, preview: null, proposal: fixtureProposal(current) };
  const text = issueText(names, {
    code: 'missing-image',
    id: 'M1',
    changeIds: [],
    related: [],
  });
  expect(text).toBe('Header depends on an image that is not in the project.');
});

it('an old name: the current label and what to do; in a merge review, only the first sentence', () => {
  const current = fixtureProject();
  const proposal = fixtureProposal(current);
  const issue = {
    code: 'field-mismatch' as const,
    id: 'A1',
    changeIds: [],
    related: [],
    renamed: {
      kind: 'type' as const,
      from: 'old',
      to: 'gone',
      specId: 'none',
      typeId: 'gone',
    },
  };
  const names = { current, preview: null, proposal };
  expect(issueText(names, issue)).toBe(
    'The type "old" is now "gone". Reject this change or ask the agent to redo it.',
  );
  const merge = { ...proposal, merge: { branch: 'x' } } as unknown as typeof proposal;
  expect(issueText({ ...names, proposal: merge }, issue)).toBe(
    'The type "old" is now "gone".',
  );
});

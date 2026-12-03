import { beforeEach, describe, expect, it } from 'vitest';
import type { ChangeCounts } from '../../src/store/gitHistory';
import { ptBR } from '../../src/i18n/pt-BR';
import { locale } from '../../src/store/settings';
import { commitSummary } from '../../src/ui/history/commitSummary';

// The row's summary text, from the counts by change type (stage #3219, GH4, decision 4).

const counts = (over: Partial<ChangeCounts>): ChangeCounts => ({
  created: 0,
  removed: 0,
  moved: 0,
  changed: 0,
  replaced: 0,
  ...over,
});

beforeEach(() => {
  locale.value = 'en-US';
});

describe('commitSummary', () => {
  it('lists the non-zero counts: created, changed, moved, replaced, removed', () => {
    expect(commitSummary(counts({ created: 2, changed: 1, removed: 1 }))).toBe(
      '2 created, 1 changed, 1 removed',
    );
    expect(commitSummary(counts({ moved: 3, replaced: 1 }))).toBe('3 moved, 1 replaced');
  });

  it('skips the zero counts', () => {
    expect(commitSummary(counts({ created: 1 }))).toBe('1 created');
    expect(commitSummary(counts({ changed: 1, removed: 1 }))).toBe(
      '1 changed, 1 removed',
    );
  });

  it('says there is nothing when every count is zero', () => {
    expect(commitSummary(counts({}))).toBe('No changes');
  });

  it('follows the interface language', () => {
    locale.value = 'pt-BR';
    const created = ptBR['history.summary.created'].replace('{count}', '2');
    const removed = ptBR['history.summary.removed'].replace('{count}', '1');
    expect(commitSummary(counts({ created: 2, removed: 1 }))).toBe(
      `${created}, ${removed}`,
    );
    expect(created).not.toBe('2 created');
  });
});

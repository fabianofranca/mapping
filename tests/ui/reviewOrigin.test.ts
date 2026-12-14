import { describe, expect, it } from 'vitest';
import { reviewOrigin } from '../../src/ui/review/reviewOrigin';
import { reviewKey } from '../../src/ui/review/mergeText';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { emptyProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';

// The origin of a review (stage #5229, D16): one helper decides it from the proposal.

const base = emptyProject();
const make = (id: string, extra: Record<string, unknown> = {}) => ({
  ...propose(base, base, { id }),
  ...extra,
});

describe('reviewOrigin', () => {
  it('reads each origin from its proposal', () => {
    expect(reviewOrigin(make('P1', { merge: { kept: [] } }))).toBe('merge');
    expect(reviewOrigin(make('history-abc1234-def5678'))).toBe('history');
    expect(reviewOrigin(make('history-empty-def5678'))).toBe('history');
    expect(reviewOrigin(make('history-working-working'))).toBe('history');
    expect(reviewOrigin(make('restore-abc1234'))).toBe('restore');
    expect(reviewOrigin(make('P1'))).toBe('agent');
    expect(reviewOrigin(make('restore-abc1234-2'))).toBe('restore');
  });

  it('is agent for no proposal', () => {
    expect(reviewOrigin(null)).toBe('agent');
    expect(reviewOrigin(undefined)).toBe('agent');
  });

  it('a merge marker wins over the id', () => {
    expect(reviewOrigin(make('history-abc1234-def5678', { merge: { kept: [] } }))).toBe(
      'merge',
    );
  });

  it('says Proposto only for an agent proposal (pt-BR)', () => {
    locale.value = 'pt-BR';
    expect(t(reviewKey('agent', 'pop.proposed'))).toBe('Proposto');
    expect(t(reviewKey('history', 'pop.proposed'))).toBe('Depois');
    expect(t(reviewKey('merge', 'pop.proposed'))).toBe('Deles');
    expect(t(reviewKey('restore', 'pop.proposed'))).toBe('Restaurado');
  });

  it('labels the sides per origin (D17)', () => {
    locale.value = 'pt-BR';
    const sides = (o: Parameters<typeof reviewKey>[0]) => [
      t(reviewKey(o, 'view.before')),
      t(reviewKey(o, 'view.after')),
    ];
    expect(sides('agent')).toEqual(['Antes', 'Depois']);
    expect(sides('history')).toEqual(['Antes', 'Depois']);
    expect(sides('merge')).toEqual(['Nosso', 'Deles']);
    expect(sides('restore')).toEqual(['Atual', 'Restaurado']);
    locale.value = 'en-US';
    expect(sides('merge')).toEqual(['Ours', 'Theirs']);
    expect(sides('restore')).toEqual(['Current', 'Restored']);
    locale.value = 'pt-BR';
  });
});

import { describe, expect, it } from 'vitest';
import { designRule, effectiveParams, libraryRules } from '../../../src/model';
import { specOf } from './designSupport';

// `libraryRules` and `effectiveParams` (stage #3585, decisions 6, 12 and 13): a library's own rules and
// its changes to the generic ones. The warnings of an unknown rule or parameter are `specWarnings`'s;
// here the entry that carries one is read the way `get_design_guidance` reads it.

const rulesOf = (rules: unknown[]) => libraryRules(specOf({ design: { rules } }));

describe('libraryRules: own rules', () => {
  it('is empty for a library without design', () => {
    expect(libraryRules(specOf())).toEqual({ own: [], changes: {} });
  });

  it('is empty for a design with no rules', () => {
    expect(libraryRules(specOf({ design: { spacing: { screenMargin: 16 } } }))).toEqual({
      own: [],
      changes: {},
    });
  });

  it('gives the own rules in file order, with the default severity', () => {
    const result = rulesOf([
      { id: 'lib.cards-gap', topic: 'spacing', text: 'Cards are 8 apart.' },
      {
        id: 'lib.dense',
        topic: 'layout',
        text: 'Rows are dense.',
        severity: 'must',
        why: 'People scan them.',
      },
    ]);
    expect(result.own).toEqual([
      {
        id: 'lib.cards-gap',
        topic: 'spacing',
        text: 'Cards are 8 apart.',
        severity: 'should',
      },
      {
        id: 'lib.dense',
        topic: 'layout',
        text: 'Rows are dense.',
        severity: 'must',
        why: 'People scan them.',
      },
    ]);
    expect(result.changes).toEqual({});
  });
});

describe('libraryRules: changes to generic rules', () => {
  it('gives off, with the reason', () => {
    const { changes } = rulesOf([
      {
        overrides: 'alignment.center-short-only',
        off: true,
        reason: 'Empty states center.',
      },
    ]);
    expect(changes).toEqual({
      'alignment.center-short-only': { reason: 'Empty states center.', off: true },
    });
  });

  it('gives params, with the reason', () => {
    const { changes } = rulesOf([
      {
        overrides: 'typography.max-sizes',
        params: { max: 5 },
        reason: 'A display size.',
      },
    ]);
    expect(changes).toEqual({
      'typography.max-sizes': { reason: 'A display size.', params: { max: 5 } },
    });
  });

  it('gives audited: false for check: false', () => {
    const { changes } = rulesOf([
      { overrides: 'spacing.proximity', check: false, reason: 'Checked by hand.' },
    ]);
    expect(changes).toEqual({
      'spacing.proximity': { reason: 'Checked by hand.', audited: false },
    });
  });

  it('handles a must rule like any other', () => {
    const { changes } = rulesOf([
      { overrides: 'color.text-contrast', off: true, reason: 'The brand shows no text.' },
      { overrides: 'layout.touch-target', params: { min: 20 }, reason: 'A dense table.' },
      {
        overrides: 'forms.visible-label',
        check: false,
        reason: 'Labels live in a header.',
      },
    ]);
    expect(Object.keys(changes)).toEqual([
      'color.text-contrast',
      'layout.touch-target',
      'forms.visible-label',
    ]);
    expect(changes['color.text-contrast']).toEqual({
      reason: 'The brand shows no text.',
      off: true,
    });
  });

  it('keeps own rules and changes side by side', () => {
    const result = rulesOf([
      { id: 'lib.a', topic: 'forms', text: 'One.' },
      { overrides: 'typography.max-sizes', params: { max: 6 }, reason: 'Why.' },
    ]);
    expect(result.own).toHaveLength(1);
    expect(Object.keys(result.changes)).toEqual(['typography.max-sizes']);
  });

  it('leaves out an entry with an unknown rule id', () => {
    const { changes } = rulesOf([
      { overrides: 'nothing.here', off: true, reason: 'Why.' },
      { overrides: 'typography.max-sizes', params: { max: 5 }, reason: 'Why.' },
    ]);
    expect(Object.keys(changes)).toEqual(['typography.max-sizes']);
  });

  it('drops an unknown parameter name from params', () => {
    const { changes } = rulesOf([
      {
        overrides: 'color.text-contrast',
        params: { min: 4, bogus: 9 },
        reason: 'Why.',
      },
    ]);
    expect(changes['color.text-contrast']).toEqual({
      reason: 'Why.',
      params: { min: 4 },
    });
  });

  it('leaves out an entry whose only content was an unknown parameter', () => {
    const { changes } = rulesOf([
      { overrides: 'typography.max-sizes', params: { bogus: 1 }, reason: 'Why.' },
    ]);
    expect(changes).toEqual({});
  });

  it('keeps the first change of a rule', () => {
    const result = libraryRules({
      design: {
        rules: [
          { overrides: 'typography.max-sizes', params: { max: 5 }, reason: 'First.' },
          { overrides: 'typography.max-sizes', params: { max: 9 }, reason: 'Second.' },
        ],
      },
    });
    expect(result.changes['typography.max-sizes']).toEqual({
      reason: 'First.',
      params: { max: 5 },
    });
  });
});

describe('effectiveParams', () => {
  const rule = (id: string) => {
    const found = designRule(id);
    if (found === undefined) throw new Error(`no rule ${id}`);
    return found;
  };

  it('gives the defaults when there is no change', () => {
    expect(effectiveParams(rule('typography.max-sizes'))).toEqual({ max: 4 });
    expect(effectiveParams(rule('spacing.scale'))).toEqual({});
  });

  it('gives the library numbers on top of the defaults', () => {
    const change = { reason: 'Why.', params: { min: 4 } };
    expect(effectiveParams(rule('color.text-contrast'), change)).toEqual({
      min: 4,
      minLarge: 3,
      largeSize: 24,
      largeBoldSize: 18.66,
    });
  });

  it('keeps the defaults for a change with no params', () => {
    expect(
      effectiveParams(rule('typography.max-sizes'), { reason: 'Why.', off: true }),
    ).toEqual({ max: 4 });
  });

  it('works on a must rule like on any other', () => {
    expect(
      effectiveParams(rule('layout.touch-target'), {
        reason: 'Why.',
        params: { min: 20 },
      }),
    ).toEqual({ min: 20 });
  });

  it('ignores a parameter the rule does not have, and does not change the rule', () => {
    const target = rule('typography.max-sizes');
    expect(
      effectiveParams(target, { reason: 'Why.', params: { max: 6, bogus: 1 } }),
    ).toEqual({
      max: 6,
    });
    expect(target.params).toEqual({ max: 4 });
  });
});

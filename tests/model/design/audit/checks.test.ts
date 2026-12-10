import { describe, expect, it } from 'vitest';
import { DESIGN_RULES } from '../../../../src/model/design';
import {
  CHECK_RUNNERS,
  DESIGN_CHECKS,
  designCheck,
  orderFindings,
  rulesAuditing,
} from '../../../../src/model/design/audit/checks';
import { findingKey, type DesignFinding } from '../../../../src/model/design/audit/types';

const finding = (over: Partial<DesignFinding> = {}): DesignFinding => ({
  check: 'spacing-off-scale',
  rule: 'spacing.scale',
  severity: 'should',
  markings: ['m1'],
  measured: {},
  expected: {},
  message: 'm',
  messageText: { code: 'raw', params: {}, text: 'm' },
  hint: 'h',
  hintText: { code: 'raw', params: {}, text: 'h' },
  ...over,
});

describe('DESIGN_CHECKS', () => {
  it('has the fourteen codes in the order of decision 2 and decisions 14 and 15 of #3637', () => {
    expect(DESIGN_CHECKS.map((c) => c.code)).toEqual([
      'spacing-off-scale',
      'spacing-inconsistent',
      'spacing-proximity',
      'edge-crowded',
      'alignment-near-miss',
      'primary-action-count',
      'contrast-low',
      'text-too-small',
      'type-scale',
      'touch-target-small',
      'touch-target-overlap',
      'accessible-label-missing',
      'overlap',
      'contrast-parts-low',
    ]);
  });

  it('agrees with the audit lists of the rules, both ways', () => {
    for (const check of DESIGN_CHECKS) {
      for (const id of check.rules) {
        const rule = DESIGN_RULES.find((r) => r.id === id);
        expect(rule, `${check.code} -> ${id}`).toBeDefined();
        expect(rule!.audit, id).toContain(check.code);
      }
      expect(rulesAuditing(check.code).sort()).toEqual([...check.rules].sort());
    }
    const codes = new Set(DESIGN_CHECKS.map((c) => c.code));
    for (const rule of DESIGN_RULES) {
      for (const code of rule.audit) expect(codes.has(code), code).toBe(true);
    }
  });

  it('has no repeated code and finds a check by code', () => {
    expect(new Set(DESIGN_CHECKS.map((c) => c.code)).size).toBe(DESIGN_CHECKS.length);
    expect(designCheck('type-scale')?.rules).toEqual([
      'typography.max-sizes',
      'typography.roles-only',
    ]);
    expect(designCheck('nope')).toBeUndefined();
  });

  it('registers a runner for every new code (the accessibility ones run through the adapter)', () => {
    const accessibility = [
      'touch-target-small',
      'touch-target-overlap',
      'accessible-label-missing',
    ];
    expect([...CHECK_RUNNERS.keys()]).toEqual(
      DESIGN_CHECKS.map((c) => c.code).filter((code) => !accessibility.includes(code)),
    );
    expect([...CHECK_RUNNERS.keys()]).toEqual([
      'spacing-off-scale',
      'spacing-inconsistent',
      'spacing-proximity',
      'edge-crowded',
      'alignment-near-miss',
      'primary-action-count',
      'contrast-low',
      'text-too-small',
      'type-scale',
      'overlap',
      'contrast-parts-low',
    ]);
  });
});

describe('findingKey', () => {
  it('joins the check, the rule, the sorted markings and the discriminator', () => {
    const a = finding({ markings: ['b', 'a'], discriminator: 'top' });
    expect(findingKey(a)).toBe('spacing-off-scale|spacing.scale|a,b|top');
    expect(findingKey(finding({ markings: ['a', 'b'], discriminator: 'top' }))).toBe(
      findingKey(a),
    );
    expect(findingKey(finding({ markings: [] }))).toBe(
      'spacing-off-scale|spacing.scale||',
    );
  });

  it('tells apart findings that differ in the discriminator', () => {
    expect(findingKey(finding({ discriminator: 'left' }))).not.toBe(
      findingKey(finding({ discriminator: 'right' })),
    );
  });
});

describe('orderFindings', () => {
  const drawings = new Map<string, unknown>([
    ['m1', 1],
    ['m2', 1],
    ['m3', 1],
  ]);

  it('puts must before should, then the check order, then the drawing order', () => {
    const list = [
      finding({ check: 'edge-crowded', rule: 'spacing.screen-margin', markings: ['m1'] }),
      finding({ markings: ['m3'] }),
      finding({ markings: ['m2'] }),
      finding({
        check: 'touch-target-small',
        rule: 'layout.touch-target',
        severity: 'must',
        markings: ['m3'],
      }),
    ];
    expect(
      orderFindings(list, drawings).map((f) => `${f.check}:${f.markings[0]}`),
    ).toEqual([
      'touch-target-small:m3',
      'spacing-off-scale:m2',
      'spacing-off-scale:m3',
      'edge-crowded:m1',
    ]);
  });

  it('puts a finding about the whole container or an unknown marking last of its check, and keeps the input', () => {
    const list = [
      finding({ markings: [] }),
      finding({ markings: ['zz'] }),
      finding({ markings: ['m1'] }),
    ];
    const copy = [...list];
    const ordered = orderFindings(list, drawings);
    expect(ordered[0]!.markings).toEqual(['m1']);
    expect(ordered).toHaveLength(3);
    expect(list).toEqual(copy);
  });
});

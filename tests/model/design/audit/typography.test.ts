import { describe, expect, it } from 'vitest';
import type { Project } from '../../../../src/model';
import { SCREEN_LIBRARIES } from '../../../support/screenLibraries';
import { auditOf, run, sceneScreen, text, type SceneSpec } from './scenes';

// `text-too-small` and `type-scale` (stage #3587, decisions 14 and 15). `ui` declares its type roles (28, 20, 16, 14
// and 12 from its tokens) and allows five sizes on a screen; `blocks` declares nothing (four sizes, no roles).

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;

/** A marking with one text per size, stacked. */
const sizes = (key: string, list: readonly number[]): SceneSpec => ({
  key,
  children: list.map((fontSize, i) =>
    text(`t${i}`, `Text ${fontSize}`, { at: [0, i * 20], style: { fontSize } }),
  ),
});

/** The rules a library adds to its `design.rules`. */
const withRules =
  (...rules: readonly Record<string, unknown>[]) =>
  (p: Project): Project => ({
    ...p,
    specializations: p.specializations.map((s) =>
      s.spec === null
        ? s
        : {
            ...s,
            spec: {
              ...s.spec,
              design: {
                ...s.spec.design,
                rules: [...(s.spec.design?.rules ?? []), ...rules],
              },
            },
          },
    ) as Project['specializations'],
  });

describe('text-too-small', () => {
  const audit = (
    list: readonly number[],
    lib = UI,
    project?: (p: Project) => Project,
  ) => {
    const built = sceneScreen(lib, [sizes('a', list)], project ? { project } : {});
    return { built, audit: auditOf(built, ['text-too-small']) };
  };

  it('flags 11.4 units, not 11.5 or 12, with the default minimum of 12 (the tolerance is 0.5)', () => {
    expect(audit([11.4]).audit.findings).toHaveLength(1);
    expect(audit([11.5]).audit.findings).toEqual([]);
    expect(audit([12]).audit.findings).toEqual([]);
  });

  it.each([UI, BLOCKS])(
    'gives one finding per marking, on its smallest text (%s)',
    (lib) => {
      const { built, audit: a } = audit([14, 10, 9], lib);
      expect(a.findings).toHaveLength(1);
      const f = a.findings[0]!;
      expect(f.check).toBe('text-too-small');
      expect(f.rule).toBe('typography.min-size');
      expect(f.severity).toBe('should');
      expect(f.markings).toEqual([built.ids.a]);
      expect(f.measured).toEqual({ size: 9, sample: 'Text 9' });
      expect(f.expected).toEqual({ min: 12 });
      expect(f.changed).toBeUndefined();
    },
  );

  it('reads the smallest run of a rich text', () => {
    const built = sceneScreen(UI, [
      {
        key: 'a',
        children: [
          text('t', 'Price: 5', {
            runs: [
              {
                text: 'Price: ',
                fontFamily: 's',
                fontSize: 14,
                fontWeight: 400,
                italic: false,
                color: '#000000',
              },
              {
                text: '5',
                fontFamily: 's',
                fontSize: 10,
                fontWeight: 400,
                italic: false,
                color: '#000000',
              },
            ],
          }),
        ],
      },
    ]);
    const a = auditOf(built, ['text-too-small']);
    expect(a.findings).toHaveLength(1);
    expect(a.findings[0]!.measured).toEqual({ size: 10, sample: 'Price: 5' });
  });

  it('does not read an empty text or a text that does not draw', () => {
    const built = sceneScreen(UI, [
      {
        key: 'a',
        children: [
          text('e', '   ', { style: { fontSize: 6 } }),
          text('h', 'Hidden', { visible: false, style: { fontSize: 6 } }),
          text('z', 'Clear', { opacity: 0, style: { fontSize: 6 } }),
        ],
      },
    ]);
    expect(auditOf(built, ['text-too-small']).findings).toEqual([]);
  });

  it('cuts the sample at 40 characters', () => {
    const long = 'x'.repeat(60);
    const built = sceneScreen(UI, [
      { key: 'a', children: [text('t', long, { style: { fontSize: 8 } })] },
    ]);
    const f = auditOf(built, ['text-too-small']).findings[0]!;
    expect((f.measured as { sample: string }).sample).toBe('x'.repeat(40));
  });

  it('reads the minimum the library changed, and says so', () => {
    const lib = withRules({
      overrides: 'typography.min-size',
      params: { min: 10 },
      reason: 'A dense table.',
    });
    expect(audit([10], UI, lib).audit.findings).toEqual([]);
    const f = audit([8], UI, lib).audit.findings[0]!;
    expect(f.expected).toEqual({ min: 10 });
    expect(f.changed).toEqual({ spec: expect.any(String), reason: 'A dense table.' });
  });

  it('is skipped when the library turns the rule off', () => {
    const lib = withRules({
      overrides: 'typography.min-size',
      off: true,
      reason: 'Legal fine print.',
    });
    const { audit: a } = audit([6], UI, lib);
    expect(a.findings).toEqual([]);
    expect(a.skipped[0]).toMatchObject({
      reason: 'off',
      libraryReason: 'Legal fine print.',
    });
  });
});

describe('type-scale: the count of sizes', () => {
  it('flags more sizes than `max` with one finding with no marking and the sizes', () => {
    const built = sceneScreen(BLOCKS, [
      sizes('a', [10, 12, 14, 16]),
      sizes('b', [18, 12]),
    ]);
    const a = auditOf(built, ['type-scale']);
    const f = a.findings.find((x) => x.rule === 'typography.max-sizes')!;
    expect(f.check).toBe('type-scale');
    expect(f.severity).toBe('should');
    expect(f.markings).toEqual([]);
    expect(f.measured).toEqual({ sizes: [10, 12, 14, 16, 18] });
    expect(f.expected).toEqual({ max: 4 });
  });

  it('counts a size once across markings and rounds to one decimal', () => {
    const built = sceneScreen(BLOCKS, [
      sizes('a', [12, 14, 16, 18]),
      sizes('b', [12.04, 14, 16.01, 18]),
    ]);
    expect(auditOf(built, ['type-scale']).findings).toEqual([]);
  });

  it('gives nothing at exactly `max` sizes', () => {
    const built = sceneScreen(BLOCKS, [sizes('a', [12, 14, 16, 18])]);
    expect(auditOf(built, ['type-scale']).findings).toEqual([]);
  });

  it('reads the `max` a library changed: `ui` allows five', () => {
    const five = sceneScreen(UI, [sizes('a', [12, 14, 16, 20, 28])]);
    expect(auditOf(five, ['type-scale']).findings).toEqual([]);
    const six = sceneScreen(UI, [sizes('a', [12, 14, 16, 20, 28, 40])]);
    const f = auditOf(six, ['type-scale']).findings.find(
      (x) => x.rule === 'typography.max-sizes',
    )!;
    expect(f.expected).toEqual({ max: 5 });
    expect(f.changed).toMatchObject({ reason: expect.stringContaining('display size') });
  });

  it('is turned off on its own: the check still runs the role part (here skipped for lack of roles)', () => {
    const lib = withRules({
      overrides: 'typography.max-sizes',
      off: true,
      reason: 'A specimen screen.',
    });
    const built = sceneScreen(BLOCKS, [sizes('a', [10, 11, 12, 13, 14, 15])], {
      project: lib,
    });
    const a = auditOf(built, ['type-scale']);
    expect(a.findings).toEqual([]);
    expect(a.skipped.map((s) => `${s.rule}:${s.reason}`)).toEqual([
      'typography.roles-only:unknown-input',
    ]);
  });
});

describe('type-scale: the sizes against the type roles', () => {
  it('flags a size outside the roles of a library that declares them, one finding per marking', () => {
    const built = sceneScreen(UI, [sizes('a', [14, 13, 12]), sizes('b', [16])]);
    const a = auditOf(built, ['type-scale']);
    expect(a.findings).toHaveLength(1);
    const f = a.findings[0]!;
    expect(f.rule).toBe('typography.roles-only');
    expect(f.markings).toEqual([built.ids.a]);
    expect(f.measured).toEqual({ size: 13, sample: 'Text 13' });
    expect(f.expected).toEqual({ sizes: [12, 14, 16, 20, 28] });
    expect(f.basis).toBe('declared');
    expect(a.skipped).toEqual([]);
  });

  it('accepts a size within the tolerance of a role', () => {
    const built = sceneScreen(UI, [sizes('a', [13.6, 14.4, 12.3])]);
    expect(auditOf(built, ['type-scale']).findings).toEqual([]);
  });

  it('skips the role part with `unknown-input` when the roles are not declared, and the count still runs', () => {
    const built = sceneScreen(BLOCKS, [sizes('a', [10, 11, 12, 13, 14])]);
    const a = auditOf(built, ['type-scale']);
    expect(a.findings.map((f) => f.rule)).toEqual(['typography.max-sizes']);
    expect(a.skipped).toEqual([
      expect.objectContaining({
        check: 'type-scale',
        rule: 'typography.roles-only',
        reason: 'unknown-input',
        inputs: ['typography.roles'],
      }),
    ]);
  });

  it('is turned off on its own: the count still runs', () => {
    const lib = withRules({
      overrides: 'typography.roles-only',
      off: true,
      reason: 'Free sizes.',
    });
    const built = sceneScreen(UI, [sizes('a', [12, 13, 14, 16, 20, 28])], {
      project: lib,
    });
    const a = auditOf(built, ['type-scale']);
    expect(a.findings.map((f) => f.rule)).toEqual(['typography.max-sizes']);
    expect(a.skipped).toEqual([]);
  });

  it('keeps a run in the check: each size of a rich text counts', () => {
    const built = sceneScreen(UI, [
      {
        key: 'a',
        children: [text('t', 'ab', { runs: [run('a', 14), run('b', 13)] })],
      },
    ]);
    const a = auditOf(built, ['type-scale']);
    expect(a.findings.map((f) => f.measured)).toEqual([{ size: 13, sample: 'ab' }]);
  });
});

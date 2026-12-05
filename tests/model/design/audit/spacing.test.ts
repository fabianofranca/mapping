import { describe, expect, it } from 'vitest';
import type { Project, Rect, Spec } from '../../../../src/model';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignFinding, DesignSkip } from '../../../../src/model/design/audit/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built, type InstanceSpec } from './support';

// The three spacing checks of the design audit (stage #3587, decisions 8, 9 and 10): `spacing-off-scale`,
// `spacing-inconsistent` and `spacing-proximity`, run through `auditContainer` on small projects built with the two
// shared libraries. The scale of `ui` is declared (4, 8, 12, 16, 24, 32, each a token) and the one of `blocks` is
// inferred from its components (2, 6, 8).

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const KINDS = {
  ui: { leaf: 'ui/button', holder: 'ui/column', slot: 'items', root: 'ui/screen' },
  blocks: {
    leaf: 'blocks/action',
    holder: 'blocks/stack',
    slot: 'parts',
    root: 'blocks/pane',
  },
} as const;
const kindsOf = (lib: ScreenLibrary) => KINDS[lib.id as keyof typeof KINDS];

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;

type Check = 'spacing-off-scale' | 'spacing-inconsistent' | 'spacing-proximity';

/** The audit of the built screen, narrowed to one check. */
function run(
  built: Built,
  check: Check,
  over: { project?: Project; catalog?: boolean } = {},
): { findings: readonly DesignFinding[]; skipped: readonly DesignSkip[] } {
  const audit = auditContainer(over.project ?? built.project, built.containerId, {
    drawings: built.drawings,
    ...(over.catalog === false ? {} : { catalog: built.catalog }),
    checks: [check],
  });
  return { findings: audit.findings, skipped: audit.skipped };
}

/** Leaves at the container's top level, one per rectangle, in the order of the entries (a column when stacked). */
function leaves(lib: ScreenLibrary, rects: Readonly<Record<string, Rect>>): Built {
  const instances: InstanceSpec[] = Object.entries(rects).map(([key, rect]) => ({
    key,
    type: kindsOf(lib).leaf,
    rect,
  }));
  return buildScreen(lib, instances);
}

/** A column of 40-high leaves separated by the given gaps, at x = 20 (the first one at y = 20). */
function columnWithGaps(lib: ScreenLibrary, gaps: readonly number[]): Built {
  const rects: Record<string, Rect> = {};
  let y = 20;
  [0, ...gaps].forEach((gap, i) => {
    y += gap;
    rects[`m${i}`] = R(20, y, 100, 40);
    y += 40;
  });
  return leaves(lib, rects);
}

/** A row of 40-wide leaves separated by the given gaps (the first one at x = 20). */
function rowWithGaps(lib: ScreenLibrary, gaps: readonly number[]): Built {
  const rects: Record<string, Rect> = {};
  let x = 20;
  [0, ...gaps].forEach((gap, i) => {
    x += gap;
    rects[`m${i}`] = R(x, 20, 40, 40);
    x += 40;
  });
  return leaves(lib, rects);
}

/** The project with the `design` section of the first library replaced. */
function withDesign(project: Project, design: Spec['design']): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null
        ? { ...s, spec: { ...s.spec, design: design as Spec['design'] } }
        : s,
    ),
  };
}

/** The project with the first library stripped of its `design` and tokens (the scale falls back to the default). */
function withoutDesign(project: Project): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) => {
      if (i !== 0 || s.spec === null) return s;
      const { design, tokens, ...rest } = s.spec as Spec & { tokens?: unknown };
      void design;
      void tokens;
      return { ...s, spec: rest as Spec };
    }),
  };
}

const ruleChange = (
  overrides: string,
  extra: Record<string, unknown>,
): NonNullable<NonNullable<Spec['design']>['rules']> =>
  [{ overrides, reason: 'the library asks for it', ...extra }] as unknown as NonNullable<
    NonNullable<Spec['design']>['rules']
  >;

describe('spacing-off-scale (decision 8)', () => {
  describe('on a declared scale (library ui: 4, 8, 12, 16, 24, 32)', () => {
    it('gives nothing for gaps that are steps of the scale', () => {
      const built = columnWithGaps(UI, [8, 12, 16, 24]);
      expect(run(built, 'spacing-off-scale').findings).toEqual([]);
    });

    it('reports a gap between two steps, with the value, the axis, the count and the nearest steps with their tokens', () => {
      const built = columnWithGaps(UI, [14]);
      const { findings } = run(built, 'spacing-off-scale');
      expect(findings).toHaveLength(1);
      const f = findings[0]!;
      expect(f.check).toBe('spacing-off-scale');
      expect(f.rule).toBe('spacing.scale');
      expect(f.severity).toBe('should');
      expect(f.markings).toEqual([built.ids.m0, built.ids.m1]);
      expect(f.measured).toEqual({ gap: 14, axis: 'vertical', count: 1 });
      expect(f.expected).toEqual({
        nearest: {
          below: { value: 12, token: 'space-12' },
          above: { value: 16, token: 'space-16' },
        },
      });
      expect(f.basis).toBe('declared');
      expect(f.origin).toBe('placed');
      expect(f.message).toContain('14');
      expect(f.hint.length).toBeGreaterThan(0);
    });

    it('gives one finding per set, axis and distinct value, on the first pair, counting the repeats', () => {
      const built = columnWithGaps(UI, [14, 8, 14, 14]);
      const { findings } = run(built, 'spacing-off-scale');
      expect(findings).toHaveLength(1);
      expect(findings[0]!.markings).toEqual([built.ids.m0, built.ids.m1]);
      expect(findings[0]!.measured).toEqual({ gap: 14, axis: 'vertical', count: 3 });
    });

    it('gives one finding per distinct off-scale value of a set', () => {
      const built = columnWithGaps(UI, [14, 20, 14]);
      const { findings } = run(built, 'spacing-off-scale');
      expect(findings.map((f) => f.measured.gap)).toEqual([14, 20]);
      expect(findings.map((f) => f.measured.count)).toEqual([2, 1]);
    });

    it('reports the horizontal gap of a row with the horizontal axis', () => {
      const { findings } = run(rowWithGaps(UI, [10]), 'spacing-off-scale');
      expect(findings).toHaveLength(1);
      expect(findings[0]!.measured).toEqual({ gap: 10, axis: 'horizontal', count: 1 });
    });

    it('does not judge a gap of 0', () => {
      expect(run(columnWithGaps(UI, [0, 0]), 'spacing-off-scale').findings).toEqual([]);
    });

    it('does not judge a gap above the largest step (32 and a half)', () => {
      expect(run(columnWithGaps(UI, [40]), 'spacing-off-scale').findings).toEqual([]);
      expect(run(columnWithGaps(UI, [33]), 'spacing-off-scale').findings).toEqual([]);
      // 28 is judged: it is between 24 and 32.
      expect(run(columnWithGaps(UI, [28]), 'spacing-off-scale').findings).toHaveLength(1);
    });

    it('is not tripped by a gap half a unit off a step and trips on a gap 0.6 off it', () => {
      const half = tenths(UI, [125]);
      const over = tenths(UI, [126]);
      expect(run(half, 'spacing-off-scale').findings).toEqual([]);
      const f = run(over, 'spacing-off-scale').findings;
      expect(f).toHaveLength(1);
      expect(f[0]!.measured.gap).toBe(12.6);
    });

    it('does not look at a set of one member', () => {
      expect(
        run(leaves(UI, { a: R(20, 20, 100, 40) }), 'spacing-off-scale').findings,
      ).toEqual([]);
    });

    it('does not judge the gaps of a free set', () => {
      // Two diagonal rectangles that are both a column and a row are `free`.
      const built = leaves(UI, { a: R(20, 20, 40, 40), b: R(74, 74, 40, 40) });
      expect(run(built, 'spacing-off-scale').findings).toEqual([]);
    });
  });

  describe('on the other scales', () => {
    it('reads a scale inferred from the components (library blocks: 2, 6, 8) and says so', () => {
      const built = columnWithGaps(BLOCKS, [4]);
      const f = run(built, 'spacing-off-scale').findings;
      expect(f).toHaveLength(1);
      expect(f[0]!.basis).toBe('components');
      expect(f[0]!.expected).toEqual({
        nearest: { below: { value: 2 }, above: { value: 6 } },
      });
    });

    it('leaves out the token name when a step has none', () => {
      const f = run(columnWithGaps(BLOCKS, [7]), 'spacing-off-scale').findings;
      expect(f[0]!.expected).toEqual({
        nearest: { below: { value: 6 }, above: { value: 8 } },
      });
    });

    it('reads a scale from tokens', () => {
      const built = columnWithGaps(UI, [14]);
      const project = withDesign(built.project, undefined);
      expect(project.specializations[0]!.spec!.tokens).toBeDefined();
      const f = run(built, 'spacing-off-scale', { project }).findings;
      expect(f).toHaveLength(1);
      expect(f[0]!.basis).toBe('tokens');
    });

    it('reads the neutral default (4, 8, 12, 16, 24, 32, 48, 64) when the library gives nothing', () => {
      const built = columnWithGaps(UI, [14, 16]);
      const project = withoutDesign(built.project);
      const f = run(built, 'spacing-off-scale', { project, catalog: false }).findings;
      expect(f.map((x) => x.measured.gap)).toEqual([14]);
      expect(f[0]!.basis).toBe('default');
      expect(f[0]!.expected).toEqual({
        nearest: { below: { value: 12 }, above: { value: 16 } },
      });
    });

    it('judges up to the largest step of the scale it reads (48 is a step by default, an error on 4 to 32)', () => {
      const built = columnWithGaps(UI, [40]);
      const project = withoutDesign(built.project);
      const f = run(built, 'spacing-off-scale', { project, catalog: false }).findings;
      expect(f).toHaveLength(1);
      expect(f[0]!.measured.gap).toBe(40);
    });
  });

  describe('a gap made by the library slot', () => {
    /** Several holders of the same type, each with leaves laid out by its slot, side by side. */
    function holders(lib: ScreenLibrary, count: number): Built {
      const k = kindsOf(lib);
      const instances: InstanceSpec[] = [];
      for (let h = 0; h < count; h++) {
        instances.push({
          key: `h${h}`,
          type: k.holder,
          rect: R(h * 420, 0, 400, 300),
        });
        instances.push({
          key: `h${h}a`,
          type: k.leaf,
          parent: `h${h}`,
          slot: k.slot,
          rect: R(h * 420, 0, 100, 40),
        });
        instances.push({
          key: `h${h}b`,
          type: k.leaf,
          parent: `h${h}`,
          slot: k.slot,
          rect: R(h * 420, 54, 100, 40),
        });
      }
      return buildScreen(lib, instances);
    }

    it('is one finding per type, slot and value, not one per instance, with its own hint', () => {
      const built = holders(UI, 3);
      const f = run(built, 'spacing-off-scale').findings.filter(
        (x) => x.origin === 'slot',
      );
      expect(f).toHaveLength(1);
      expect(f[0]!.markings).toEqual([built.ids.h0a, built.ids.h0b]);
      expect(f[0]!.measured).toMatchObject({ gap: 14, axis: 'vertical', count: 3 });
      expect(f[0]!.hint).toMatch(/slot/i);
      const placed = run(built, 'spacing-off-scale').findings.filter(
        (x) => x.origin === 'placed',
      );
      expect(placed.map((x) => x.measured.gap)).not.toContain(14);
    });

    it('is a finding per placed gap when no catalog tells the slot layout', () => {
      const built = holders(UI, 3);
      const f = run(built, 'spacing-off-scale', { catalog: false }).findings;
      expect(f.filter((x) => x.origin === 'slot')).toEqual([]);
      expect(f.filter((x) => x.measured.gap === 14)).toHaveLength(3);
    });
  });
});

/** Leaves whose gaps are given in tenths of a unit (a container of density 10), as a column. */
function tenths(lib: ScreenLibrary, gapsInTenths: readonly number[]): Built {
  const instances: InstanceSpec[] = [];
  let y = 100;
  [0, ...gapsInTenths].forEach((gap, i) => {
    y += gap;
    instances.push({
      key: `m${i}`,
      type: kindsOf(lib).leaf,
      rect: R(100, y, 500, 60),
    });
    y += 60;
  });
  return buildScreen(lib, instances, { density: 10 });
}

describe('spacing-inconsistent (decision 9)', () => {
  it('reports a near miss: 12, 16, 12 gives one finding with every gap, the axis and the reference', () => {
    const built = columnWithGaps(UI, [12, 16, 12]);
    const { findings } = run(built, 'spacing-inconsistent');
    expect(findings).toHaveLength(1);
    const f = findings[0]!;
    expect(f.check).toBe('spacing-inconsistent');
    expect(f.rule).toBe('spacing.consistent');
    expect(f.severity).toBe('should');
    expect(f.measured).toEqual({ gaps: [12, 16, 12], axis: 'vertical' });
    expect(f.expected).toEqual({ gap: 12 });
    expect(f.markings).toEqual([built.ids.m1, built.ids.m2]);
    expect(f.origin).toBe('placed');
    expect(f.changed).toBeUndefined();
  });

  it('does not report a larger difference (12, 32, 12 is a deliberate separation)', () => {
    expect(
      run(columnWithGaps(UI, [12, 32, 12]), 'spacing-inconsistent').findings,
    ).toEqual([]);
  });

  it('does not report equal gaps, nor gaps inside the tolerance', () => {
    expect(
      run(columnWithGaps(UI, [12, 12, 12]), 'spacing-inconsistent').findings,
    ).toEqual([]);
    expect(run(tenths(UI, [120, 124, 120]), 'spacing-inconsistent').findings).toEqual([]);
  });

  it('takes the most frequent gap as the reference, the smallest on a tie', () => {
    const frequent = run(columnWithGaps(UI, [16, 12, 16]), 'spacing-inconsistent');
    expect(frequent.findings).toHaveLength(1);
    expect(frequent.findings[0]!.expected).toEqual({ gap: 16 });
    const tie = run(columnWithGaps(UI, [16, 12]), 'spacing-inconsistent');
    expect(tie.findings).toHaveLength(1);
    expect(tie.findings[0]!.expected).toEqual({ gap: 12 });
  });

  it('reports the markings of every near miss of the set, once', () => {
    const built = columnWithGaps(UI, [12, 16, 12, 14]);
    const { findings } = run(built, 'spacing-inconsistent');
    expect(findings).toHaveLength(1);
    expect(findings[0]!.markings).toEqual([
      built.ids.m1,
      built.ids.m2,
      built.ids.m3,
      built.ids.m4,
    ]);
  });

  it('works on a row with the horizontal axis', () => {
    const f = run(rowWithGaps(UI, [8, 12, 8]), 'spacing-inconsistent').findings;
    expect(f).toHaveLength(1);
    expect(f[0]!.measured).toEqual({ gaps: [8, 12, 8], axis: 'horizontal' });
  });

  it('leaves out a set with fewer than two gaps', () => {
    expect(run(columnWithGaps(UI, [12]), 'spacing-inconsistent').findings).toEqual([]);
  });

  it('reads the gaps inside a band of a grid, one band at a time', () => {
    const rects: Record<string, Rect> = {
      a: R(20, 20, 40, 40),
      b: R(72, 20, 40, 40),
      c: R(128, 20, 40, 40),
      d: R(20, 100, 40, 40),
      e: R(72, 100, 40, 40),
      f: R(124, 100, 40, 40),
    };
    const built = leaves(UI, rects);
    const f = run(built, 'spacing-inconsistent').findings;
    expect(f).toHaveLength(1);
    expect(f[0]!.measured).toEqual({ gaps: [12, 16], axis: 'horizontal' });
    expect(f[0]!.markings).toEqual([built.ids.b, built.ids.c]);
  });

  it('leaves out the sets whose gaps the library slot produced', () => {
    const k = kindsOf(UI);
    const built = buildScreen(UI, [
      { key: 'h', type: k.holder, rect: R(0, 0, 400, 600) },
      ...[0, 52, 108].map((y, i) => ({
        key: `m${i}`,
        type: k.leaf,
        parent: 'h',
        slot: k.slot,
        rect: R(0, y, 100, 40),
      })),
    ]);
    expect(run(built, 'spacing-inconsistent').findings).toEqual([]);
    // The same markings with no catalog (the gaps are then the rectangles' own) are a finding.
    expect(run(built, 'spacing-inconsistent', { catalog: false }).findings).toHaveLength(
      1,
    );
  });

  describe('with the parameter changed by the library', () => {
    it('reads maxDifference of the library and says it changed the finding', () => {
      const built = columnWithGaps(UI, [12, 32, 12]);
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange('spacing.consistent', { params: { maxDifference: 20 } }),
      } as Spec['design']);
      const f = run(built, 'spacing-inconsistent', { project }).findings;
      expect(f).toHaveLength(1);
      expect(f[0]!.expected).toEqual({ gap: 12 });
      expect(f[0]!.changed).toEqual({ spec: 'ui', reason: 'the library asks for it' });
    });

    it('stops reporting a near miss when the library lowers maxDifference below it', () => {
      const built = columnWithGaps(UI, [12, 16, 12]);
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange('spacing.consistent', { params: { maxDifference: 3 } }),
      } as Spec['design']);
      expect(run(built, 'spacing-inconsistent', { project }).findings).toEqual([]);
    });
  });
});

describe('spacing-proximity (decision 10)', () => {
  /**
   * Two groups stacked in the container, each a column of two leaves inside a holder placed by hand:
   * `inside` is the gap between the leaves of a group, `outside` the gap between the two groups.
   */
  function groups(
    lib: ScreenLibrary,
    inside: number,
    outside: number,
    arrangement: 'column' | 'row' = 'column',
  ): Built {
    const k = kindsOf(lib);
    const leaf = (key: string, parent: string, at: number): InstanceSpec => ({
      key,
      type: k.leaf,
      parent,
      slot: k.slot,
      rect: arrangement === 'column' ? R(20, at, 100, 40) : R(at, 20, 40, 40),
    });
    const size = 40 + inside + 40;
    const outer = (i: number): Rect =>
      arrangement === 'column'
        ? R(20, 20 + i * (size + outside), 100, size)
        : R(20 + i * (size + outside), 20, size, 40);
    const box = (i: number) => outer(i);
    const at = (i: number, j: number): number => {
      const b = box(i);
      return (arrangement === 'column' ? b.y : b.x) + j * (40 + inside);
    };
    return buildScreen(lib, [
      { key: 'g0', type: k.holder, rect: box(0) },
      leaf('g0a', 'g0', at(0, 0)),
      leaf('g0b', 'g0', at(0, 1)),
      { key: 'g1', type: k.holder, rect: box(1) },
      leaf('g1a', 'g1', at(1, 0)),
      leaf('g1b', 'g1', at(1, 1)),
    ]);
  }

  it('reports a group whose outer gap is smaller than the minimum ratio of its inner gap', () => {
    const built = groups(UI, 8, 8);
    const f = run(built, 'spacing-proximity').findings;
    expect(f.map((x) => x.markings)).toEqual([[built.ids.g0], [built.ids.g1]]);
    const first = f[0]!;
    expect(first.check).toBe('spacing-proximity');
    expect(first.rule).toBe('spacing.proximity');
    expect(first.severity).toBe('should');
    expect(first.measured).toEqual({ inside: 8, outside: 8, ratio: 1 });
    expect(first.expected).toEqual({ minRatio: 1.5 });
    expect(first.origin).toBe('placed');
    expect(first.changed).toBeUndefined();
  });

  it('is quiet at the ratio exactly equal to minRatio and reports a ratio just below it', () => {
    expect(run(groups(UI, 8, 12), 'spacing-proximity').findings).toEqual([]);
    const below = run(groups(UI, 100, 149), 'spacing-proximity').findings;
    expect(below).toHaveLength(2);
    expect(below[0]!.measured).toEqual({ inside: 100, outside: 149, ratio: 1.49 });
    expect(run(groups(UI, 100, 150), 'spacing-proximity').findings).toEqual([]);
    expect(run(groups(UI, 100, 151), 'spacing-proximity').findings).toEqual([]);
  });

  it('does not judge a group whose inner gap is 0', () => {
    expect(run(groups(UI, 0, 0), 'spacing-proximity').findings).toEqual([]);
  });

  it('judges the neighbor the member is closest to', () => {
    const built = groups(UI, 8, 8);
    const f = run(built, 'spacing-proximity').findings;
    expect(f).toHaveLength(2);
    expect(f.every((x) => x.measured.outside === 8)).toBe(true);
  });

  it('does not judge a member that holds no set of the same arrangement', () => {
    const k = kindsOf(UI);
    const built = buildScreen(UI, [
      { key: 'g0', type: k.holder, rect: R(20, 20, 100, 40) },
      { key: 'g0a', type: k.leaf, parent: 'g0', slot: k.slot, rect: R(20, 20, 100, 40) },
      { key: 'g1', type: k.holder, rect: R(20, 68, 100, 40) },
      { key: 'g1a', type: k.leaf, parent: 'g1', slot: k.slot, rect: R(20, 68, 100, 40) },
    ]);
    expect(run(built, 'spacing-proximity').findings).toEqual([]);
  });

  it('does not judge an inner set of another arrangement than the outer one', () => {
    const k = kindsOf(UI);
    const built = buildScreen(UI, [
      { key: 'g0', type: k.holder, rect: R(20, 20, 200, 40) },
      { key: 'g0a', type: k.leaf, parent: 'g0', slot: k.slot, rect: R(20, 20, 60, 40) },
      { key: 'g0b', type: k.leaf, parent: 'g0', slot: k.slot, rect: R(88, 20, 60, 40) },
      { key: 'g1', type: k.holder, rect: R(20, 68, 200, 40) },
      { key: 'g1a', type: k.leaf, parent: 'g1', slot: k.slot, rect: R(20, 68, 60, 40) },
      { key: 'g1b', type: k.leaf, parent: 'g1', slot: k.slot, rect: R(88, 68, 60, 40) },
    ]);
    expect(run(built, 'spacing-proximity').findings).toEqual([]);
  });

  it('works on rows with the horizontal axis', () => {
    const f = run(groups(UI, 8, 8, 'row'), 'spacing-proximity').findings;
    expect(f).toHaveLength(2);
    expect(f[0]!.measured).toEqual({ inside: 8, outside: 8, ratio: 1 });
  });

  describe('with the parameter changed by the library', () => {
    it('reads minRatio of the library and says it changed the finding', () => {
      const built = groups(UI, 8, 12);
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange('spacing.proximity', { params: { minRatio: 2 } }),
      } as Spec['design']);
      const f = run(built, 'spacing-proximity', { project }).findings;
      expect(f).toHaveLength(2);
      expect(f[0]!.expected).toEqual({ minRatio: 2 });
      expect(f[0]!.changed).toEqual({ spec: 'ui', reason: 'the library asks for it' });
    });
  });
});

describe('the rules of the checks in the library (decision 5)', () => {
  const CASES: readonly {
    check: Check;
    rule: string;
    screen: () => Built;
  }[] = [
    {
      check: 'spacing-off-scale',
      rule: 'spacing.scale',
      screen: () => columnWithGaps(UI, [14]),
    },
    {
      check: 'spacing-inconsistent',
      rule: 'spacing.consistent',
      screen: () => columnWithGaps(UI, [12, 16, 12]),
    },
    {
      check: 'spacing-proximity',
      rule: 'spacing.proximity',
      screen: () => {
        const k = kindsOf(UI);
        return buildScreen(UI, [
          { key: 'g0', type: k.holder, rect: R(20, 20, 100, 88) },
          {
            key: 'g0a',
            type: k.leaf,
            parent: 'g0',
            slot: k.slot,
            rect: R(20, 20, 100, 40),
          },
          {
            key: 'g0b',
            type: k.leaf,
            parent: 'g0',
            slot: k.slot,
            rect: R(20, 68, 100, 40),
          },
          { key: 'g1', type: k.holder, rect: R(20, 116, 100, 88) },
          {
            key: 'g1a',
            type: k.leaf,
            parent: 'g1',
            slot: k.slot,
            rect: R(20, 116, 100, 40),
          },
          {
            key: 'g1b',
            type: k.leaf,
            parent: 'g1',
            slot: k.slot,
            rect: R(20, 164, 100, 40),
          },
        ]);
      },
    },
  ];

  describe.each(CASES)('$check', ({ check, rule, screen }) => {
    const turnedOn = (): Built => screen();

    it('gives a finding with the rule on', () => {
      expect(run(turnedOn(), check).findings.length).toBeGreaterThan(0);
    });

    it('gives nothing and one skip when the library turns the rule off', () => {
      const built = turnedOn();
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange(rule, { off: true }),
      } as Spec['design']);
      const result = run(built, check, { project });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toEqual([
        expect.objectContaining({ check, rule, reason: 'off', spec: 'ui' }),
      ]);
    });

    it('gives nothing and one skip when the library asks not to check the rule', () => {
      const built = turnedOn();
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange(rule, { check: false }),
      } as Spec['design']);
      const result = run(built, check, { project });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toEqual([
        expect.objectContaining({ check, rule, reason: 'not-audited', spec: 'ui' }),
      ]);
    });
  });
});

describe.each(SCREEN_LIBRARIES)('with the library $id', (lib) => {
  it('runs the three checks with no error on a screen of two leaves, and every finding says its rule and basis kind', () => {
    const built = columnWithGaps(lib, [5]);
    for (const check of [
      'spacing-off-scale',
      'spacing-inconsistent',
      'spacing-proximity',
    ] as const) {
      const { findings } = run(built, check);
      for (const f of findings) expect(f.check).toBe(check);
    }
  });
});

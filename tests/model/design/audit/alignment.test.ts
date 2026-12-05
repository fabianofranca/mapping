import { describe, expect, it } from 'vitest';
import type { Project, Rect, Spec } from '../../../../src/model';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignFinding, DesignSkip } from '../../../../src/model/design/audit/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built, type InstanceSpec } from './support';

// The alignment check of the design audit (stage #3587, decision 12): `alignment-near-miss`. The alignment line of a
// column (left, center, right), a row or a grid band (top, middle, bottom) is the edge kind and value most members
// share; a member off it by `minOffset` to `maxOffset` units (1 to 3 by default) is a finding.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const LEAF = { ui: 'ui/button', blocks: 'blocks/action' } as const;
const leafOf = (lib: ScreenLibrary): string => LEAF[lib.id as keyof typeof LEAF];

function run(
  built: Built,
  project: Project = built.project,
): { findings: readonly DesignFinding[]; skipped: readonly DesignSkip[] } {
  const audit = auditContainer(project, built.containerId, {
    drawings: built.drawings,
    catalog: built.catalog,
    checks: ['alignment-near-miss'],
  });
  return { findings: audit.findings, skipped: audit.skipped };
}

/** Top-level leaves, one per rectangle, in the order given. */
function leaves(
  lib: ScreenLibrary,
  rects: Readonly<Record<string, Rect>>,
  density = 1,
): Built {
  const px = (n: number): number => Math.round(n * density);
  const instances: InstanceSpec[] = Object.entries(rects).map(([key, r]) => ({
    key,
    type: leafOf(lib),
    rect: R(px(r.x), px(r.y), px(r.width), px(r.height)),
  }));
  return buildScreen(lib, instances, { density });
}

type Rules = NonNullable<NonNullable<Spec['design']>['rules']>;

function withRules(project: Project, rules: Rules): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null
        ? { ...s, spec: { ...s.spec, design: { ...s.spec.design, rules } } }
        : s,
    ),
  };
}

const change = (extra: Record<string, unknown>): Rules =>
  [
    { overrides: 'alignment.near-miss', reason: 'the library asks for it', ...extra },
  ] as unknown as Rules;

describe.each(SCREEN_LIBRARIES)(
  'alignment-near-miss, library $id',
  (lib: ScreenLibrary) => {
    // Three members stacked in a column, each 10 x 4 units and 6 apart, the left edge at x = 10. The density of 10
    // makes a pixel a tenth of a unit, so the offsets of the tests (0.5, 3.6) are whole pixels.
    const column = (x2: number): Built =>
      leaves(lib, { a: R(10, 2, 10, 4), b: R(x2, 8, 10, 4), c: R(10, 14, 10, 4) }, 10);

    describe('a column (left, center and right)', () => {
      it('gives nothing when every edge is on the line', () => {
        expect(run(column(10)).findings).toEqual([]);
      });

      it.each([
        [0.5, 'none (inside the tolerance)'],
        [3.6, 'none (a deliberate offset, past maxOffset)'],
      ])('gives nothing for a left edge %s units off: %s', (offset) => {
        expect(run(column(10 + offset)).findings).toEqual([]);
      });

      it.each([1, 3])(
        'reports a left edge %s units off, with the edge, the offset and the line',
        (offset) => {
          const built = column(10 + offset);
          const { findings } = run(built);
          expect(findings).toHaveLength(1);
          const [f] = findings;
          expect(f).toMatchObject({
            check: 'alignment-near-miss',
            rule: 'alignment.near-miss',
            severity: 'should',
            markings: [built.ids.b],
            measured: { edge: 'left', offset, at: 10 + offset },
            expected: { at: 10, aligned: 2 },
            discriminator: 'left',
            origin: 'placed',
          });
          expect(f!.message).toContain(String(offset));
          expect(f!.hint.length).toBeGreaterThan(0);
        },
      );

      it('reports a right edge that misses the line the others share', () => {
        // Different widths, so the left edges differ; the right edges of a and c are at 200, b ends at 198.
        const built = leaves(lib, {
          a: R(100, 20, 100, 40),
          b: R(60, 80, 138, 40),
          c: R(120, 140, 80, 40),
        });
        const { findings } = run(built);
        expect(findings.map((f) => f.measured)).toEqual([
          { edge: 'right', offset: 2, at: 198 },
        ]);
        expect(findings[0]!.markings).toEqual([built.ids.b]);
        expect(findings[0]!.expected).toEqual({ at: 200, aligned: 2 });
      });

      it('reads the center line of a centered column with one item 2 units off', () => {
        // Centers at 150, 150 and 152; the left and right edges all differ.
        const built = leaves(lib, {
          a: R(100, 20, 100, 40),
          b: R(120, 80, 60, 40),
          c: R(112, 140, 80, 40),
        });
        const { findings } = run(built);
        expect(findings).toHaveLength(1);
        expect(findings[0]!.markings).toEqual([built.ids.c]);
        expect(findings[0]!.measured).toEqual({ edge: 'center', offset: 2, at: 152 });
        expect(findings[0]!.expected).toEqual({ at: 150, aligned: 2 });
      });

      it('does not judge a member aligned to the line value by another edge kind', () => {
        // The right edges of a and c are the line (20). b is 4 wide and its right edge is at 22, 2 off, but its
        // center is at 20, on the line value: it is aligned by another edge kind and is not judged.
        const aligned = leaves(
          lib,
          { a: R(10, 2, 10, 4), b: R(18, 8, 4, 4), c: R(8, 14, 12, 4) },
          10,
        );
        expect(run(aligned).findings).toEqual([]);
        // The same member with a center off the line value is a plain near miss on its right edge.
        const missed = leaves(
          lib,
          { a: R(10, 2, 10, 4), b: R(16, 8, 6, 4), c: R(8, 14, 12, 4) },
          10,
        );
        expect(run(missed).findings.map((f) => [f.markings[0], f.measured])).toEqual([
          [missed.ids.b, { edge: 'right', offset: 2, at: 22 }],
        ]);
      });

      it('breaks a tie in favor of the start edge, then the center, then the end', () => {
        // Two members share the left edge (100), two share the right edge (200)... a, b share left; b, c share right.
        const built = leaves(lib, {
          a: R(100, 20, 90, 40),
          b: R(100, 80, 100, 40),
          c: R(102, 140, 98, 40),
        });
        // left: a and b at 100 (2); right: b and c at 200 (2). The start wins, so c's left (102) is 2 off 100.
        const { findings } = run(built);
        expect(findings.map((f) => [f.markings[0], f.measured])).toEqual([
          [built.ids.c, { edge: 'left', offset: 2, at: 102 }],
        ]);
      });

      it('needs a line of at least two members', () => {
        const built = leaves(lib, {
          a: R(100, 20, 100, 40),
          b: R(150, 80, 70, 40),
          c: R(190, 140, 20, 40),
        });
        // left 100/150/190, center 150/185/200, right 200/220/210: no two share an edge within the tolerance.
        expect(run(built).findings).toEqual([]);
      });
    });

    describe('a row (top, middle and bottom)', () => {
      it('reports a top edge 2 units off the line of the row', () => {
        const built = leaves(lib, {
          a: R(20, 100, 100, 40),
          b: R(140, 102, 100, 40),
          c: R(260, 100, 100, 40),
        });
        const { findings } = run(built);
        expect(findings).toHaveLength(1);
        expect(findings[0]!.markings).toEqual([built.ids.b]);
        expect(findings[0]!.measured).toEqual({ edge: 'top', offset: 2, at: 102 });
        expect(findings[0]!.expected).toEqual({ at: 100, aligned: 2 });
      });

      it('reports a bottom edge off the line when the heights differ', () => {
        const built = leaves(lib, {
          a: R(20, 100, 100, 40),
          b: R(140, 90, 100, 52),
          c: R(260, 80, 100, 60),
        });
        // tops 100/90/80, middles 120/116/110, bottoms 140/142/140: the bottom line is 140 (a and c).
        const { findings } = run(built);
        expect(findings.map((f) => [f.markings[0], f.measured])).toEqual([
          [built.ids.b, { edge: 'bottom', offset: 2, at: 142 }],
        ]);
      });
    });

    describe('a grid band and a free set', () => {
      it('judges each band of a grid on its own', () => {
        const built = leaves(lib, {
          a: R(20, 20, 100, 40),
          b: R(140, 20, 100, 40),
          c: R(20, 100, 100, 40),
          d: R(140, 102, 100, 30),
          e: R(260, 100, 100, 40),
        });
        // Two bands: the upper one (a, b) is aligned; in the lower one (c, d, e) the tops of c and e are the line
        // (the middles and the bottoms tie it and the start edge wins) and d's top is 2 off.
        const { findings } = run(built);
        expect(findings.map((f) => [f.markings[0], f.measured, f.expected])).toEqual([
          [built.ids.d, { edge: 'top', offset: 2, at: 102 }, { at: 100, aligned: 2 }],
        ]);
      });

      it('leaves a free set out', () => {
        // Overlapping boxes in both axes: a diagonal chain with a near-miss left edge is `free`.
        const built = leaves(lib, {
          a: R(100, 100, 100, 100),
          b: R(102, 120, 100, 100),
        });
        expect(run(built).findings).toEqual([]);
      });
    });

    describe('the rule in the library', () => {
      it('is skipped when the library turns the rule off', () => {
        const built = column(12);
        const { findings, skipped } = run(
          built,
          withRules(built.project, change({ off: true })),
        );
        expect(findings).toEqual([]);
        expect(skipped).toMatchObject([{ check: 'alignment-near-miss', reason: 'off' }]);
      });

      it('is skipped when the library asks not to check the rule', () => {
        const built = column(12);
        const { findings, skipped } = run(
          built,
          withRules(built.project, change({ check: false })),
        );
        expect(findings).toEqual([]);
        expect(skipped).toMatchObject([
          { check: 'alignment-near-miss', reason: 'not-audited' },
        ]);
      });

      it('reads the library minOffset and maxOffset and says it changed them', () => {
        const built = column(14);
        expect(run(built).findings).toEqual([]);
        const wide = withRules(built.project, change({ params: { maxOffset: 5 } }));
        const [wideFinding] = run(built, wide).findings;
        expect(wideFinding!.measured).toMatchObject({ offset: 4 });
        expect(wideFinding!.changed).toMatchObject({ reason: 'the library asks for it' });
        const near = column(12);
        const strict = withRules(near.project, change({ params: { minOffset: 3 } }));
        expect(run(near, strict).findings).toEqual([]);
      });
    });
  },
);

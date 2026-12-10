import { describe, expect, it } from 'vitest';
import type { ComponentCatalog, Project, Rect, Spec } from '../../../../src/model';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignFinding, DesignSkip } from '../../../../src/model/design/audit/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built, type InstanceSpec } from './support';

// The overlap check of the design audit (stage #3637, decision 14): `overlap`, rule `layout.no-overlap`. In each
// sibling set, a pair of members whose boxes (in component units) intersect by more than `tolerance` (1 by default)
// on both axes is a finding: the pair in drawing order, the intersection as `measured` and `{ max: tolerance }` as
// `expected`. An anchored, a decorative and a hidden marking are not audited, and the members of a set the library
// lays out with overlap allowed (a slot with no layout of its own, or a slot taken out of the flow) are not counted.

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

type Rules = NonNullable<NonNullable<Spec['design']>['rules']>;

function run(
  built: Built,
  over: { project?: Project; catalog?: ComponentCatalog | false } = {},
): { findings: readonly DesignFinding[]; skipped: readonly DesignSkip[] } {
  const catalog = over.catalog === undefined ? built.catalog : over.catalog;
  const audit = auditContainer(over.project ?? built.project, built.containerId, {
    drawings: built.drawings,
    ...(catalog === false ? {} : { catalog }),
    checks: ['overlap'],
  });
  return { findings: audit.findings, skipped: audit.skipped };
}

/** Top-level leaves, one per rectangle, in the order given (pixels = units x density). */
function leaves(
  lib: ScreenLibrary,
  rects: Readonly<Record<string, Rect>>,
  opts: { density?: number; extra?: Partial<InstanceSpec> } = {},
): Built {
  const density = opts.density ?? 1;
  const px = (n: number): number => Math.round(n * density);
  const instances: InstanceSpec[] = Object.entries(rects).map(([key, r]) => ({
    key,
    type: kindsOf(lib).leaf,
    rect: R(px(r.x), px(r.y), px(r.width), px(r.height)),
    ...(key === 'c' ? opts.extra : {}),
  }));
  return buildScreen(lib, instances, { density });
}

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
    { overrides: 'layout.no-overlap', reason: 'the library asks for it', ...extra },
  ] as unknown as Rules;

/** The catalog with every slot of every component rewritten by `edit` (a new component file each). */
function withSlots(
  catalog: ComponentCatalog,
  edit: (slot: Record<string, unknown>) => Record<string, unknown>,
): ComponentCatalog {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node === null || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) out[k] = walk(v);
    return (node as { type?: unknown }).type === 'slot' ? edit(out) : out;
  };
  return new Map(
    [...catalog].map(([id, entry]) => [
      id,
      {
        ...entry,
        byType: new Map(
          [...entry.byType].map(([typeId, file]) => [
            typeId,
            { ...file, template: walk(file.template) } as typeof file,
          ]),
        ),
      },
    ]),
  );
}

/** A slot with no `layout` of its own. */
function withoutLayout(slot: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...slot };
  delete rest.layout;
  return rest;
}

describe.each(SCREEN_LIBRARIES)('overlap, library $id', (lib: ScreenLibrary) => {
  const k = kindsOf(lib);

  describe('two siblings', () => {
    it('gives nothing when the siblings do not meet', () => {
      expect(
        run(leaves(lib, { a: R(10, 10, 100, 40), b: R(10, 60, 100, 40) })).findings,
      ).toEqual([]);
    });

    it('reports two overlapping siblings with the pair in drawing order and the intersection', () => {
      const built = leaves(lib, { a: R(10, 10, 100, 40), b: R(60, 30, 100, 40) });
      const { findings } = run(built);
      expect(findings).toHaveLength(1);
      const [f] = findings;
      expect(f).toMatchObject({
        check: 'overlap',
        rule: 'layout.no-overlap',
        severity: 'should',
        markings: [built.ids.a, built.ids.b],
        measured: { width: 50, height: 20 },
        expected: { max: 1 },
      });
      expect(f!.message).toContain('50 x 20');
      expect(f!.hint.length).toBeGreaterThan(0);
      expect(f!.messageText.code).toBe('design.overlap.message');
      expect(f!.hintText.code).toBe('design.overlap.hint');
    });

    it('keeps the drawing order of the pair whatever the position on the screen', () => {
      const built = leaves(lib, { a: R(60, 30, 100, 40), b: R(10, 10, 100, 40) });
      expect(run(built).findings[0]!.markings).toEqual([built.ids.a, built.ids.b]);
    });

    it('gives nothing for a touch of 1 unit, the tolerance, and reports 1.5', () => {
      expect(
        run(leaves(lib, { a: R(10, 10, 100, 40), b: R(109, 10, 100, 40) })).findings,
      ).toEqual([]);
      const built = leaves(
        lib,
        { a: R(10, 10, 50, 20), b: R(58.5, 10, 50, 20) },
        { density: 10 },
      );
      expect(run(built).findings[0]).toMatchObject({
        measured: { width: 1.5, height: 20 },
      });
    });

    it('needs the intersection on both axes: a long thin overlap on one axis only is none', () => {
      // Overlap by 90 on x but the boxes only touch on y.
      expect(
        run(leaves(lib, { a: R(10, 10, 100, 40), b: R(20, 50, 100, 40) })).findings,
      ).toEqual([]);
      // Overlap by 90 on x and 1 on y: inside the tolerance.
      expect(
        run(leaves(lib, { a: R(10, 10, 100, 40), b: R(20, 49, 100, 40) })).findings,
      ).toEqual([]);
    });

    it('reads units: the same units at density 2 give the same finding', () => {
      const built = leaves(
        lib,
        { a: R(10, 10, 100, 40), b: R(60, 30, 100, 40) },
        { density: 2 },
      );
      expect(run(built).findings[0]).toMatchObject({
        measured: { width: 50, height: 20 },
      });
    });
  });

  describe('several siblings', () => {
    it('gives one finding per pair, each pair in drawing order, with its own intersection', () => {
      const built = leaves(lib, {
        a: R(0, 0, 100, 100),
        b: R(50, 50, 100, 100),
        c: R(90, 90, 100, 100),
      });
      const { a, b, c } = built.ids;
      const byPair = Object.fromEntries(
        run(built).findings.map((f) => [f.markings.join('+'), f.measured]),
      );
      expect(byPair).toEqual({
        [`${a}+${b}`]: { width: 50, height: 50 },
        [`${a}+${c}`]: { width: 10, height: 10 },
        [`${b}+${c}`]: { width: 60, height: 60 },
      });
    });

    it('gives distinct keys to the findings of one marking with two neighbors', () => {
      const built = leaves(lib, {
        a: R(0, 0, 100, 40),
        b: R(50, 0, 100, 40),
        c: R(40, 20, 60, 40),
      });
      const keys = run(built).findings.map((f) => [...f.markings].sort().join(','));
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toHaveLength(3);
    });

    it('gives the same findings in the same order twice', () => {
      const built = leaves(lib, {
        a: R(0, 0, 100, 100),
        b: R(50, 50, 100, 100),
        c: R(90, 90, 100, 100),
      });
      expect(run(built).findings).toEqual(run(built).findings);
    });
  });

  describe('what is not audited or not counted', () => {
    it('leaves out a decorative member', () => {
      const built = leaves(
        lib,
        { a: R(10, 10, 100, 40), b: R(200, 10, 100, 40), c: R(50, 20, 100, 40) },
        { extra: { decorative: true } },
      );
      expect(run(built).findings).toEqual([]);
    });

    it('leaves out an anchored member', () => {
      const built = buildScreen(lib, [
        { key: 'a', type: k.leaf, rect: R(10, 10, 100, 40) },
        { key: 'b', type: k.leaf, rect: R(200, 10, 100, 40) },
        {
          key: 'c',
          type: k.leaf,
          rect: R(50, 20, 100, 40),
          anchor: { to: 'a' },
        },
      ]);
      const { findings } = run(built);
      expect(findings.flatMap((f) => f.markings)).not.toContain(built.ids.c);
    });

    it('does not report a floating marking (a note over the canvas lives outside the container)', () => {
      const built = leaves(lib, { a: R(10, 10, 100, 40), b: R(200, 10, 100, 40) });
      const floating = {
        ...built.project,
        markings: built.project.markings.map((m) =>
          m.id === built.ids.b ? { ...m, floating: true } : m,
        ),
      };
      const moved = {
        ...floating,
        markings: floating.markings.map((m) =>
          m.id === built.ids.b ? { ...m, rect: R(20, 20, 100, 40) } : m,
        ),
      };
      expect(run(built, { project: moved }).findings).toEqual([]);
    });

    it('does not compare markings of different parents', () => {
      const built = buildScreen(lib, [
        { key: 'g0', type: k.holder, rect: R(0, 0, 300, 200) },
        { key: 'g1', type: k.holder, rect: R(400, 0, 300, 200) },
        { key: 'a', type: k.leaf, parent: 'g0', slot: k.slot, rect: R(10, 10, 100, 40) },
        { key: 'b', type: k.leaf, parent: 'g1', slot: k.slot, rect: R(410, 10, 100, 40) },
      ]);
      expect(run(built).findings).toEqual([]);
    });
  });

  describe('a slot of the library', () => {
    const inSlot = (): Built =>
      buildScreen(lib, [
        { key: 'g', type: k.holder, rect: R(0, 0, 400, 300) },
        { key: 'a', type: k.leaf, parent: 'g', slot: k.slot, rect: R(10, 10, 100, 40) },
        { key: 'b', type: k.leaf, parent: 'g', slot: k.slot, rect: R(60, 30, 100, 40) },
      ]);

    it('reports overlapping members of a slot that lays them out', () => {
      const built = inSlot();
      expect(run(built).findings.map((f) => f.markings)).toEqual([
        [built.ids.a, built.ids.b],
      ]);
    });

    it('leaves out the members of a slot with no layout of its own', () => {
      const built = inSlot();
      const none = withSlots(built.catalog, withoutLayout);
      expect(run(built, { catalog: none }).findings).toEqual([]);
      const explicit = withSlots(built.catalog, (slot) => ({
        ...slot,
        layout: { type: 'none' },
      }));
      expect(run(built, { catalog: explicit }).findings).toEqual([]);
    });

    it('still counts the members of a slot taken out of the flow that lays them out itself', () => {
      const built = inSlot();
      const absolute = withSlots(built.catalog, (slot) => ({
        ...slot,
        position: 'absolute',
      }));
      expect(run(built, { catalog: absolute }).findings).toHaveLength(1);
    });

    it('leaves out the members of an absolute slot with no layout of its own', () => {
      const built = inSlot();
      const absolute = withSlots(built.catalog, (slot) => ({
        ...withoutLayout(slot),
        position: 'absolute',
      }));
      expect(run(built, { catalog: absolute }).findings).toEqual([]);
    });

    it('still counts the top-level siblings when the slots allow overlap', () => {
      const built = leaves(lib, { a: R(10, 10, 100, 40), b: R(60, 30, 100, 40) });
      const none = withSlots(built.catalog, withoutLayout);
      expect(run(built, { catalog: none }).findings).toHaveLength(1);
    });

    it('counts the members of a slot when no catalog tells how the slot lays them out', () => {
      expect(run(inSlot(), { catalog: false }).findings).toHaveLength(1);
    });
  });

  describe('the library decides', () => {
    const overlapping = (): Built =>
      leaves(lib, { a: R(10, 10, 100, 40), b: R(60, 30, 100, 40) });

    it('reads the tolerance of the library and says it changed it', () => {
      const built = overlapping();
      const project = withRules(built.project, change({ params: { tolerance: 25 } }));
      // The intersection is 50 x 20: it is above 25 on x, below on y.
      expect(run(built, { project }).findings).toEqual([]);
      const tight = withRules(built.project, change({ params: { tolerance: 5 } }));
      const [f] = run(built, { project: tight }).findings;
      expect(f).toMatchObject({
        expected: { max: 5 },
        changed: { reason: 'the library asks for it' },
      });
    });

    it('is skipped as off when the library turns the rule off', () => {
      const built = overlapping();
      const project = withRules(built.project, change({ off: true }));
      const { findings, skipped } = run(built, { project });
      expect(findings).toEqual([]);
      expect(skipped).toHaveLength(1);
      expect(skipped[0]).toMatchObject({
        check: 'overlap',
        rule: 'layout.no-overlap',
        reason: 'off',
      });
    });

    it('is skipped as not audited when the library asks not to check it', () => {
      const built = overlapping();
      const project = withRules(built.project, change({ check: false }));
      const { findings, skipped } = run(built, { project });
      expect(findings).toEqual([]);
      expect(skipped[0]).toMatchObject({ check: 'overlap', reason: 'not-audited' });
    });
  });
});

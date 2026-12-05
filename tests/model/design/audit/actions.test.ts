import { describe, expect, it } from 'vitest';
import type { ComponentDrawings, Project, Rect, Spec } from '../../../../src/model';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignFinding, DesignSkip } from '../../../../src/model/design/audit/types';
import type { JsonValue } from '../../../../src/model/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built, type InstanceSpec } from './support';

// The primary-action check of the design audit (stage #3587, decision 13): `primary-action-count`. The primary
// actions are the annotations of audited markings that match one entry of the library's `actions.primary` (`ui`
// declares them, `blocks` has them inferred from its emphasis field); more than `max` of them is one finding.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** The action type, its emphasis field, the value that makes it primary, one that does not, and the basis. */
const ACTIONS = {
  ui: {
    type: 'ui/button',
    field: 'variant',
    primary: 'primary',
    quiet: 'ghost',
    basis: 'declared',
  },
  blocks: {
    type: 'blocks/action',
    field: 'tone',
    primary: 'solid',
    quiet: 'outline',
    basis: 'types',
  },
} as const;
const actionOf = (lib: ScreenLibrary) => ACTIONS[lib.id as keyof typeof ACTIONS];

function run(
  built: Built,
  over: { project?: Project; drawings?: ComponentDrawings } = {},
): { findings: readonly DesignFinding[]; skipped: readonly DesignSkip[] } {
  const audit = auditContainer(over.project ?? built.project, built.containerId, {
    drawings: over.drawings ?? built.drawings,
    catalog: built.catalog,
    checks: ['primary-action-count'],
  });
  return { findings: audit.findings, skipped: audit.skipped };
}

/** One action per entry (top to bottom), each with the emphasis the entry says (`undefined`: no value at all). */
function actions(
  lib: ScreenLibrary,
  emphases: Readonly<Record<string, string | undefined>>,
): Built {
  const { type, field } = actionOf(lib);
  const instances: InstanceSpec[] = Object.entries(emphases).map(([key, value], i) => ({
    key,
    type,
    rect: R(16, 20 + i * 60, 100, 40),
    ...(value === undefined
      ? {}
      : { values: { [field]: value } as Record<string, JsonValue> }),
  }));
  return buildScreen(lib, instances);
}

type Rules = NonNullable<NonNullable<Spec['design']>['rules']>;

function withSpec(project: Project, edit: (spec: Spec) => Spec): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null ? { ...s, spec: edit(s.spec) } : s,
    ),
  };
}

const change = (extra: Record<string, unknown>): Rules =>
  [
    {
      overrides: 'hierarchy.one-primary-action',
      reason: 'the library asks for it',
      ...extra,
    },
  ] as unknown as Rules;

describe.each(SCREEN_LIBRARIES)(
  'primary-action-count, library $id',
  (lib: ScreenLibrary) => {
    const a = actionOf(lib);

    it('gives nothing for one primary action and quieter ones', () => {
      const built = actions(lib, { p: a.primary, q: a.quiet, r: a.quiet });
      expect(run(built).findings).toEqual([]);
    });

    it('gives one finding that lists every primary action, with the count, the maximum and the basis', () => {
      const built = actions(lib, { p1: a.primary, q: a.quiet, p2: a.primary });
      const { findings } = run(built);
      expect(findings).toHaveLength(1);
      const [f] = findings;
      expect(f).toMatchObject({
        check: 'primary-action-count',
        rule: 'hierarchy.one-primary-action',
        severity: 'should',
        markings: [built.ids.p1, built.ids.p2],
        measured: { count: 2 },
        expected: { max: 1 },
        basis: a.basis,
      });
      expect(f!.discriminator ?? '').toBe('');
      expect(f!.message).toContain(a.type.split('/')[1]!);
      expect(f!.message).toContain('2');
      expect(f!.hint.length).toBeGreaterThan(0);
    });

    it('counts an annotation with no value through the default of its field', () => {
      // `ui` button: the default variant is primary. `blocks` action: the default tone is solid.
      const built = actions(lib, { p: a.primary, d: undefined });
      const { findings } = run(built);
      expect(findings).toHaveLength(1);
      expect(findings[0]!.markings).toEqual([built.ids.p, built.ids.d]);
      const stripped = {
        ...built.project,
        annotations: built.project.annotations.map((x) =>
          x.markingId === built.ids.d ? { ...x, values: {} } : x,
        ),
      };
      expect(run(built, { project: stripped }).findings[0]!.markings).toEqual([
        built.ids.p,
        built.ids.d,
      ]);
    });

    it('leaves out a hidden marking', () => {
      const built = actions(lib, { p1: a.primary, p2: a.primary });
      const drawings = new Map(built.drawings);
      drawings.set(built.ids.p2!, { ...drawings.get(built.ids.p2!)!, hidden: true });
      expect(run(built, { drawings }).findings).toEqual([]);
    });

    it('reads max from the library and says it changed it', () => {
      const built = actions(lib, { p1: a.primary, p2: a.primary, p3: a.primary });
      const project = withSpec(built.project, (spec) => ({
        ...spec,
        design: { ...spec.design, rules: change({ params: { max: 2 } }) },
      }));
      const [f] = run(built, { project }).findings;
      expect(f!.measured).toEqual({ count: 3 });
      expect(f!.expected).toEqual({ max: 2 });
      expect(f!.changed).toMatchObject({ reason: 'the library asks for it' });
      const roomy = withSpec(built.project, (spec) => ({
        ...spec,
        design: { ...spec.design, rules: change({ params: { max: 3 } }) },
      }));
      expect(run(built, { project: roomy }).findings).toEqual([]);
    });

    it('is skipped when the library turns the rule off or asks not to check it', () => {
      const built = actions(lib, { p1: a.primary, p2: a.primary });
      for (const [extra, reason] of [
        [{ off: true }, 'off'],
        [{ check: false }, 'not-audited'],
      ] as const) {
        const project = withSpec(built.project, (spec) => ({
          ...spec,
          design: { ...spec.design, rules: change(extra) },
        }));
        const { findings, skipped } = run(built, { project });
        expect(findings).toEqual([]);
        expect(skipped).toMatchObject([{ check: 'primary-action-count', reason }]);
      }
    });

    it('is skipped with unknown-input when the primary actions cannot be known', () => {
      // A copy in memory with the declared actions and the emphasis field and `usage` removed: nothing is declared and nothing
      // can be inferred, so the source is `unknown`.
      const built = actions(lib, { p1: a.primary, p2: a.primary });
      const project = withSpec(built.project, (spec) => ({
        ...spec,
        design: { ...spec.design, actions: undefined },
        layers: spec.layers.map((layer) => ({
          ...layer,
          annotationTypes: layer.annotationTypes.map((t) => ({
            ...t,
            usage: undefined,
            fields: t.fields.filter((f) => f.key !== a.field),
          })),
        })),
      }));
      const { findings, skipped } = run(built, { project });
      expect(findings).toEqual([]);
      expect(skipped).toHaveLength(1);
      expect(skipped[0]).toMatchObject({
        check: 'primary-action-count',
        rule: 'hierarchy.one-primary-action',
        reason: 'unknown-input',
        inputs: ['actions.primary'],
      });
      expect(skipped[0]!.message).toContain('design.actions.primary');
      expect(skipped[0]!.message).toContain('get_design_guidance');
      expect(skipped[0]!.message).toContain('draft: true');
    });
  },
);

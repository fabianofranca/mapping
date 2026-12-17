import { describe, expect, it } from 'vitest';
import type { SceneNode } from '../../../../src/model';
import type { NodeOptions } from './scenes';
import type { Project } from '../../../../src/model/types';
import { SCREEN_LIBRARIES } from '../../../support/screenLibraries';
import {
  auditOf,
  drawingOf,
  gradient,
  path,
  rect,
  sceneScreen,
  solid,
  text,
  type SceneSpec,
} from './scenes';

// `contrast-parts-low` (stage #3637, decision 15): the border, the fill or the icon of an interactive control against
// what is around it, in each drawing mode. The scenes are hand-built so each test controls every color.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;
const LIGHT = '#dddddd';
const DARK = '#767676';

const border = (color: string) => ({ stroke: { paints: [solid(color)], width: 1 } });

function run(
  spec: Partial<SceneSpec> = {},
  opts: {
    lib?: (typeof SCREEN_LIBRARIES)[number];
    background?: string | null;
    project?: (p: Project) => Project;
  } = {},
) {
  const built = sceneScreen(opts.lib ?? UI, [{ key: 'a', children: [], ...spec }], {
    ...(opts.background === undefined ? {} : { background: opts.background }),
    ...(opts.project === undefined ? {} : { project: opts.project }),
  });
  return { built, audit: auditOf(built, ['contrast-parts-low']) };
}

const libraryRules =
  (rules: readonly Record<string, unknown>[]) =>
  (p: Project): Project =>
    ({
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
      ),
    }) as Project;

describe('contrast-parts-low', () => {
  it('flags a light border on white, with the ratio, the part and the colors', () => {
    const { built, audit } = run({ rootPaint: border(LIGHT) });
    expect(audit.findings).toHaveLength(1);
    const f = audit.findings[0]!;
    expect(f.check).toBe('contrast-parts-low');
    expect(f.rule).toBe('color.non-text-contrast');
    expect(f.severity).toBe('must');
    expect(f.markings).toEqual([built.ids.a]);
    expect(f.measured).toMatchObject({
      part: 'border',
      color: LIGHT,
      background: '#ffffff',
    });
    expect((f.measured as { ratio: number }).ratio).toBeCloseTo(1.36, 1);
    expect(f.expected).toEqual({ min: 3 });
    expect(f.drawingModes).toEqual([{}]);
    expect(f.hint).toMatch(/inactive controls/);
    expect(f.hint).toMatch(/decoration/);
  });

  it('passes a dark border', () => {
    expect(run({ rootPaint: border(DARK) }).audit.findings).toEqual([]);
  });

  it('passes a filled button whose fill contrasts with the backdrop, and flags a faint fill', () => {
    expect(run({ rootPaint: { fills: [solid('#1f5fbf')] } }).audit.findings).toEqual([]);
    const faint = run({ rootPaint: { fills: [solid('#f0f0f0')] } }).audit.findings;
    expect(faint).toHaveLength(1);
    expect(faint[0]!.measured).toMatchObject({ part: 'fill', color: '#f0f0f0' });
  });

  it('passes when the fill reaches the minimum even if the border is faint', () => {
    const rootPaint = { fills: [solid('#1f5fbf')], ...border(LIGHT) };
    expect(run({ rootPaint }).audit.findings).toEqual([]);
  });

  it('gives nothing for a text-only control: no boundary to judge', () => {
    const { audit } = run({ children: [text('t', 'Learn more', { color: '#1f5fbf' })] });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([]);
  });

  it('flags a control whose fill is its backdrop but whose border is faint', () => {
    const rootPaint = { fills: [solid('#ffffff')], ...border(LIGHT) };
    expect(run({ rootPaint }).audit.findings[0]!.measured).toMatchObject({
      part: 'border',
    });
  });

  it('flags an icon-only control with a faint icon, and passes a dark one', () => {
    const faint = run({
      children: [path('i', { at: [8, 8], stroke: { paints: [solid(LIGHT)] } })],
    });
    expect(faint.audit.findings).toHaveLength(1);
    expect(faint.audit.findings[0]!.measured).toMatchObject({
      part: 'icon',
      color: LIGHT,
    });
    const dark = run({
      children: [path('i', { stroke: { paints: [solid('#1b1b1f')] } })],
    });
    expect(dark.audit.findings).toEqual([]);
  });

  it('does not judge icons in a control that draws text', () => {
    const children: SceneNode[] = [
      path('i', { stroke: { paints: [solid(LIGHT)] } }),
      text('t', 'Save'),
    ];
    expect(run({ children }).audit.findings).toEqual([]);
  });

  it('measures an icon over the fill of its own control', () => {
    const children = [path('i', { at: [8, 8], fills: [solid('#ffffff')] })];
    expect(
      run({ children, rootPaint: { fills: [solid('#1f5fbf')] } }).audit.findings,
    ).toEqual([]);
    const bad = run({
      children: [path('i', { at: [8, 8], fills: [solid('#2060c0')] })],
      rootPaint: { fills: [solid('#1f5fbf')] },
    });
    expect(bad.audit.findings[0]!.measured).toMatchObject({ part: 'icon' });
  });

  it('skips a control over an unknown backdrop and counts it', () => {
    const { audit } = run({ rootPaint: border(LIGHT) }, { background: null });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([
      expect.objectContaining({
        check: 'contrast-parts-low',
        rule: 'color.non-text-contrast',
        reason: 'backdrop-unknown',
        count: 1,
      }),
    ]);
  });

  it('skips a border or fill painted with a gradient', () => {
    const rootPaint = { fills: [gradient('#000000', '#ffffff')] };
    const { audit } = run({ rootPaint });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped[0]).toMatchObject({ reason: 'backdrop-unknown', count: 1 });
  });

  it('judges the border of a field drawn by a child frame the size of the control', () => {
    const children = [
      rect('box', { size: [200, 100], stroke: { paints: [solid(LIGHT)] } }),
      text('t', 'Name'),
    ];
    const f = run({ children, type: 'ui/text-field' }).audit.findings;
    expect(f).toHaveLength(1);
    expect(f[0]!.measured).toMatchObject({ part: 'border' });
  });

  it('is not a subject for a non-interactive role', () => {
    const { audit } = run({ rootPaint: border(LIGHT) }, { lib: BLOCKS });
    expect(audit.findings).toEqual([]);
    expect(audit.skipped).toEqual([]);
  });

  it('reads each extra mode: a control that fails in the dark mode only lists it', () => {
    const light = sceneScreen(UI, [{ key: 'a', children: [], rootPaint: border(DARK) }]);
    const id = light.ids.a!;
    const rectOf = light.project.markings.find((m) => m.id === id)!.rect;
    const dark = new Map([[id, drawingOf(id, [], rectOf, new Map(), border(LIGHT))]]);
    const audit = auditOf(light, ['contrast-parts-low'], {
      modes: [{ mode: { theme: 'dark' }, drawings: dark }],
    });
    expect(audit.findings).toHaveLength(1);
    expect(audit.findings[0]!.drawingModes).toEqual([{ theme: 'dark' }]);
  });

  it('follows a library that changes the minimum', () => {
    const loose = libraryRules([
      {
        overrides: 'color.non-text-contrast',
        params: { min: 1.2 },
        reason: 'Soft look.',
      },
    ]);
    const { audit } = run({ rootPaint: border(LIGHT) }, { project: loose });
    expect(audit.findings).toEqual([]);
    const strict = libraryRules([
      { overrides: 'color.non-text-contrast', params: { min: 6 }, reason: 'Strict.' },
    ]);
    const f = run({ rootPaint: border(DARK) }, { project: strict }).audit.findings;
    expect(f).toHaveLength(1);
    expect(f[0]!.expected).toEqual({ min: 6 });
    expect(f[0]!.changed).toBeDefined();
  });

  it('is skipped with the library reason when the library turns the rule off or asks for no check', () => {
    const off = libraryRules([
      { overrides: 'color.non-text-contrast', off: true, reason: 'A poster.' },
    ]);
    const a = run({ rootPaint: border(LIGHT) }, { project: off }).audit;
    expect(a.findings).toEqual([]);
    expect(a.skipped[0]).toMatchObject({ reason: 'off', libraryReason: 'A poster.' });
    const unchecked = libraryRules([
      { overrides: 'color.non-text-contrast', check: false, reason: 'By hand.' },
    ]);
    const b = run({ rootPaint: border(LIGHT) }, { project: unchecked }).audit;
    expect(b.findings).toEqual([]);
    expect(b.skipped[0]).toMatchObject({
      reason: 'not-audited',
      libraryReason: 'By hand.',
    });
  });

  describe('a control with a text label (WCAG 1.4.11)', () => {
    it('is not judged on its border or its fill', () => {
      expect(
        run({ rootPaint: { fills: [solid('#f0f0f0')] }, children: [text('l', 'Save')] })
          .audit.findings,
      ).toEqual([]);
      expect(
        run({ rootPaint: border(LIGHT), children: [text('l', 'Save')] }).audit.findings,
      ).toEqual([]);
    });

    it('still judges an icon-only control', () => {
      expect(
        run({ rootPaint: border(LIGHT), children: [path('i', { fills: [solid(DARK)] })] })
          .audit.findings,
      ).toHaveLength(1);
    });
  });
  describe('by the role of the control (decision 11 of #5393)', () => {
    // A button whose root paints nothing, with its container on a child rectangle and the label as a sibling.
    const childBox = (paint: Pick<NodeOptions, 'fills' | 'stroke'>): SceneNode[] => [
      rect('box', { size: [200, 100], ...paint }),
      text('l', 'Send'),
    ];

    it('does not judge a labeled button whose container is a child: tonal fill', () => {
      const children = childBox({ fills: [solid('#f2ebf5')] });
      expect(run({ children, type: 'ui/button' }).audit.findings).toEqual([]);
    });

    it('does not judge a labeled button whose container is a child: outlined border', () => {
      const children = childBox({ stroke: { paints: [solid('#c8c8c8')], width: 1 } });
      expect(run({ children, type: 'ui/button' }).audit.findings).toEqual([]);
    });

    it('does not judge a labeled link or option (chip) with a pale boundary', () => {
      for (const type of ['ui/link', 'ui/chip']) {
        const children = childBox({ stroke: { paints: [solid(LIGHT)], width: 1 } });
        expect(run({ children, type }).audit.findings).toEqual([]);
        expect(
          run({ rootPaint: border(LIGHT), children: [text('l', 'Go')], type }).audit
            .findings,
        ).toEqual([]);
      }
    });

    it('still judges the box of a text field, a search field, a checkbox and a switch', () => {
      for (const type of [
        'ui/text-field',
        'ui/search-field',
        'ui/checkbox',
        'ui/switch',
      ]) {
        const children = childBox({ stroke: { paints: [solid(LIGHT)], width: 1 } });
        const f = run({ children, type }).audit.findings;
        expect(f, type).toHaveLength(1);
        expect(f[0]!.measured, type).toMatchObject({ part: 'border' });
        const root = run({ rootPaint: border(LIGHT), children: [text('l', 'x')], type })
          .audit.findings;
        expect(root, type).toHaveLength(1);
      }
    });

    it('still judges the icon and the boundary of an icon-only button', () => {
      const f = run({
        type: 'ui/button',
        rootPaint: border(LIGHT),
        children: [path('i', { fills: [solid(LIGHT)] })],
      }).audit.findings;
      expect(f).toHaveLength(1);
      const child = run({
        type: 'ui/button',
        children: [rect('box', { size: [200, 100], stroke: { paints: [solid(LIGHT)] } })],
      }).audit.findings;
      expect(child).toHaveLength(1);
      expect(child[0]!.measured).toMatchObject({ part: 'border' });
    });

    it('follows the role a variant resolves', () => {
      const variants =
        (role: string) =>
        (p: Project): Project =>
          ({
            ...p,
            specializations: p.specializations.map((s) =>
              s.spec === null
                ? s
                : {
                    ...s,
                    spec: {
                      ...s.spec,
                      layers: s.spec.layers.map((l) => ({
                        ...l,
                        annotationTypes: l.annotationTypes.map((t) =>
                          t.id === 'button'
                            ? {
                                ...t,
                                accessibility: {
                                  ...t.accessibility,
                                  variants: {
                                    field: 'variant',
                                    cases: { secondary: { role } },
                                  },
                                },
                              }
                            : t,
                        ),
                      })),
                    },
                  },
            ),
          }) as Project;
      const children = childBox({ stroke: { paints: [solid(LIGHT)], width: 1 } });
      const asField = run(
        { children, type: 'ui/button', values: { variant: 'secondary' } },
        { project: variants('textbox') },
      ).audit.findings;
      expect(asField).toHaveLength(1);
      const asButton = run(
        { children, type: 'ui/button', values: { variant: 'primary' } },
        { project: variants('textbox') },
      ).audit.findings;
      expect(asButton).toEqual([]);
    });
  });
});

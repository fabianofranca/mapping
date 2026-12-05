import { describe, expect, it } from 'vitest';
import type {
  ComponentCatalog,
  ComponentDrawings,
  Project,
  Rect,
  Spec,
} from '../../../../src/model';
import {
  hasChildren,
  type SceneNode,
  type TextNode,
} from '../../../../src/model/components/scene';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignFinding, DesignSkip } from '../../../../src/model/design/audit/types';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built, type InstanceSpec } from './support';

// The screen-margin check of the design audit (stage #3587, decision 11): `edge-crowded`. The library `ui` declares
// its margin by window class (16 compact and medium, 24 expanded); `blocks` declares nothing, so it reads the default
// by width (16 below 600 units, 24 from 600 up). The container is 1280 x 800 (expanded) unless a test narrows it.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const KINDS = {
  ui: {
    leaf: 'ui/button',
    text: 'ui/text',
    holder: 'ui/column',
    slot: 'items',
    root: 'ui/screen',
  },
  blocks: {
    leaf: 'blocks/action',
    text: 'blocks/header',
    holder: 'blocks/stack',
    slot: 'parts',
    root: 'blocks/pane',
  },
} as const;
const kindsOf = (lib: ScreenLibrary) => KINDS[lib.id as keyof typeof KINDS];

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;

interface Over {
  readonly project?: Project;
  readonly drawings?: ComponentDrawings;
  readonly catalog?: ComponentCatalog;
}

/** The audit of the built screen, narrowed to the one check. */
function run(
  built: Built,
  over: Over = {},
): { findings: readonly DesignFinding[]; skipped: readonly DesignSkip[] } {
  const audit = auditContainer(over.project ?? built.project, built.containerId, {
    drawings: over.drawings ?? built.drawings,
    catalog: over.catalog ?? built.catalog,
    checks: ['edge-crowded'],
  });
  return { findings: audit.findings, skipped: audit.skipped };
}

/** Top-level leaves, one per rectangle. */
function leaves(
  lib: ScreenLibrary,
  rects: Readonly<Record<string, Rect>>,
  opts: { density?: number } = {},
): Built {
  const instances: InstanceSpec[] = Object.entries(rects).map(([key, rect]) => ({
    key,
    type: kindsOf(lib).leaf,
    rect,
  }));
  return buildScreen(lib, instances, opts);
}

/** The project with the (only) container made `width` x `height` pixels. */
function resized(project: Project, width: number, height = 800): Project {
  return {
    ...project,
    containers: project.containers.map((c) => ({ ...c, width, height })),
  };
}

type TextStyle = Partial<TextNode['style']>;

function patchTexts(node: SceneNode, style: TextStyle): SceneNode {
  if (node.type === 'text') return { ...node, style: { ...node.style, ...style } };
  if (!hasChildren(node)) return node;
  return {
    ...node,
    children: node.children.map((c) => patchTexts(c, style)),
  } as SceneNode;
}

/** The drawings with the text style of one instance patched (its align and reading direction). */
function withTextStyle(built: Built, key: string, style: TextStyle): ComponentDrawings {
  const out = new Map(built.drawings);
  const id = built.ids[key]!;
  const drawing = out.get(id)!;
  out.set(id, {
    ...drawing,
    root: patchTexts(drawing.root, style) as typeof drawing.root,
  });
  return out;
}

type Rules = NonNullable<NonNullable<Spec['design']>['rules']>;

function withDesign(project: Project, design: Spec['design']): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null ? { ...s, spec: { ...s.spec, design } } : s,
    ),
  };
}

const ruleChange = (extra: Record<string, unknown>): Rules =>
  [
    { overrides: 'spacing.screen-margin', reason: 'the library asks for it', ...extra },
  ] as unknown as Rules;

describe('edge-crowded (decision 11)', () => {
  describe('the three cases of one edge (library ui, margin 24 on 1280 units)', () => {
    it('gives nothing for content at least the margin from both edges', () => {
      expect(run(leaves(UI, { a: R(24, 20, 100, 40) })).findings).toEqual([]);
      expect(run(leaves(UI, { a: R(100, 20, 1156, 40) })).findings).toEqual([]);
    });

    it('reports content closer than the margin on the left, with the side, the distance, the margin and the basis', () => {
      const built = leaves(UI, { a: R(10, 20, 100, 40) });
      const { findings } = run(built);
      expect(findings).toHaveLength(1);
      const f = findings[0]!;
      expect(f.check).toBe('edge-crowded');
      expect(f.rule).toBe('spacing.screen-margin');
      expect(f.severity).toBe('should');
      expect(f.markings).toEqual([built.ids.a]);
      expect(f.measured).toEqual({ side: 'left', distance: 10 });
      expect(f.expected).toEqual({ margin: 24 });
      expect(f.basis).toBe('declared');
      expect(f.message).toContain('10');
      expect(f.message).toContain('left');
      expect(f.hint.length).toBeGreaterThan(0);
    });

    it('judges each side on its own: only the right edge here', () => {
      const built = leaves(UI, { a: R(1170, 20, 100, 40) });
      const { findings } = run(built);
      expect(findings).toHaveLength(1);
      expect(findings[0]!.measured).toEqual({ side: 'right', distance: 10 });
      expect(findings[0]!.discriminator).toBe('right');
    });

    it('reports both sides of one marking as two findings', () => {
      const built = leaves(UI, { a: R(10, 20, 1260, 40) });
      const { findings } = run(built);
      expect(findings.map((f) => f.measured.side).sort()).toEqual(['left', 'right']);
      expect(new Set(findings.map((f) => f.discriminator)).size).toBe(2);
    });

    it('does not judge a marking flush with an edge (a full-width surface)', () => {
      expect(run(leaves(UI, { a: R(0, 20, 1280, 40) })).findings).toEqual([]);
    });

    it('does not look inside a crowded marking', () => {
      const k = kindsOf(UI);
      const built = buildScreen(UI, [
        { key: 'holder', type: k.holder, rect: R(10, 20, 300, 200) },
        {
          key: 'inner',
          type: k.leaf,
          parent: 'holder',
          slot: k.slot,
          rect: R(10, 20, 100, 40),
        },
      ]);
      const { findings } = run(built);
      expect(findings.map((f) => f.markings)).toEqual([[built.ids.holder]]);
    });

    it('does not look inside a marking that is far enough from the edge', () => {
      const k = kindsOf(UI);
      const built = buildScreen(UI, [
        { key: 'holder', type: k.holder, rect: R(24, 20, 300, 200) },
        {
          key: 'inner',
          type: k.leaf,
          parent: 'holder',
          slot: k.slot,
          rect: R(24, 20, 100, 40),
        },
      ]);
      expect(run(built).findings).toEqual([]);
    });

    it('looks at the children of a flush marking, one by one', () => {
      const k = kindsOf(UI);
      const built = buildScreen(UI, [
        { key: 'root', type: k.root, rect: R(0, 0, 1280, 800) },
        {
          key: 'ok',
          type: k.leaf,
          parent: 'root',
          slot: 'content',
          rect: R(24, 100, 100, 40),
        },
        {
          key: 'tight',
          type: k.leaf,
          parent: 'root',
          slot: 'content',
          rect: R(10, 200, 100, 40),
        },
      ]);
      const { findings } = run(built);
      expect(findings.map((f) => f.markings)).toEqual([[built.ids.tight]]);
      expect(findings[0]!.measured).toEqual({ side: 'left', distance: 10 });
    });
  });

  describe('the tolerance of half a unit (density 2: the container is 640 units wide, a margin of 16)', () => {
    const at = (pixels: number): Built =>
      leaves(UI, { a: R(pixels, 20, 100, 40) }, { density: 2 });

    it('treats a distance half a unit short of the margin as the margin', () => {
      // 31 px = 15.5 units: 16 - 0.5, inside the tolerance.
      expect(run(at(31)).findings).toEqual([]);
    });

    it('reports a distance more than half a unit short of the margin', () => {
      // 30 px = 15 units.
      const { findings } = run(at(30));
      expect(findings).toHaveLength(1);
      expect(findings[0]!.measured).toEqual({ side: 'left', distance: 15 });
      expect(findings[0]!.expected).toEqual({ margin: 16 });
    });

    it('treats a distance of half a unit as flush, and more than that as crowded', () => {
      expect(run(at(1)).findings).toEqual([]);
      const { findings } = run(at(2));
      expect(findings).toHaveLength(1);
      expect(findings[0]!.measured).toEqual({ side: 'left', distance: 1 });
    });
  });

  describe('the margin by library and container width', () => {
    it('reads the declared margin of the class of the container: 24 expanded, 16 compact', () => {
      const wide = leaves(UI, { a: R(20, 20, 100, 40) });
      const { findings } = run(wide);
      expect(findings).toHaveLength(1);
      expect(findings[0]!.expected).toEqual({ margin: 24 });
      expect(findings[0]!.basis).toBe('declared');
      const narrow = resized(wide.project, 360);
      expect(run(wide, { project: narrow }).findings).toEqual([]);
      const tight = leaves(UI, { a: R(10, 20, 100, 40) });
      const narrowTight = run(tight, { project: resized(tight.project, 360) }).findings;
      expect(narrowTight).toHaveLength(1);
      expect(narrowTight[0]!.expected).toEqual({ margin: 16 });
      expect(narrowTight[0]!.basis).toBe('declared');
    });

    it('reads the default by width when the library declares and infers nothing (library blocks)', () => {
      const wide = leaves(BLOCKS, { a: R(20, 20, 100, 40) });
      const f = run(wide).findings;
      expect(f).toHaveLength(1);
      expect(f[0]!.expected).toEqual({ margin: 24 });
      expect(f[0]!.basis).toBe('default');
      // 400 units wide: the narrow default of 16.
      expect(run(wide, { project: resized(wide.project, 400) }).findings).toEqual([]);
      const tight = leaves(BLOCKS, { a: R(10, 20, 100, 40) });
      const g = run(tight, { project: resized(tight.project, 400) }).findings;
      expect(g).toHaveLength(1);
      expect(g[0]!.expected).toEqual({ margin: 16 });
      expect(g[0]!.basis).toBe('default');
    });

    it('reads the default at the breakpoint of 600 units', () => {
      const built = leaves(BLOCKS, { a: R(20, 20, 100, 40) });
      expect(run(built, { project: resized(built.project, 599) }).findings).toEqual([]);
      expect(run(built, { project: resized(built.project, 600) }).findings).toHaveLength(
        1,
      );
    });

    it('reads a margin inferred from the components and says so', () => {
      const built = leaves(UI, { a: R(20, 20, 100, 40) });
      const entry = built.catalog.get('ui')!;
      const screen = entry.byType.get('screen')!;
      const padded = {
        ...screen,
        template: {
          ...screen.template,
          layout: { ...(screen.template as { layout?: object }).layout, padding: 30 },
        },
      } as typeof screen;
      const catalog = new Map(built.catalog);
      catalog.set('ui', {
        ...entry,
        byType: new Map([...entry.byType, ['screen', padded]]),
      });
      const project = withDesign(built.project, undefined);
      const { findings } = run(built, { project, catalog });
      expect(findings).toHaveLength(1);
      expect(findings[0]!.expected).toEqual({ margin: 30 });
      expect(findings[0]!.basis).toBe('components');
    });

    it('reads the container classes: a margin by class that lists only one class falls back to the default', () => {
      const built = leaves(UI, { a: R(20, 20, 100, 40) });
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        spacing: { screenMargin: { by: 'window', values: { compact: 12 } } },
      } as Spec['design']);
      const { findings } = run(built, { project });
      expect(findings).toHaveLength(1);
      expect(findings[0]!.expected).toEqual({ margin: 24 });
      expect(findings[0]!.basis).toBe('default');
    });
  });

  describe('the drawn texts of a flush marking', () => {
    const textAt = (
      lib: ScreenLibrary,
      rect: Rect,
      opts: { density?: number } = {},
    ): Built =>
      buildScreen(
        lib,
        [{ key: 't', type: kindsOf(lib).text, rect, values: textValue(lib) }],
        opts,
      );

    function textValue(lib: ScreenLibrary): Record<string, string> {
      return lib.id === 'ui' ? { text: 'Hello team' } : { heading: 'Hello team' };
    }

    it('reports a left-aligned text that starts at the left edge of a full-width surface', () => {
      const built = textAt(UI, R(0, 20, 1280, 40));
      const { findings } = run(built);
      expect(findings).toHaveLength(1);
      const f = findings[0]!;
      expect(f.markings).toEqual([built.ids.t]);
      expect(f.measured).toMatchObject({ side: 'left', distance: 0 });
      expect(f.expected).toEqual({ margin: 24 });
      expect(f.message).toContain('Hello team');
    });

    it('does not report a text that keeps the margin from the edge', () => {
      expect(run(textAt(UI, R(0, 20, 1280, 40))).findings.length).toBe(1);
      const built = textAt(UI, R(24, 20, 1100, 40));
      expect(run(built).findings).toEqual([]);
    });

    it('does not judge centered or justified text', () => {
      const built = textAt(UI, R(0, 20, 1280, 40));
      expect(
        run(built, { drawings: withTextStyle(built, 't', { align: 'center' }) }).findings,
      ).toEqual([]);
      expect(
        run(built, { drawings: withTextStyle(built, 't', { align: 'justify' }) })
          .findings,
      ).toEqual([]);
    });

    it('reports a right-aligned text on the right edge only', () => {
      const built = textAt(UI, R(0, 20, 1280, 40));
      const { findings } = run(built, {
        drawings: withTextStyle(built, 't', { align: 'right' }),
      });
      expect(findings).toHaveLength(1);
      expect(findings[0]!.measured).toMatchObject({ side: 'right', distance: 0 });
    });

    it('reads the physical edge of a right-to-left text: left stays left, right stays right', () => {
      const built = textAt(UI, R(0, 20, 1280, 40));
      const left = run(built, {
        drawings: withTextStyle(built, 't', { align: 'left', direction: 'rtl' }),
      }).findings;
      expect(left).toHaveLength(1);
      expect(left[0]!.measured).toMatchObject({ side: 'left' });
      const right = run(built, {
        drawings: withTextStyle(built, 't', { align: 'right', direction: 'rtl' }),
      }).findings;
      expect(right).toHaveLength(1);
      expect(right[0]!.measured).toMatchObject({ side: 'right' });
    });

    it('does not read the text of a marking that is not flush (it is judged as a whole)', () => {
      const built = textAt(UI, R(40, 20, 1200, 40));
      expect(run(built).findings).toEqual([]);
    });

    it('works with the library blocks too', () => {
      const built = textAt(BLOCKS, R(0, 20, 1280, 40));
      const { findings } = run(built);
      for (const f of findings) {
        expect(f.check).toBe('edge-crowded');
        expect(f.basis).toBe('default');
      }
    });
  });

  describe('the rule in the library (decision 5)', () => {
    const screen = (): Built => leaves(UI, { a: R(10, 20, 100, 40) });

    it('gives nothing and one skip when the library turns the rule off', () => {
      const built = screen();
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange({ off: true }),
      } as Spec['design']);
      const result = run(built, { project });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toEqual([
        expect.objectContaining({
          check: 'edge-crowded',
          rule: 'spacing.screen-margin',
          reason: 'off',
          spec: 'ui',
        }),
      ]);
    });

    it('gives nothing and one skip when the library asks not to check the rule', () => {
      const built = screen();
      const project = withDesign(built.project, {
        ...built.project.specializations[0]!.spec!.design,
        rules: ruleChange({ check: false }),
      } as Spec['design']);
      const result = run(built, { project });
      expect(result.findings).toEqual([]);
      expect(result.skipped).toEqual([
        expect.objectContaining({ check: 'edge-crowded', reason: 'not-audited' }),
      ]);
    });
  });

  it('gives nothing for a container with a single audited marking far from both edges', () => {
    const built = leaves(UI, { a: R(500, 300, 200, 100) });
    expect(run(built).findings).toEqual([]);
  });
});

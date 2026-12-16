import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODEL_MESSAGE_TEMPLATES, fillTemplate } from '../../../../src/model/messages';
import type { ModelMessage } from '../../../../src/model/modelMessage';
import type { ComponentDrawings, Project, Rect, Spec } from '../../../../src/model';
import {
  hasChildren,
  type SceneNode,
  type TextNode,
} from '../../../../src/model/components/scene';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignAudit } from '../../../../src/model/design/audit/types';
import { modelMessagesPtBR } from '../../../../src/i18n/modelMessages';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, libraryOnly, type Built, type InstanceSpec } from './support';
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

// The audit's finding and skip text as model messages (stage #3637, phase A1, decision 4): every `message`, `hint`
// and skip `message` equals the English text of a catalog message, so the MCP answers do not move.

/** Words of ours that vary (an axis, an edge, a side): they are variant codes, never a parameter. */
const OUR_WORDS = new Set([
  'horizontal',
  'vertical',
  'left',
  'right',
  'top',
  'bottom',
  'middle',
  'center',
  'x',
  'y',
]);

function expectMessage(shown: string, m: ModelMessage | undefined): void {
  expect(m, shown).toBeDefined();
  expect(shown).toBe(m!.text);
  expect(Object.hasOwn(MODEL_MESSAGE_TEMPLATES, m!.code), m!.code).toBe(true);
  const template =
    MODEL_MESSAGE_TEMPLATES[m!.code as keyof typeof MODEL_MESSAGE_TEMPLATES];
  expect(fillTemplate(template, m!.params)).toBe(m!.text);
  expect(m!.code.startsWith('design.')).toBe(true);
  for (const value of Object.values(m!.params)) {
    expect(OUR_WORDS.has(String(value)), `${m!.code} holds "${String(value)}"`).toBe(
      false,
    );
  }
}

function expectAudit(audit: DesignAudit): void {
  for (const f of audit.findings) {
    expectMessage(f.message, f.messageText);
    expectMessage(f.hint, f.hintText);
  }
  for (const s of audit.skipped) expectMessage(s.message, s.messageText);
  for (const e of audit.library.entries ?? []) {
    for (const f of e.findings) {
      expectMessage(f.message, f.messageText);
      expectMessage(f.hint, f.hintText);
    }
    if (e.sizesText !== undefined) expectMessage(e.sizesText.text, e.sizesText);
  }
}

// Scenarios -----------------------------------------------------------------------------------------------------
// Each scenario builds the smallest model-level screen (the helpers of `support.ts` and `scenes.ts`, the setups of the
// per-check tests of this folder) that makes one check produce one message variant. Everything runs in the node
// environment of the `model` project: no wasm, no MCP fixture runner.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks')!;
const ROOT = R(0, 0, 1280, 800);

type Rules = NonNullable<NonNullable<Spec['design']>['rules']>;

/** The project with the `design` section of the first library replaced by a function of the current one. */
function withDesign(
  project: Project,
  edit: (d: Spec['design']) => Spec['design'],
): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null
        ? { ...s, spec: { ...s.spec, design: edit(s.spec.design) } }
        : s,
    ),
  };
}

/** The project with extra `design.rules` entries (a library that changes a rule). */
const withRules = (
  project: Project,
  rules: readonly Record<string, unknown>[],
): Project =>
  withDesign(project, (d) => ({
    ...d,
    rules: [...(d?.rules ?? []), ...rules] as unknown as Rules,
  }));

const audit = (built: Built, checks: readonly string[], project?: Project): DesignAudit =>
  auditContainer(project ?? built.project, built.containerId, {
    drawings: built.drawings,
    catalog: built.catalog,
    checks,
  });

// spacing ---------------------------------------------------------------------------------------------------------

function leaves(lib: ScreenLibrary, rects: Readonly<Record<string, Rect>>): Built {
  const type = lib.id === 'ui' ? 'ui/button' : 'blocks/action';
  return buildScreen(
    lib,
    Object.entries(rects).map(([key, rect]) => ({ key, type, rect })),
  );
}

/** A column of 40-high leaves separated by the given gaps. */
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

/** A row of 40-wide leaves separated by the given gaps. */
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

/** Several `ui/column` holders, each with two leaves 14 apart laid out by the slot (a gap the library made). */
function slotHolders(count: number): Built {
  const instances: InstanceSpec[] = [];
  for (let h = 0; h < count; h++) {
    instances.push({ key: `h${h}`, type: 'ui/column', rect: R(h * 420, 0, 400, 300) });
    instances.push({
      key: `h${h}a`,
      type: 'ui/button',
      parent: `h${h}`,
      slot: 'items',
      rect: R(h * 420, 0, 100, 40),
    });
    instances.push({
      key: `h${h}b`,
      type: 'ui/button',
      parent: `h${h}`,
      slot: 'items',
      rect: R(h * 420, 54, 100, 40),
    });
  }
  return buildScreen(UI, instances);
}

/** Two groups of two leaves, each group in a holder: `inside` is the gap in a group, `outside` the one between them. */
function groups(inside: number, outside: number, arrangement: 'column' | 'row'): Built {
  const size = 40 + inside + 40;
  const box = (i: number): Rect =>
    arrangement === 'column'
      ? R(20, 20 + i * (size + outside), 100, size)
      : R(20 + i * (size + outside), 20, size, 40);
  const leaf = (key: string, parent: string, i: number, j: number): InstanceSpec => {
    const b = box(i);
    const at = (arrangement === 'column' ? b.y : b.x) + j * (40 + inside);
    return {
      key,
      type: 'ui/button',
      parent,
      slot: 'items',
      rect: arrangement === 'column' ? R(20, at, 100, 40) : R(at, 20, 40, 40),
    };
  };
  return buildScreen(UI, [
    { key: 'g0', type: 'ui/column', rect: box(0) },
    leaf('g0a', 'g0', 0, 0),
    leaf('g0b', 'g0', 0, 1),
    { key: 'g1', type: 'ui/column', rect: box(1) },
    leaf('g1a', 'g1', 1, 0),
    leaf('g1b', 'g1', 1, 1),
  ]);
}

// edge-crowded ----------------------------------------------------------------------------------------------------

function patchTexts(node: SceneNode, style: Partial<TextNode['style']>): SceneNode {
  if (node.type === 'text') return { ...node, style: { ...node.style, ...style } };
  if (!hasChildren(node)) return node;
  return {
    ...node,
    children: node.children.map((c) => patchTexts(c, style)),
  } as SceneNode;
}

/** A full-width `ui/text` ("Hello team"), flush with both edges, its drawn text aligned as given. */
function flushText(align: 'left' | 'right'): Built {
  const built = buildScreen(UI, [
    {
      key: 't',
      type: 'ui/text',
      rect: R(0, 20, 1280, 40),
      values: { text: 'Hello team' },
    },
  ]);
  const id = built.ids.t!;
  const drawing = built.drawings.get(id)!;
  const drawings = new Map(built.drawings);
  drawings.set(id, {
    ...drawing,
    root: patchTexts(drawing.root, { align }) as typeof drawing.root,
  });
  return { ...built, drawings };
}

// alignment -------------------------------------------------------------------------------------------------------

/** Top-level leaves at the given rectangles in units of a tenth (the density of 10 makes 0.5 a whole pixel). */
function alignedLeaves(rects: Readonly<Record<string, Rect>>): Built {
  return buildScreen(
    UI,
    Object.entries(rects).map(([key, r]) => ({
      key,
      type: 'ui/button',
      rect: R(r.x * 10, r.y * 10, r.width * 10, r.height * 10),
    })),
    { density: 10 },
  );
}

// text checks -----------------------------------------------------------------------------------------------------

/** A marking with one text per size, stacked. */
const sizes = (key: string, list: readonly number[]): SceneSpec => ({
  key,
  children: list.map((fontSize, i) =>
    text(`t${i}`, `Text ${fontSize}`, { at: [0, i * 20], style: { fontSize } }),
  ),
});

// accessibility ---------------------------------------------------------------------------------------------------

/** Two buttons 100 x 16 units, one above the other with no gap: too small, and in the way of each other. */
const smallButtons: readonly InstanceSpec[] = [
  { key: 'root', type: 'ui/screen', rect: ROOT },
  { key: 'a', type: 'ui/button', parent: 'root', rect: R(20, 20, 100, 16) },
  { key: 'b', type: 'ui/button', parent: 'root', rect: R(20, 36, 100, 16) },
];

/** The project with the touch area of the first library measured in the given mode, with or without the spacing exception. */
const withTouch = (
  project: Project,
  mode: 'visual' | 'expanded',
  spacing: boolean,
): Project => ({
  ...project,
  specializations: project.specializations.map((s) =>
    s.spec === null
      ? s
      : {
          ...s,
          spec: {
            ...s.spec,
            accessibility: { touchTarget: { width: 24, height: 24, mode, spacing } },
          },
        },
  ),
});

/** The icon button of `ui` with a part named by a second field, in a copy of the library in memory. */
function withIconButtonPart(project: Project): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) => {
      if (i !== 0 || s.spec === null) return s;
      return {
        ...s,
        spec: {
          ...s.spec,
          layers: s.spec.layers.map((layer) => ({
            ...layer,
            annotationTypes: layer.annotationTypes.map((t) =>
              t.id === 'icon-button'
                ? {
                    ...t,
                    accessibility: {
                      ...t.accessibility,
                      parts: [
                        { id: 'badge', when: 'icon', label: { fields: ['label'] } },
                      ],
                    },
                  }
                : t,
            ),
          })),
        },
      } as typeof s;
    }),
  };
}

interface Scenario {
  readonly name: string;
  readonly run: () => DesignAudit;
}

const SCENARIOS: readonly Scenario[] = [
  // spacing-off-scale
  {
    name: 'spacing-off-scale vertical, both steps',
    run: () => audit(columnWithGaps(UI, [14]), ['spacing-off-scale']),
  },
  {
    name: 'spacing-off-scale horizontal, both steps',
    run: () => audit(rowWithGaps(UI, [10]), ['spacing-off-scale']),
  },
  {
    name: 'spacing-off-scale vertical, one step (below the smallest)',
    run: () => audit(columnWithGaps(UI, [2]), ['spacing-off-scale']),
  },
  {
    name: 'spacing-off-scale horizontal, one step (below the smallest)',
    run: () => audit(rowWithGaps(UI, [2]), ['spacing-off-scale']),
  },
  {
    name: 'spacing-off-scale from the library slot (hintSlot)',
    run: () => audit(slotHolders(3), ['spacing-off-scale']),
  },
  // spacing-inconsistent
  {
    name: 'spacing-inconsistent vertical, one off',
    run: () => audit(columnWithGaps(UI, [12, 16, 12]), ['spacing-inconsistent']),
  },
  {
    name: 'spacing-inconsistent horizontal, one off',
    run: () => audit(rowWithGaps(UI, [12, 16, 12]), ['spacing-inconsistent']),
  },
  {
    name: 'spacing-inconsistent vertical, many off',
    run: () => audit(columnWithGaps(UI, [12, 16, 12, 16, 12]), ['spacing-inconsistent']),
  },
  {
    name: 'spacing-inconsistent horizontal, many off',
    run: () => audit(rowWithGaps(UI, [12, 16, 12, 16, 12]), ['spacing-inconsistent']),
  },
  // spacing-proximity
  {
    name: 'spacing-proximity vertical',
    run: () => audit(groups(8, 8, 'column'), ['spacing-proximity']),
  },
  {
    name: 'spacing-proximity horizontal',
    run: () => audit(groups(8, 8, 'row'), ['spacing-proximity']),
  },
  // edge-crowded
  {
    name: 'edge-crowded content on the left',
    run: () => audit(leaves(UI, { a: R(10, 20, 100, 40) }), ['edge-crowded']),
  },
  {
    name: 'edge-crowded content on the right',
    run: () => audit(leaves(UI, { a: R(1170, 20, 100, 40) }), ['edge-crowded']),
  },
  {
    name: 'edge-crowded text on the left',
    run: () => audit(flushText('left'), ['edge-crowded']),
  },
  {
    name: 'edge-crowded text on the right',
    run: () => audit(flushText('right'), ['edge-crowded']),
  },
  // alignment-near-miss: a column (left, center, right) and a row (top, middle, bottom)
  {
    name: 'alignment-near-miss left',
    run: () =>
      audit(
        alignedLeaves({ a: R(10, 2, 10, 4), b: R(12, 8, 10, 4), c: R(10, 14, 10, 4) }),
        ['alignment-near-miss'],
      ),
  },
  {
    name: 'alignment-near-miss center',
    run: () =>
      audit(
        leaves(UI, {
          a: R(100, 20, 100, 40),
          b: R(120, 80, 60, 40),
          c: R(112, 140, 80, 40),
        }),
        ['alignment-near-miss'],
      ),
  },
  {
    name: 'alignment-near-miss right',
    run: () =>
      audit(
        leaves(UI, {
          a: R(100, 20, 100, 40),
          b: R(60, 80, 138, 40),
          c: R(120, 140, 80, 40),
        }),
        ['alignment-near-miss'],
      ),
  },
  {
    name: 'alignment-near-miss top',
    run: () =>
      audit(
        leaves(UI, {
          a: R(20, 100, 100, 40),
          b: R(140, 102, 100, 40),
          c: R(260, 100, 100, 40),
        }),
        ['alignment-near-miss'],
      ),
  },
  {
    name: 'alignment-near-miss middle',
    run: () =>
      audit(
        leaves(UI, {
          a: R(20, 100, 100, 40),
          b: R(140, 97, 100, 50),
          c: R(260, 95, 100, 50),
        }),
        ['alignment-near-miss'],
      ),
  },
  {
    name: 'alignment-near-miss bottom',
    run: () =>
      audit(
        leaves(UI, {
          a: R(20, 100, 100, 40),
          b: R(140, 90, 100, 52),
          c: R(260, 80, 100, 60),
        }),
        ['alignment-near-miss'],
      ),
  },
  // overlap
  {
    name: 'overlap',
    run: () =>
      audit(leaves(UI, { a: R(10, 10, 100, 40), b: R(60, 30, 100, 40) }), ['overlap']),
  },
  // primary-action-count
  {
    name: 'primary-action-count',
    run: () =>
      audit(
        buildScreen(UI, [
          {
            key: 'p1',
            type: 'ui/button',
            rect: R(16, 20, 100, 40),
            values: { variant: 'primary' },
          },
          {
            key: 'p2',
            type: 'ui/button',
            rect: R(16, 80, 100, 40),
            values: { variant: 'primary' },
          },
        ]),
        ['primary-action-count'],
      ),
  },
  // text checks
  {
    name: 'contrast-low',
    run: () =>
      auditOf(
        sceneScreen(UI, [
          { key: 'a', children: [text('t', 'Faint', { color: '#777777' })] },
        ]),
        ['contrast-low'],
      ),
  },
  {
    name: 'contrast-parts-low border, fill and icon',
    run: () => {
      const light = '#dddddd';
      return auditOf(
        sceneScreen(UI, [
          {
            key: 'a',
            children: [],
            rootPaint: { stroke: { paints: [solid(light)], width: 1 } },
          },
          { key: 'b', children: [], rootPaint: { fills: [solid('#f0f0f0')] } },
          {
            key: 'c',
            children: [path('i', { stroke: { paints: [solid(light)] } })],
          },
        ]),
        ['contrast-parts-low'],
      );
    },
  },
  {
    name: 'skip backdrop-unknown, one control',
    run: () =>
      auditOf(
        sceneScreen(UI, [
          {
            key: 'a',
            children: [],
            rootPaint: { fills: [gradient('#000000', '#ffffff')] },
          },
        ]),
        ['contrast-parts-low'],
      ),
  },
  {
    name: 'skip backdrop-unknown, many controls',
    run: () =>
      auditOf(
        sceneScreen(UI, [
          { key: 'a', children: [], rootPaint: { fills: [gradient('#000', '#fff')] } },
          { key: 'b', children: [], rootPaint: { fills: [gradient('#000', '#fff')] } },
        ]),
        ['contrast-parts-low'],
      ),
  },
  {
    name: 'text-too-small',
    run: () => auditOf(sceneScreen(UI, [sizes('a', [14, 9])]), ['text-too-small']),
  },
  {
    name: 'type-scale count',
    run: () =>
      auditOf(sceneScreen(BLOCKS, [sizes('a', [10, 11, 12, 13, 14])]), ['type-scale']),
  },
  {
    name: 'type-scale role',
    run: () => auditOf(sceneScreen(UI, [sizes('a', [14, 13, 12])]), ['type-scale']),
  },
  // accessibility
  {
    name: 'touch-target-small and touch-target-small blocked',
    run: () => {
      const built = buildScreen(UI, [
        ...smallButtons,
        { key: 'far', type: 'ui/button', parent: 'root', rect: R(600, 400, 100, 16) },
      ]);
      return audit(built, ['touch-target-small']);
    },
  },
  {
    // A small target passes when the circle around it is free; with the spacing exception off it is a plain finding.
    name: 'touch-target-small without the spacing exception',
    run: () => {
      const built = buildScreen(UI, smallButtons);
      return audit(
        built,
        ['touch-target-small'],
        withTouch(built.project, 'visual', false),
      );
    },
  },
  {
    name: 'touch-target-overlap',
    run: () => {
      const built = buildScreen(UI, smallButtons);
      return audit(
        built,
        ['touch-target-overlap'],
        withTouch(built.project, 'expanded', true),
      );
    },
  },
  {
    name: 'accessible-label-missing on the control',
    run: () => {
      const built = buildScreen(UI, [
        { key: 'root', type: 'ui/screen', rect: ROOT },
        { key: 'i', type: 'ui/icon-button', parent: 'root', rect: R(20, 20, 48, 48) },
      ]);
      return audit(built, ['accessible-label-missing']);
    },
  },
  {
    name: 'accessible-label-missing on a part',
    run: () => {
      const built = buildScreen(UI, [
        { key: 'root', type: 'ui/screen', rect: ROOT },
        {
          key: 'i',
          type: 'ui/icon-button',
          parent: 'root',
          rect: R(20, 20, 48, 48),
          values: { icon: 'close' },
        },
      ]);
      return audit(
        built,
        ['accessible-label-missing'],
        withIconButtonPart(built.project),
      );
    },
  },
  // skips
  {
    name: 'skip no-instances',
    run: () => {
      const { project, drawings, containerId } = libraryOnly(UI);
      return auditContainer(project, containerId, { drawings });
    },
  },
  {
    name: 'skip off',
    run: () => {
      const built = columnWithGaps(UI, [14]);
      const project = withRules(built.project, [
        { overrides: 'spacing.scale', off: true, reason: 'The library spaces by hand.' },
      ]);
      return audit(built, ['spacing-off-scale'], project);
    },
  },
  {
    name: 'skip not-audited',
    run: () => {
      const built = columnWithGaps(UI, [14]);
      const project = withRules(built.project, [
        {
          overrides: 'spacing.scale',
          check: false,
          reason: 'The library checks it itself.',
        },
      ]);
      return audit(built, ['spacing-off-scale'], project);
    },
  },
  {
    name: 'skip backdrop-unknown, one text',
    run: () =>
      auditOf(
        sceneScreen(UI, [
          {
            key: 'a',
            children: [
              rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
              text('t', 'Over', { color: '#777777' }),
            ],
          },
        ]),
        ['contrast-low'],
      ),
  },
  {
    name: 'skip backdrop-unknown, many texts',
    run: () =>
      auditOf(
        sceneScreen(UI, [
          {
            key: 'a',
            children: [
              rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
              text('t1', 'Over', { color: '#777777' }),
              text('t2', 'Also', { color: '#777777', at: [0, 30] }),
            ],
          },
        ]),
        ['contrast-low'],
      ),
  },
  {
    name: 'skip unknown-input, primary actions',
    run: () => {
      const built = buildScreen(UI, [
        {
          key: 'p1',
          type: 'ui/button',
          rect: R(16, 20, 100, 40),
          values: { variant: 'primary' },
        },
        {
          key: 'p2',
          type: 'ui/button',
          rect: R(16, 80, 100, 40),
          values: { variant: 'primary' },
        },
      ]);
      return audit(built, ['primary-action-count'], withoutActions(built.project));
    },
  },
  {
    name: 'library sizes, the default drawing of a type brings the only large size',
    run: () => {
      const children = [10, 12, 14, 16, 20, 24].map((n, i) =>
        text(`t${i}`, `Text ${n}`, { style: { fontSize: n } }),
      );
      const built = sceneScreen(UI, [{ key: 'a', children }]);
      return auditContainer(built.project, built.containerId, {
        drawings: built.drawings,
        catalog: built.catalog,
        checks: ['type-scale'],
        drawStock: (p: Project): ComponentDrawings =>
          new Map(
            p.markings
              .filter((m) => m.id.startsWith('stock:'))
              .map((m) => [
                m.id,
                drawingOf(
                  m.id,
                  [text('s0', 'Text 20', { style: { fontSize: 20 } })],
                  m.rect,
                  new Map(),
                  {},
                ),
              ]),
          ),
      });
    },
  },
  {
    name: 'skip unknown-input, type roles',
    run: () =>
      auditOf(sceneScreen(BLOCKS, [sizes('a', [10, 11, 12, 13, 14])]), ['type-scale']),
  },
];

/** The project with the declared primary actions and the emphasis field of `ui/button` removed (nothing to infer). */
function withoutActions(project: Project): Project {
  return {
    ...project,
    specializations: project.specializations.map((s, i) =>
      i === 0 && s.spec !== null
        ? {
            ...s,
            spec: {
              ...s.spec,
              design: { ...s.spec.design, actions: undefined },
              layers: s.spec.layers.map((layer) => ({
                ...layer,
                annotationTypes: layer.annotationTypes.map((t) => ({
                  ...t,
                  usage: undefined,
                  fields: t.fields.filter((f) => f.key !== 'variant'),
                })),
              })),
            },
          }
        : s,
    ),
  } as Project;
}

const codesOf = (a: DesignAudit): string[] => [
  ...a.findings.flatMap((f) => [f.messageText.code, f.hintText.code]),
  ...a.skipped.map((s) => s.messageText.code),
  ...(a.library.entries ?? []).flatMap((e) => [
    ...e.findings.flatMap((f) => [f.messageText.code, f.hintText.code]),
    ...(e.sizesText === undefined ? [] : [e.sizesText.code]),
  ]),
];

describe('the audit messages at model level', () => {
  it.each(SCENARIOS.map((s) => [s.name, s] as const))(
    '%s: every message is the model message of its text',
    (_name, scenario) => {
      const a = scenario.run();
      expectAudit(a);
      expect(a.findings.length + a.skipped.length).toBeGreaterThan(0);
    },
  );

  it('produces every design code of the catalog across the scenarios', () => {
    const seen = new Set<string>();
    for (const scenario of SCENARIOS)
      for (const code of codesOf(scenario.run())) seen.add(code);
    const catalog = Object.keys(MODEL_MESSAGE_TEMPLATES).filter((c) =>
      c.startsWith('design.'),
    );
    expect([...seen].sort()).toEqual(catalog.sort());
  });
});

describe('the catalog', () => {
  const codes = Object.keys(MODEL_MESSAGE_TEMPLATES).filter((c) =>
    c.startsWith('design.'),
  );

  it('has a pt-BR text with the same parameters for every design code', () => {
    const names = (text: string): string[] =>
      [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
    expect(codes.length).toBeGreaterThan(30);
    for (const code of codes) {
      const pt = (modelMessagesPtBR as Record<string, string>)[`model.${code}`];
      expect(pt, code).toBeTypeOf('string');
      expect(names(pt!), code).toEqual(
        names(MODEL_MESSAGE_TEMPLATES[code as keyof typeof MODEL_MESSAGE_TEMPLATES]),
      );
    }
  });

  it('is the whole set of codes the audit modules write', () => {
    const dir = join(__dirname, '../../../../src/model/design/audit');
    const written = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const source = readFileSync(join(dir, file), 'utf8');
      for (const m of source.matchAll(/'(design\.[\w.-]+)'/g)) written.add(m[1]!);
    }
    for (const code of written) expect(codes, code).toContain(code);
  });
});

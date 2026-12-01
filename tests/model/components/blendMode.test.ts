// `blendMode` (component formatVersion 4, stage #3131, FB1): one of the 16 CSS `mix-blend-mode` values on
// any node, a literal or an expression. Drawing only: the scene node carries `blendMode` (absent = `normal`);
// whoever draws mixes the node's shapes with what the component drawings painted before.
import { describe, expect, it } from 'vitest';
import {
  BLEND_MODES,
  COMPONENT_FORMAT,
  type ComponentFile,
  type FieldValues,
  type ResolvedComponent,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { splitOverlay } from '../../../src/model/components/overlay';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import {
  type FrameNode,
  type SceneNode,
  walk,
} from '../../../src/model/components/scene';

type Raw = Record<string, unknown>;

const V4 = 'only allowed with formatVersion 4';

const ALL_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];

function file(template: unknown, version = 4, extra: Raw = {}): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    ...extra,
    template,
  };
}

const node = (type: string, extra: Raw = {}): Raw => ({
  type,
  width: 50,
  height: 20,
  ...(type === 'text' ? { text: 'a' } : {}),
  ...extra,
});

const root = (children: Raw[], extra: Raw = {}): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children,
  ...extra,
});

function parse(template: Raw, extra: Raw = {}): ComponentFile {
  const r = parseComponent(file(template, 4, extra));
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.component;
}

function run(component: ComponentFile, values: FieldValues = {}) {
  return instantiate(
    component,
    values,
    { x: 0, y: 0, width: 200, height: 100 },
    { measure: approximateMeasurer },
  );
}

const kids = (drawn: { root: SceneNode }): readonly SceneNode[] =>
  (drawn.root as FrameNode).children;

/** The `i`th child of the root (it fails the test when missing). */
function kid(drawn: { root: SceneNode }, i = 0): SceneNode {
  const found = kids(drawn)[i];
  if (found === undefined) throw new Error(`no child ${i}`);
  return found;
}

const childOf = (frame: FrameNode, i: number): SceneNode => {
  const found = frame.children[i];
  if (found === undefined) throw new Error(`no child ${i}`);
  return found;
};

describe('blendMode in the validator', () => {
  it('lists the 16 CSS mix-blend-mode values', () => {
    expect([...BLEND_MODES]).toEqual(ALL_MODES);
  });

  it('is valid with each of the 16 literals, on every node type', () => {
    for (const mode of ALL_MODES) {
      for (const type of ['frame', 'rect', 'ellipse', 'text', 'path', 'icon', 'image']) {
        const extra =
          type === 'path'
            ? { d: 'M0 0L10 10' }
            : type === 'icon'
              ? { name: 'check' }
              : type === 'image'
                ? { src: 'a.png' }
                : {};
        expect(
          validateComponent(
            file(root([node(type, { blendMode: mode, ...extra })])),
          ).filter((e) => e.includes('blendMode')),
        ).toEqual([]);
      }
    }
  });

  it('accepts an expression', () => {
    for (const value of [
      { $field: 'mode' },
      { $if: { $field: 'dark' }, then: 'screen', else: 'multiply' },
    ])
      expect(validateComponent(file(root([node('rect', { blendMode: value })])))).toEqual(
        [],
      );
  });

  it('a literal outside the set fails with the list, at the key path', () => {
    const errors = validateComponent(
      file(root([node('rect', { blendMode: 'plus-lighter' })])),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(
      /^template\.children\[0\]\.blendMode: expected one of: normal, multiply, screen, /,
    );
  });

  it('a non-string literal fails too', () => {
    expect(validateComponent(file(root([node('rect', { blendMode: 3 })])))).toHaveLength(
      1,
    );
  });

  it('is valid on the template root', () => {
    expect(validateComponent(file(root([], { blendMode: 'multiply' })))).toEqual([]);
  });

  it('formatVersion 1 to 3 gives the version error at the key path', () => {
    for (const version of [1, 2, 3]) {
      expect(
        validateComponent(file(root([node('rect', { blendMode: 'multiply' })]), version)),
      ).toEqual([`template.children[0].blendMode: ${V4}`]);
    }
  });

  it('is valid on a repeat and on a component node', () => {
    const repeat = {
      type: 'repeat',
      field: 'rows',
      blendMode: 'multiply',
      template: node('frame', { layout: { type: 'row' } }),
    };
    expect(
      validateComponent(file(root([repeat]))).filter((e) => /blendMode/.test(e)),
    ).toEqual([]);
    const inner = { type: 'component', id: 'chip', width: 20, height: 10 };
    expect(
      validateComponent(file(root([{ ...inner, blendMode: 'screen' }]))).filter((e) =>
        /blendMode/.test(e),
      ),
    ).toEqual([]);
    expect(
      validateComponent(file(root([{ ...inner, blendMode: 'bogus' }]))).filter((e) =>
        /blendMode/.test(e),
      ),
    ).toHaveLength(1);
  });
});

describe('blendMode in the scene', () => {
  it('a literal reaches the scene node of every drawing node', () => {
    const drawn = run(
      parse(
        root([
          node('rect', { blendMode: 'multiply' }),
          node('ellipse', { blendMode: 'screen' }),
          node('text', { blendMode: 'color-dodge' }),
          node('frame', { blendMode: 'luminosity' }),
        ]),
      ),
    );
    expect(kids(drawn).map((n) => n.blendMode)).toEqual([
      'multiply',
      'screen',
      'color-dodge',
      'luminosity',
    ]);
  });

  it('normal and an absent key leave the field out', () => {
    const drawn = run(parse(root([node('rect', { blendMode: 'normal' }), node('rect')])));
    for (const child of kids(drawn)) expect(child).not.toHaveProperty('blendMode');
  });

  it('the root carries its mode', () => {
    const drawn = run(parse(root([node('rect')], { blendMode: 'multiply' })));
    expect(drawn.root.blendMode).toBe('multiply');
  });

  it('is its own value: a child with no key does not copy the parent (the renderer inherits)', () => {
    const drawn = run(
      parse(
        root([
          node('frame', {
            blendMode: 'multiply',
            layout: { type: 'none' },
            children: [node('rect'), node('rect', { blendMode: 'screen' })],
          }),
        ]),
      ),
    );
    const outer = kid(drawn) as FrameNode;
    expect(outer.blendMode).toBe('multiply');
    expect(childOf(outer, 0)).not.toHaveProperty('blendMode');
    expect(childOf(outer, 1).blendMode).toBe('screen');
  });

  it('an inner normal stays unset, so it inherits the outer mode at draw time', () => {
    const drawn = run(
      parse(
        root([
          node('frame', {
            blendMode: 'multiply',
            layout: { type: 'none' },
            children: [node('rect', { blendMode: 'normal' })],
          }),
        ]),
      ),
    );
    const outer = kid(drawn) as FrameNode;
    expect(childOf(outer, 0)).not.toHaveProperty('blendMode');
  });

  it('an expression resolves from a field', () => {
    const c = parse(root([node('rect', { blendMode: { $field: 'mode' } })]));
    expect(kid(run(c, { mode: 'overlay' })).blendMode).toBe('overlay');
    expect(kid(run(c, { mode: 'normal' }))).not.toHaveProperty('blendMode');
  });

  it('an invalid expression value warns and draws normal', () => {
    const c = parse(root([node('rect', { blendMode: { $field: 'mode' } })]));
    const drawn = run(c, { mode: 'plus-lighter' });
    expect(drawn.warnings).toContain('invalid value in blendMode: plus-lighter');
    expect(kid(drawn)).not.toHaveProperty('blendMode');
    const numeric = run(c, { mode: 4 });
    expect(numeric.warnings).toContain('invalid value in blendMode: 4');
  });

  it('an empty expression value is normal with no warning', () => {
    const c = parse(root([node('rect', { blendMode: { $field: 'mode' } })]));
    const drawn = run(c, {});
    expect(drawn.warnings.filter((w) => w.includes('blendMode'))).toEqual([]);
    expect(kid(drawn)).not.toHaveProperty('blendMode');
  });

  it('does not change the layout or the size of the drawing', () => {
    const plain = run(parse(root([node('rect')])));
    const blended = run(parse(root([node('rect', { blendMode: 'multiply' })])));
    const strip = (n: SceneNode): unknown => {
      const rest: Record<string, unknown> = { ...n };
      delete rest.blendMode;
      if ('children' in n) rest.children = n.children.map(strip);
      return rest;
    };
    expect(strip(blended.root)).toEqual(strip(plain.root));
  });
});

describe('blendMode on a repeat', () => {
  const component = (repeat: Raw): ComponentFile =>
    parse(
      root([
        {
          type: 'repeat',
          field: 'rows',
          template: node('frame', {
            layout: { type: 'row' },
            children: [
              {
                type: 'text',
                text: { $field: 'label' },
                width: 'hug',
              },
            ],
          }),
          ...repeat,
        },
      ]),
    );

  it('the generated frame inherits it', () => {
    const drawn = run(component({ blendMode: 'multiply' }), {
      rows: [{ label: 'a' }, { label: 'b' }],
    });
    const frame = kid(drawn) as FrameNode;
    expect(frame.type).toBe('frame');
    expect(frame.blendMode).toBe('multiply');
  });

  it('a repeat with no key draws no mode', () => {
    const drawn = run(component({}), { rows: [{ label: 'a' }] });
    expect(kid(drawn)).not.toHaveProperty('blendMode');
  });
});

describe('blendMode on a component node', () => {
  const chip = {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'chip',
    name: 'Chip',
    size: { width: 60, height: 24 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      fill: '#ff0000',
      children: [],
    },
  } as unknown as ComponentFile;

  const chipWithMode = {
    ...chip,
    template: { ...(chip.template as object), blendMode: 'screen' },
  } as unknown as ComponentFile;

  function outer(node: Raw, inner: ComponentFile): ComponentFile {
    const resolved: Record<string, ResolvedComponent> = {
      chip: { component: inner, fields: [] },
    };
    return {
      ...parse(root([{ type: 'component', id: 'chip', width: 60, height: 24, ...node }])),
      resolvedComponents: resolved,
    };
  }

  it('reaches the embedded drawing', () => {
    const drawn = run(outer({ blendMode: 'multiply' }, chip));
    expect(kid(drawn).blendMode).toBe('multiply');
  });

  it('the inner root keeps its own non-normal mode (the nearest one wins)', () => {
    const drawn = run(outer({ blendMode: 'multiply' }, chipWithMode));
    expect(kid(drawn).blendMode).toBe('screen');
  });

  it('a node with no mode draws the inner root as it is', () => {
    expect(kid(run(outer({}, chip)))).not.toHaveProperty('blendMode');
    expect(kid(run(outer({}, chipWithMode))).blendMode).toBe('screen');
  });
});

describe('blendMode on a slot', () => {
  const slotWith = (extra: Raw, fallbackExtra: Raw = {}): ComponentFile =>
    parse(
      root([
        {
          type: 'slot',
          id: 'content',
          width: 100,
          height: 40,
          fallback: {
            type: 'frame',
            ...fallbackExtra,
            children: [node('rect', { fill: '#ff0000' })],
          },
          ...extra,
        },
      ]),
    );

  const fallbackOf = (drawn: { root: SceneNode }): SceneNode => {
    const found = kids(drawn).find((n) => n.name !== 'content' && n.type === 'frame');
    if (found === undefined) throw new Error('no fallback drawn');
    return found;
  };

  it('reaches the default content of an empty slot', () => {
    expect(fallbackOf(run(slotWith({ blendMode: 'multiply' }))).blendMode).toBe(
      'multiply',
    );
  });

  it("the fallback's own mode stays on its node, nearer than the slot's (the nearest one wins)", () => {
    const drawn = fallbackOf(
      run(slotWith({ blendMode: 'multiply' }, { blendMode: 'screen' })),
    ) as FrameNode;
    expect(drawn.blendMode).toBe('multiply');
    expect(childOf(drawn, 0).blendMode).toBe('screen');
  });

  it('a slot with no mode draws the fallback as it is', () => {
    expect(fallbackOf(run(slotWith({}))).blendMode).toBeUndefined();
  });
});

describe('blendMode and the overlay split', () => {
  it('the overlay copy of an ancestor keeps its mode while it drops its paint', () => {
    const drawn = run(
      parse(
        root([
          node('frame', {
            name: 'mid',
            blendMode: 'multiply',
            fill: '#00ff00',
            layout: { type: 'none' },
            children: [
              node('rect', { name: 'top', overlay: true, blendMode: 'screen' }),
              node('rect', { name: 'under' }),
            ],
          }),
        ]),
      ),
    );
    const { base, overlay } = splitOverlay(drawn.root as FrameNode);
    const named = (tree: SceneNode, name: string) =>
      [...walk(tree)].find((n) => n.name === name);
    expect(named(base, 'mid')?.blendMode).toBe('multiply');
    expect(overlay).toBeDefined();
    const mid = named(overlay as SceneNode, 'mid');
    expect(mid?.blendMode).toBe('multiply');
    expect(mid?.fills).toEqual([]);
    expect(named(overlay as SceneNode, 'top')?.blendMode).toBe('screen');
  });
});

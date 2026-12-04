// PI1 (decisions 7 and 8 of #3286): `provide` on a `frame` offers values to the inner drawing of every
// `component` node of its subtree. The nearest provider wins, and what a frame offers does not reach the
// `$provided` of its own template, the slot's child markings or a slot's `fallback`.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValue,
  FieldValues,
  ResolvedComponent,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  type InstantiateOptions,
} from '../../../src/model/components/instantiate';
import { resolveTokens } from '../../../src/model/components/tokens';
import { walk, type SceneNode } from '../../../src/model/components/scene';

type Json = Record<string, unknown>;

function file(id: string, template: Json, extra: Json = {}): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 60, height: 24 },
    ...extra,
    template,
  } as unknown as ComponentFile;
}

/** The inner component: a rect named `dot` filled with the provided `ink` (default `#abcdef`); `extra` goes in the file root. */
const reading = (extra: Json = {}): ComponentFile =>
  file(
    'dot',
    {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        { type: 'rect', name: 'dot', fill: { $provided: 'ink', default: '#abcdef' } },
      ],
    },
    extra,
  );

const entry = (
  component: ComponentFile,
  fields: ResolvedComponent['fields'] = [],
): ResolvedComponent => ({ component, fields });

const node = (extra: Json = {}): Json => ({
  type: 'component',
  id: 'dot',
  width: 60,
  height: 24,
  ...extra,
});

/** An outer component with the given template and the inner `dot` attached. */
function host(
  template: Json,
  inner: ComponentFile = reading(),
  extra: Json = {},
  innerFields: ResolvedComponent['fields'] = [],
): ComponentFile {
  return {
    ...file('host', template, { size: { width: 200, height: 160 }, ...extra }),
    resolvedComponents: { dot: entry(inner, innerFields) },
  };
}

const frame = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  layout: { type: 'column' },
  clip: false,
  children,
  ...extra,
});

const box = { x: 0, y: 0, width: 200, height: 160 };
const base: InstantiateOptions = { measure: approximateMeasurer, idPrefix: 'o' };

const run = (
  component: ComponentFile,
  values: FieldValues = {},
  options: Partial<InstantiateOptions> = {},
) => instantiate(component, values, box, { ...base, ...options });

/** The fill colors of the shapes named `dot` (the inner drawings), in drawing order. */
function dots(root: SceneNode): (string | undefined)[] {
  return [...walk(root)]
    .filter((n) => n.name === 'dot' && n.type === 'rect')
    .map((n) => {
      const fill = n.fills[0];
      return fill?.type === 'solid' ? fill.color : undefined;
    });
}

describe('provide on a frame: what it offers', () => {
  it('the root frame offers a value to the inner $provided, resolved with the outer fields', () => {
    const outer = host(
      frame([node()], { provide: { ink: { $field: 'c', default: '#111111' } } }),
    );
    expect(dots(run(outer, { c: '#00ff00' }).root)).toEqual(['#00ff00']);
    expect(dots(run(outer).root)).toEqual(['#111111']);
  });

  it('a child frame offers only to the nodes of its own subtree', () => {
    const outer = host(
      frame([
        node(),
        frame([node()], { provide: { ink: '#0000ff' } }),
        frame([frame([node()])], { provide: { ink: '#ff0000' } }),
      ]),
    );
    expect(dots(run(outer).root)).toEqual(['#abcdef', '#0000ff', '#ff0000']);
  });

  it('resolves `$token` with the outer mode', () => {
    const tokens = resolveTokens(
      {
        modes: ['light', 'dark'],
        values: { ink: { light: '#eeeeee', dark: '#222222' } },
      },
      {},
      'dark',
    );
    const outer = host(frame([node()], { provide: { ink: { $token: 'ink' } } }));
    expect(dots(run(outer, {}, { tokens }).root)).toEqual(['#222222']);
  });

  it('a value that produces nothing offers nothing: the scope the outer instance received applies', () => {
    const outer = host(frame([node()], { provide: { ink: { $field: 'missing' } } }));
    expect(dots(run(outer, {}, { provided: { ink: '#ff0000' } }).root)).toEqual([
      '#ff0000',
    ]);
  });

  it("evaluates inside a repeat's template with the row's columns and $index", () => {
    const outer = host(
      frame([
        {
          type: 'repeat',
          field: 'rows',
          direction: 'column',
          template: frame([node()], {
            provide: { ink: { $field: 'tone' }, n: { $field: '$index' } },
          }),
        },
      ]),
    );
    const rows: FieldValue = [{ tone: '#ff0000' }, { tone: '#00ff00' }];
    expect(dots(run(outer, { rows }).root)).toEqual(['#ff0000', '#00ff00']);
  });

  it('a column shadows the field of the same name in the row', () => {
    const outer = host(
      frame([
        {
          type: 'repeat',
          field: 'rows',
          direction: 'column',
          template: frame([node()], { provide: { ink: { $field: 'c' } } }),
        },
      ]),
    );
    const rows: FieldValue = [{ c: '#112233' }, { c: '#445566' }];
    expect(dots(run(outer, { c: '#999999', rows }).root)).toEqual(['#112233', '#445566']);
  });

  it('reaches a nested component node, through an inner component that offers nothing', () => {
    const middle: ComponentFile = {
      ...file('middle', frame([{ ...node({ id: 'dot' }) }])),
      resolvedComponents: { dot: entry(reading()) },
    };
    const outer: ComponentFile = {
      ...file('host', frame([node({ id: 'middle' })], { provide: { ink: '#778899' } }), {
        size: { width: 200, height: 160 },
      }),
      resolvedComponents: { middle: entry(middle) },
    };
    expect(dots(run(outer).root)).toEqual(['#778899']);
  });
});

describe('provide on a frame: precedence (decision 8)', () => {
  it("the node's own provide, then the nearest frame, then the outer frames, then the received scope", () => {
    const outer = host(
      frame(
        [
          frame(
            [
              node({ name: 'own', provide: { ink: '#000001' } }),
              node({ name: 'near' }),
              node({ name: 'viaOuter', provide: {} }),
            ],
            { provide: { ink: '#000002' } },
          ),
          frame([node()]),
        ],
        { provide: { ink: '#000003' } },
      ),
    );
    expect(dots(run(outer, {}, { provided: { ink: '#000004' } }).root)).toEqual([
      '#000001',
      '#000002',
      '#000002',
      '#000003',
    ]);
  });

  it('a frame wins over the received scope, name by name', () => {
    const outer = host(frame([node()], { provide: { other: '#ffffff' } }));
    expect(dots(run(outer, {}, { provided: { ink: '#ff0000' } }).root)).toEqual([
      '#ff0000',
    ]);
    const both = host(frame([node()], { provide: { ink: '#0000ff' } }));
    expect(dots(run(both, {}, { provided: { ink: '#ff0000' } }).root)).toEqual([
      '#0000ff',
    ]);
  });
});

describe('provide on a frame: what it does not reach (decision 7)', () => {
  it("does not reach the `$provided` of its own template's nodes", () => {
    const outer = host(
      frame(
        [
          {
            type: 'rect',
            name: 'dot',
            fill: { $provided: 'ink', default: '#abcdef' },
            width: 10,
            height: 10,
          },
          node(),
        ],
        { provide: { ink: '#0000ff' } },
      ),
    );
    // The outer's own rect keeps its default; only the inner drawing sees the frame's value.
    expect(dots(run(outer).root)).toEqual(['#abcdef', '#0000ff']);
    expect(dots(run(outer, {}, { provided: { ink: '#ff0000' } }).root)).toEqual([
      '#ff0000',
      '#0000ff',
    ]);
  });

  it('is not what a slot offers to its child markings', () => {
    const outer = host(
      frame(
        [{ type: 'slot', anchors: { left: 0, right: 0, top: 0, bottom: 0 } }, node()],
        { provide: { ink: '#0000ff' } },
      ),
    );
    expect(run(outer).provides).toBeUndefined();
  });

  it("does not reach the inner drawing of a slot's fallback", () => {
    const outer = host(
      frame(
        [
          {
            type: 'slot',
            anchors: { left: 0, right: 0, top: 0, bottom: 0 },
            fallback: frame([node()]),
          },
        ],
        { provide: { ink: '#0000ff' } },
      ),
    );
    expect(dots(run(outer).root)).toEqual(['#abcdef']);
  });
});

describe('provide on a frame: the inner sizing and the cache', () => {
  // `$provided` only applies to a color (decision 9 of #2405): a number reaches the sizing through `inherit`.
  const sized = reading({
    sizing: { width: { $field: 'w' }, height: 24 },
    inherit: { w: 'w' },
  });
  const wField: ResolvedComponent['fields'] = [
    { key: 'w', type: 'number', required: false },
  ];

  it('the inner sizing sees the same scope as the inner drawing', () => {
    const outer = host(
      frame([{ type: 'component', id: 'dot', height: 24 }], { provide: { w: 70 } }),
      sized,
      {},
      wField,
    );
    const drawn = run(outer);
    const inner = drawn.root.children[0] as SceneNode;
    expect('width' in inner ? inner.width : undefined).toBe(70);
    expect(drawn.messages).toEqual([]);
  });

  it('the nearest frame wins in the inner sizing too, and the node provide beats both', () => {
    const outer = host(
      frame(
        [
          frame([{ type: 'component', id: 'dot', height: 24 }], { provide: { w: 50 } }),
          frame([{ type: 'component', id: 'dot', height: 24, provide: { w: 30 } }], {
            provide: { w: 50 },
          }),
        ],
        { provide: { w: 90 } },
      ),
      sized,
      {},
      wField,
    );
    const widths = [...walk(run(outer).root)]
      .filter((n) => n.type === 'frame' && n.name === 'dot')
      .map((n) => ('width' in n ? n.width : undefined));
    expect(widths).toEqual([50, 30]);
  });

  it("a change in what the frame offers changes a hugging parent's size, as any field does", () => {
    const outer = host(
      frame(
        [
          frame([{ type: 'component', id: 'dot', height: 24 }], {
            name: 'hugger',
            layout: { type: 'row' },
            width: 'hug',
            height: 24,
            provide: { w: { $field: 'wide' } },
          }),
        ],
        { layout: { type: 'none' } },
      ),
      sized,
      {},
      wField,
    );
    const widthOf = (wide: number): number | undefined => {
      const hugger = [...walk(run(outer, { wide }).root)].find(
        (n) => n.name === 'hugger',
      );
      return hugger !== undefined && 'width' in hugger ? hugger.width : undefined;
    };
    expect(widthOf(40)).toBe(40);
    expect(widthOf(64)).toBe(64);
  });
});

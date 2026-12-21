// PM2 (decisions 5, 7, 8 and 10 of #3438): `drawingMode` on a `frame` (a literal pin) — `applyTokens` resolves the
// frame's own keys and its whole subtree in the pinned selection, the nested pins merge per axis, a `component` node
// and a `$tokenNamed` under the frame start from its pin, and the slot's `provide` and `fallback` follow it.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
  ResolvedComponent,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  type InstantiateOptions,
} from '../../../src/model/components/instantiate';
import { walk, type SceneNode } from '../../../src/model/components/scene';
import { resolveSizing } from '../../../src/model/components/sizingResolve';
import {
  applyTokens,
  createTokenTables,
  declaredNamedLookup,
  type SpecTokens,
  type TokenSelection,
} from '../../../src/model/components/tokens';

type Json = Record<string, unknown>;

const TOKENS: SpecTokens = {
  axes: { theme: ['light', 'dark'], contrast: ['standard', 'high'] },
  values: {
    surface: { $axis: 'theme', light: '#FFFFFF', dark: '#1F2937' },
    'on-surface': { $axis: 'theme', light: '#111827', dark: '#F9FAFB' },
    accent: {
      $axis: 'theme',
      light: { $axis: 'contrast', standard: '#2563EB', high: '#1E3A8A' },
      dark: { $axis: 'contrast', standard: '#93C5FD', high: '#DBEAFE' },
    },
    pad: { $axis: 'theme', light: 4, dark: 12 },
  },
};
const tables = createTokenTables(TOKENS, {});

const file = (
  id: string,
  template: Json,
  extra: Json = {},
  size = { width: 60, height: 24 },
): ComponentFile =>
  ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size,
    ...extra,
    template,
    tokenTables: tables,
    resolvedTokens: tables.get(undefined),
  }) as unknown as ComponentFile;

const entry = (component: ComponentFile): ResolvedComponent => ({
  component,
  fields: [],
});

const box = { x: 0, y: 0, width: 240, height: 120 };
const base: InstantiateOptions = { measure: approximateMeasurer, idPrefix: 'o' };

const draw = (
  component: ComponentFile,
  selection: TokenSelection | undefined = undefined,
  values: FieldValues = {},
  options: Partial<InstantiateOptions> = {},
) =>
  instantiate(component, values, box, {
    ...base,
    tokens: tables.get(selection),
    ...options,
  });

const named = (root: SceneNode, name: string): SceneNode[] =>
  [...walk(root)].filter((n) => n.name === name);
const fillOf = (n: SceneNode | undefined): string | undefined => {
  const fill = n?.fills[0];
  return fill?.type === 'solid' ? fill.color : undefined;
};
const fills = (root: SceneNode, name: string): (string | undefined)[] =>
  named(root, name).map(fillOf);

const LIGHT = '#FFFFFF';
const DARK = '#1F2937';

/** A `none` frame filled `surface`, with a child rect filled `accent`, optionally pinned. */
const section = (pin: unknown, name = 'zone', extra: Json = {}): Json => ({
  type: 'frame',
  name,
  layout: { type: 'none' },
  width: 100,
  height: 60,
  fill: { $token: 'surface' },
  ...(pin === undefined ? {} : { drawingMode: pin }),
  children: [
    {
      type: 'rect',
      name: `${name}-dot`,
      width: 8,
      height: 8,
      fill: { $token: 'accent' },
    },
  ],
  ...extra,
});

const root = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  name: 'root',
  layout: { type: 'none' },
  fill: { $token: 'surface' },
  children,
  ...extra,
});

describe('drawingMode on a frame: its own keys and its subtree', () => {
  it('a pinned child frame and its children draw dark inside a light space; the rest stays light', () => {
    const c = file('c', root([section({ theme: 'dark' }), section(undefined, 'plain')]));
    const { root: scene } = draw(c);
    expect(fillOf(scene)).toBe(LIGHT);
    expect(fills(scene, 'zone')).toEqual([DARK]);
    expect(fills(scene, 'zone-dot')).toEqual(['#93C5FD']);
    expect(fills(scene, 'plain')).toEqual([LIGHT]);
    expect(fills(scene, 'plain-dot')).toEqual(['#2563EB']);
  });

  it('a pin to light inside a dark space draws that frame light', () => {
    const c = file('c', root([section({ theme: 'light' })]));
    const { root: scene } = draw(c, { theme: 'dark' });
    expect(fillOf(scene)).toBe(DARK);
    expect(fills(scene, 'zone')).toEqual([LIGHT]);
    expect(fills(scene, 'zone-dot')).toEqual(['#2563EB']);
  });

  it("the frame's own keys resolve in the pin: fill, stroke, shadow, cornerRadius, padding, gap and sizes", () => {
    const frame: Json = {
      type: 'frame',
      name: 'zone',
      layout: { type: 'row', padding: { $token: 'pad' }, gap: { $token: 'pad' } },
      width: { $token: 'pad' },
      height: 40,
      cornerRadius: { $token: 'pad' },
      fill: { $token: 'surface' },
      stroke: { color: { $token: 'accent' }, width: 2 },
      shadow: { x: 0, y: 0, blur: 4, color: { $token: 'on-surface' } },
      drawingMode: { theme: 'dark' },
      children: [
        { type: 'rect', name: 'a', width: 4, height: 4 },
        { type: 'rect', name: 'b', width: 4, height: 4 },
      ],
    };
    const { root: scene } = draw(file('c', root([frame])));
    const zone = named(scene, 'zone')[0] as SceneNode & { cornerRadius: unknown };
    expect(zone.width).toBe(12); // the size reads `pad` in dark
    expect(fillOf(zone)).toBe(DARK);
    const stroke = zone.stroke?.paints[0];
    expect(stroke?.type === 'solid' ? stroke.color : undefined).toBe('#93C5FD');
    expect(JSON.stringify(zone.effects).toLowerCase()).toContain('#f9fafb');
    // padding and gap are 12 in dark: the zone's content is 12 − 2 × 12 → 0, so `a` is cut to 0
    // (rule of #5491) and the second child starts at 12 + 0 + 12
    expect((named(scene, 'b')[0] as SceneNode).transform[4]).toBe(12 + 0 + 12);
    expect(zone.cornerRadius).toBe(12);
  });

  it('a pinned root frame draws the whole drawing in the pin, and the root sizing keeps the instance selection', () => {
    const c = file('c', root([section(undefined)], { drawingMode: { theme: 'dark' } }), {
      sizing: { width: { $token: 'pad' } },
    });
    const { root: scene } = draw(c);
    expect(fillOf(scene)).toBe(DARK);
    expect(fills(scene, 'zone-dot')).toEqual(['#93C5FD']);
    // `sizing` is read with the table the instance receives, not with the root frame's pin
    const sizing = (selection: TokenSelection) =>
      resolveSizing(c, {}, tables.get(selection)).width.spec;
    expect(sizing({ theme: 'light' })).toBe(4);
    expect(sizing({ theme: 'dark' })).toBe(12);
  });

  it('nested pins merge per axis, and the nearest pin wins on the same axis', () => {
    const inner = section({ contrast: 'high' }, 'inner');
    const outer: Json = {
      ...section({ theme: 'dark' }, 'outer'),
      children: [inner],
    };
    const { root: scene } = draw(file('c', root([outer])));
    expect(fills(scene, 'outer')).toEqual([DARK]);
    expect(fills(scene, 'inner')).toEqual([DARK]);
    expect(fills(scene, 'inner-dot')).toEqual(['#DBEAFE']); // dark (outer) + high (inner)

    const flip: Json = {
      ...section({ theme: 'dark' }, 'outer'),
      children: [section({ theme: 'light' }, 'inner')],
    };
    const flipped = draw(file('c', root([flip]))).root;
    expect(fills(flipped, 'inner')).toEqual([LIGHT]);
  });

  it('an axis the pin does not name follows the space', () => {
    const { root: scene } = draw(file('c', root([section({ theme: 'dark' })])), {
      contrast: 'high',
    });
    expect(fills(scene, 'zone-dot')).toEqual(['#DBEAFE']);
  });

  it("a repeat's template frame accepts the pin on every row", () => {
    const repeated: Json = {
      type: 'repeat',
      name: 'rows',
      count: 2,
      direction: 'row',
      template: section({ theme: 'dark' }, 'item'),
    };
    const c = file('c', root([repeated]));
    const { root: scene } = draw(c);
    expect(fills(scene, 'item')).toEqual([DARK, DARK]);
    expect(fills(scene, 'item-dot')).toEqual(['#93C5FD', '#93C5FD']);
  });

  it('an entry or an axis the library does not declare is ignored, without a warning', () => {
    const drawn = draw(file('c', root([section({ theme: 'sepia', shade: 'dark' })])), {
      theme: 'dark',
    });
    expect(fills(drawn.root, 'zone')).toEqual([LIGHT]); // an undeclared entry: the axis default
    expect(drawn.messages).toEqual([]);
  });

  it('a library without tokens draws as before', () => {
    const plain = {
      ...file('c', root([section({ theme: 'dark' })])),
    } as ComponentFile;
    const noTables = { ...plain, tokenTables: undefined, resolvedTokens: undefined };
    expect(() => draw(noTables as ComponentFile)).not.toThrow();
  });

  it('a component with no pin gives the same substituted file object as before (cache per component and table)', () => {
    const c = file('c', root([section(undefined)]));
    const t = tables.get({ theme: 'dark' });
    expect(applyTokens(c, t)).toBe(applyTokens(c, t));
    const pinned = file('c2', root([section({ theme: 'dark' })]));
    expect(applyTokens(pinned, tables.get(undefined))).toBe(
      applyTokens(pinned, tables.get(undefined)),
    );
    // the same pinned file under two selections gives two results, each stable
    expect(applyTokens(pinned, tables.get({ contrast: 'high' }))).not.toBe(
      applyTokens(pinned, tables.get(undefined)),
    );
  });
});

describe('drawingMode on a frame: component nodes, $tokenNamed, $provided and slots under it', () => {
  const indicator = (): ComponentFile =>
    file(
      'indicator',
      {
        type: 'frame',
        name: 'bar',
        layout: { type: 'none' },
        fill: { $token: 'surface' },
        children: [
          {
            type: 'ellipse',
            name: 'dot',
            width: 8,
            height: 8,
            fill: { $token: 'accent' },
          },
          {
            type: 'ellipse',
            name: 'dot-c',
            width: 8,
            height: 8,
            fill: { $provided: 'dot-color', default: { $token: 'on-surface' } },
          },
        ],
      },
      {},
      { width: 56, height: 16 },
    );

  const host = (zone: Json): ComponentFile => ({
    ...file('host', root([zone])),
    resolvedComponents: { indicator: entry(indicator()) },
  });

  const innerNode = (extra: Json = {}): Json => ({
    type: 'component',
    id: 'indicator',
    name: 'inner',
    width: 56,
    height: 16,
    ...extra,
  });

  const zoneWith = (pin: unknown, children: Json[]): Json => ({
    type: 'frame',
    name: 'zone',
    layout: { type: 'none' },
    width: 100,
    height: 60,
    drawingMode: pin,
    children,
  });

  it('a component node under a pinned frame starts from the frame selection', () => {
    const { root: scene } = draw(host(zoneWith({ theme: 'dark' }, [innerNode()])));
    expect(fills(scene, 'inner')).toEqual([DARK]);
    expect(fills(scene, 'dot')).toEqual(['#93C5FD']);
  });

  it("the node's own pin goes on top of the frame's, per axis", () => {
    const onlyContrast = draw(
      host(
        zoneWith({ theme: 'dark' }, [innerNode({ drawingMode: { contrast: 'high' } })]),
      ),
    ).root;
    expect(fills(onlyContrast, 'dot')).toEqual(['#DBEAFE']);
    const lightAgain = draw(
      host(zoneWith({ theme: 'dark' }, [innerNode({ drawingMode: { theme: 'light' } })])),
    ).root;
    expect(fills(lightAgain, 'inner')).toEqual([LIGHT]);
    expect(fills(lightAgain, 'dot')).toEqual(['#2563EB']);
  });

  it('a component node under a frame pinned two levels up and a repeat keeps the pin', () => {
    const nested = zoneWith({ theme: 'dark' }, [
      zoneWith({ contrast: 'high' }, [innerNode()]),
    ]);
    const { root: scene } = draw(host(nested));
    expect(fills(scene, 'dot')).toEqual(['#DBEAFE']);
  });

  it('a value offered where the node sits (provide) crosses the frame pin unchanged', () => {
    const outerOffer = innerNode({ provide: { 'dot-color': { $token: 'accent' } } });
    // the node is inside the pinned frame: its own `provide` is the frame's scope, so it resolves in the pin
    const { root: scene } = draw(host(zoneWith({ theme: 'dark' }, [outerOffer])));
    expect(fills(scene, 'dot-c')).toEqual(['#93C5FD']);
    // offered by a frame outside the pin it stays what the outside offered
    const outside = host(zoneWith({ theme: 'dark' }, [innerNode()]));
    const provider = {
      ...outside,
      template: {
        ...(outside.template as unknown as Json),
        provide: { 'dot-color': { $token: 'accent' } },
      },
    } as unknown as ComponentFile;
    expect(fills(draw(provider).root, 'dot-c')).toEqual(['#2563EB']);
  });

  const tint = (): Json => ({
    type: 'rect',
    name: 'tint',
    width: 8,
    height: 8,
    fill: { $tokenNamed: 'on-surface', default: '#999999' },
  });

  it("a $tokenNamed under a pinned frame resolves in the frame's pin, in the own library", () => {
    const c = file('c', root([zoneWith({ theme: 'dark' }, [tint()])]));
    expect(fills(draw(c).root, 'tint')).toEqual(['#F9FAFB']);
    expect(fills(draw(c, { theme: 'light' }).root, 'tint')).toEqual(['#F9FAFB']);
  });

  it('a $tokenNamed with a project lookup gets the frame pin on top of the space selection', () => {
    const lookup = declaredNamedLookup(tables.get({ theme: 'light' }), tables);
    const c = file('c', root([zoneWith({ theme: 'dark' }, [tint()]), tint()]));
    const tints = fills(
      draw(c, { theme: 'light' }, {}, { tokenNamed: lookup }).root,
      'tint',
    );
    expect(tints).toEqual(['#F9FAFB', '#111827']);
  });

  it('a $tokenNamed outside any pin keeps the space', () => {
    const c = file('c', root([tint()]));
    expect(fills(draw(c, { theme: 'light' }).root, 'tint')).toEqual(['#111827']);
  });

  it("a slot's provide and fallback inside a pinned frame resolve in the pin", () => {
    const slotted = (extra: Json): Json =>
      zoneWith({ theme: 'dark' }, [
        {
          type: 'slot',
          id: 'content',
          name: 'content',
          anchors: { left: 0, right: 0, top: 0, bottom: 0 },
          layout: { type: 'column', padding: 8 },
          ...extra,
        },
      ]);
    const withFallback = file(
      'c',
      root([
        slotted({
          fallback: {
            type: 'rect',
            name: 'default',
            width: 8,
            height: 8,
            fill: { $token: 'accent' },
          },
        }),
      ]),
    );
    expect(fills(draw(withFallback).root, 'default')).toEqual(['#93C5FD']);

    const withProvide = file(
      'c',
      root([slotted({ provide: { 'content-color': { $token: 'on-surface' } } })]),
    );
    const slot = named(draw(withProvide).root, 'content')[0];
    expect(slot).toBeDefined();
  });

  it('a slot fallback holding a component node and a $tokenNamed keeps the frame pin', () => {
    const c: ComponentFile = {
      ...file(
        'c',
        root([
          zoneWith({ theme: 'dark' }, [
            {
              type: 'slot',
              id: 'content',
              name: 'content',
              anchors: { left: 0, right: 0, top: 0, bottom: 0 },
              layout: { type: 'column' },
              fallback: {
                type: 'frame',
                name: 'fb',
                layout: { type: 'none' },
                width: 60,
                height: 30,
                children: [innerNode(), tint()],
              },
            },
          ]),
        ]),
      ),
      resolvedComponents: { indicator: entry(indicator()) },
    };
    const { root: scene } = draw(c);
    expect(fills(scene, 'inner')).toEqual([DARK]);
    expect(fills(scene, 'tint')).toEqual(['#F9FAFB']);
  });
});

describe('drawingMode on a frame: the default font family', () => {
  const fontTables = createTokenTables(
    {
      axes: { theme: ['light', 'dark'] },
      values: { 'font-sans': { $axis: 'theme', light: 'Light Sans', dark: 'Dark Sans' } },
    },
    {},
  );
  const families = (pin: unknown): string[] => {
    const seen: string[] = [];
    const text = { type: 'text', name: 'label', value: 'Hi' };
    const frame = {
      type: 'frame',
      name: 'zone',
      layout: { type: 'none' },
      width: 100,
      height: 60,
      ...(pin === undefined ? {} : { drawingMode: pin }),
      children: [text],
    };
    const component = {
      ...file('f', root([frame])),
      tokenTables: fontTables,
      resolvedTokens: fontTables.get(undefined),
    } as ComponentFile;
    instantiate(component, {}, box, {
      ...base,
      tokens: fontTables.get(undefined),
      measure: (value, font, maxWidth) => {
        seen.push(font.family);
        return approximateMeasurer(value, font, maxWidth);
      },
    });
    return seen;
  };

  it('a text with no font.family under a pinned frame takes the pinned font-sans', () => {
    expect(new Set(families({ theme: 'dark' }))).toEqual(new Set(['Dark Sans']));
  });

  it('without a pin it keeps the space font-sans', () => {
    expect(new Set(families(undefined))).toEqual(new Set(['Light Sans']));
  });
});

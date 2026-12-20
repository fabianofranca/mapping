// F2 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `card` change the drawing like Compose's
// `Card`/`ElevatedCard`/`OutlinedCard`, and an empty field draws exactly what the card drew before.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode, TextNode } from '../../src/model/components/scene';
import { drawIn, files, solid } from '../support/material3Library';
import { resolveTokens } from '../../src/model/components/tokens';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;

const entryOf = (id: string) => findEntry(catalog, id)!;
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entryOf(id), values as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const base: Values = { title: 'Title', subtitle: 'Sub', supportingText: 'Body' };

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (root: SceneNode, name: string) => all(root).filter((n) => n.name === name);
const texts = (root: SceneNode) =>
  all(root).filter((n): n is TextNode => n.type === 'text' && n.visible);
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
/** The corner nodes: the root, the clip frame, the shadow rects, the state layer and the focus ring. */
const cornerNodes = (root: SceneNode) =>
  all(root).filter((n) => /^(card|clip|state|focus ring|.*shadow.*)$/.test(n.name));

/** The shadows that really draw (a visible node whose effect color is not transparent). */
function shadows(root: SceneNode) {
  const out: { name: string; blur: number; y: number }[] = [];
  for (const n of all(root)) {
    if (!n.visible) continue;
    for (const e of (
      n as unknown as {
        effects?: { color: string; blur: number; offset: { y: number } }[];
      }
    ).effects ?? [])
      if (
        !/^(none|transparent|#0000|#00000000)$/.test(e.color) &&
        !/^rgba\(.*,\s*0\)$/.test(e.color)
      )
        out.push({ name: n.name, blur: e.blur, y: e.offset.y });
  }
  return out;
}
/** What the surface draws for a `shadowElevation`: the reference of the five levels. */
const surfaceShadows = (dp: number) =>
  shadows(draw('surface', { shadowElevation: dp }).root);
const levelOf = (dp: number) => shadows(draw('surface', { shadowElevation: dp }).root);
const onlyBlurs = (s: { blur: number; y: number }[]) => s.map((x) => [x.blur, x.y]);

describe('card shape', () => {
  const cases: [string, string][] = [
    ['none', 'corner-none'],
    ['extraSmall', 'corner-extra-small'],
    ['small', 'corner-small'],
    ['large', 'corner-large'],
    ['extraLarge', 'corner-extra-large'],
  ];
  for (const [shape, token] of cases) {
    it(`${shape} sets the corner of every node to ${token}`, () => {
      const expected = Number(tokens()[token]);
      const { root } = draw('card', {
        ...base,
        style: 'elevated',
        interaction: 'focused',
        shape,
      });
      const nodes = cornerNodes(root);
      expect(nodes.length).toBeGreaterThanOrEqual(4);
      for (const n of nodes) expect(radius(n), n.name).toBe(expected);
    });
  }
  it('empty keeps corner-medium', () => {
    const expected = Number(tokens()['corner-medium']);
    const { root } = draw('card', { ...base, interaction: 'focused' });
    for (const n of cornerNodes(root)) expect(radius(n), n.name).toBe(expected);
  });
});

describe('card container color', () => {
  const fillOf = (values: Values, mode: Mode = 'light') =>
    solid(
      ((draw('card', { ...base, ...values }, mode).root as unknown as { fills?: never[] })
        .fills ?? []) as never,
    );
  it('an enum role replaces the style fill (light and dark)', () => {
    for (const mode of ['light', 'dark'] as const) {
      expect(
        fillOf({ style: 'outlined', containerColor: 'primaryContainer' }, mode),
      ).toBe(tokens(mode)['primary-container']);
    }
  });
  it('custom reads containerColorCustom', () => {
    expect(fillOf({ containerColor: 'custom', containerColorCustom: '#123456' })).toBe(
      '#123456',
    );
  });
  it('every node that repeats the fill follows (shadow level rects)', () => {
    const { root } = draw('card', {
      ...base,
      style: 'elevated',
      interaction: 'hovered',
      containerColor: 'tertiary',
    });
    const rect = named(root, 'level 2 shadow')[0] as unknown as { fills: never };
    expect(solid(rect.fills)).toBe(tokens()['tertiary']);
  });
  it('empty keeps the style fill', () => {
    expect(fillOf({ style: 'elevated' })).toBe(tokens()['surface-container-low']);
    expect(fillOf({ style: 'outlined' })).toBe(tokens()['surface']);
    expect(fillOf({})).toBe(tokens()['surface-container-highest']);
  });
});

describe('card content color', () => {
  it('colors the title, subtitle and supporting text', () => {
    const { root } = draw('card', { ...base, contentColor: 'error' });
    const t = texts(root);
    expect(t.length).toBe(3);
    for (const n of t) expect(solid(n.fills as never)).toBe(tokens()['error']);
  });
  it('custom reads contentColorCustom', () => {
    const { root } = draw('card', {
      ...base,
      contentColor: 'custom',
      contentColorCustom: '#00AA11',
    });
    for (const n of texts(root)) expect(solid(n.fills as never)).toBe('#00AA11');
  });
  it('provides content-color to the slot content only when filled', () => {
    expect(draw('card', { ...base, contentColor: 'tertiary' }).provides).toEqual({
      'content-color': tokens()['tertiary'],
    });
    expect(
      draw('card', { ...base, contentColor: 'custom', contentColorCustom: '#00AA11' })
        .provides,
    ).toEqual({ 'content-color': '#00AA11' });
    expect(draw('card', base).provides).toBeUndefined();
  });
  it('empty keeps on-surface and on-surface-variant', () => {
    const t = texts(draw('card', base).root);
    expect(solid(t[0]!.fills as never)).toBe(tokens()['on-surface']);
    expect(solid(t[1]!.fills as never)).toBe(tokens()['on-surface-variant']);
    expect(solid(t[2]!.fills as never)).toBe(tokens()['on-surface-variant']);
  });
});

describe('card elevation by state', () => {
  const field: Record<string, string> = {
    none: 'defaultElevation',
    pressed: 'pressedElevation',
    focused: 'focusedElevation',
    hovered: 'hoveredElevation',
    dragged: 'draggedElevation',
  };
  for (const style of ['filled', 'elevated', 'outlined']) {
    for (const [interaction, key] of Object.entries(field)) {
      for (const dp of [1, 3, 5, 8, 12]) {
        it(`${style} ${interaction}: ${key} ${dp} draws the level of ${dp} dp`, () => {
          const got = shadows(
            draw('card', { ...base, style, interaction, [key]: dp }).root,
          );
          expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
        });
      }
      it(`${style} ${interaction}: ${key} 0 draws no shadow`, () => {
        expect(
          shadows(draw('card', { ...base, style, interaction, [key]: 0 }).root),
        ).toEqual([]);
      });
    }
  }
  it('another state field does not apply (hovered elevation, interaction none, elevated: today)', () => {
    const today = shadows(draw('card', { ...base, style: 'elevated' }).root);
    const got = shadows(
      draw('card', { ...base, style: 'elevated', hoveredElevation: 12 }).root,
    );
    expect(got).toEqual(today);
  });
  it('the shadow follows the shape', () => {
    const { root } = draw('card', { ...base, defaultElevation: 3, shape: 'extraLarge' });
    const rects = all(root).filter(
      (n) => n.visible && n.type === 'rect' && /shadow/.test(n.name),
    );
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) expect(radius(r)).toBe(Number(tokens()['corner-extra-large']));
  });
  it('surfaceShadows reference exists', () => {
    expect(surfaceShadows(3).length).toBe(2);
  });
});

describe('card border', () => {
  const stroke = (values: Values) =>
    (
      draw('card', { ...base, ...values }).root as {
        stroke?: { width: number; paints: never };
      }
    ).stroke;
  const colorOf = (s: ReturnType<typeof stroke>) =>
    s === undefined ? undefined : solid(s.paints);
  it('borderWidth replaces the outlined stroke width', () => {
    expect(stroke({ style: 'outlined', borderWidth: 3 })?.width).toBe(3);
    expect(colorOf(stroke({ style: 'outlined', borderWidth: 3 }))).toBe(
      tokens()['outline-variant'],
    );
  });
  it('borderWidth draws a border on any style, outline-variant by default', () => {
    for (const style of ['filled', 'elevated']) {
      const s = stroke({ style, borderWidth: 2 });
      expect(s?.width).toBe(2);
      expect(colorOf(s)).toBe(tokens()['outline-variant']);
    }
  });
  it('color sets the border color', () => {
    const s = stroke({ style: 'filled', borderWidth: 2, color: 'error' });
    expect(colorOf(s)).toBe(tokens()['error']);
    expect(colorOf(stroke({ style: 'outlined', color: 'primary' }))).toBe(
      tokens()['primary'],
    );
  });
  it('empty keeps today (outlined 1 dp outline-variant, none otherwise)', () => {
    expect(stroke({ style: 'outlined' })?.width).toBe(1);
    expect(colorOf(stroke({ style: 'outlined' }))).toBe(tokens()['outline-variant']);
    expect(colorOf(stroke({ style: 'filled' }))).toBeUndefined();
  });
  it('the dragged outlined shadow rect keeps the border width too', () => {
    const { root } = draw('card', {
      ...base,
      style: 'outlined',
      interaction: 'dragged',
      borderWidth: 4,
    });
    const rect = named(root, 'level 3 shadow')[0] as unknown as {
      stroke?: { width: number };
    };
    expect(rect.stroke?.width).toBe(4);
  });
});

// F2 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `card` change the drawing like Compose's
// `Card`/`ElevatedCard`/`OutlinedCard`, and an empty field draws exactly what the card drew before.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode, TextNode } from '../../src/model/components/scene';
import { drawIn, files, solid, typeOf } from '../support/material3Library';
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
        composable: 'ElevatedCard',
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
        fillOf({ composable: 'OutlinedCard', containerColor: 'primaryContainer' }, mode),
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
      composable: 'ElevatedCard',
      interaction: 'hovered',
      containerColor: 'tertiary',
    });
    const rect = named(root, 'level 2 shadow')[0] as unknown as { fills: never };
    expect(solid(rect.fills)).toBe(tokens()['tertiary']);
  });
  it('empty keeps the style fill', () => {
    expect(fillOf({ composable: 'ElevatedCard' })).toBe(
      tokens()['surface-container-low'],
    );
    expect(fillOf({ composable: 'OutlinedCard' })).toBe(tokens()['surface']);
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
  for (const style of ['Card', 'ElevatedCard', 'OutlinedCard']) {
    for (const [interaction, key] of Object.entries(field)) {
      for (const dp of [1, 3, 5, 8, 12]) {
        it(`${style} ${interaction}: ${key} ${dp} draws the level of ${dp} dp`, () => {
          const got = shadows(
            draw('card', { ...base, composable: style, interaction, [key]: dp }).root,
          );
          expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
        });
      }
      it(`${style} ${interaction}: ${key} 0 draws no shadow`, () => {
        expect(
          shadows(
            draw('card', { ...base, composable: style, interaction, [key]: 0 }).root,
          ),
        ).toEqual([]);
      });
    }
  }
  it('another state field does not apply (hovered elevation, interaction none, elevated: today)', () => {
    const today = shadows(draw('card', { ...base, composable: 'ElevatedCard' }).root);
    const got = shadows(
      draw('card', { ...base, composable: 'ElevatedCard', hoveredElevation: 12 }).root,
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
    expect(stroke({ composable: 'OutlinedCard', borderWidth: 3 })?.width).toBe(3);
    expect(colorOf(stroke({ composable: 'OutlinedCard', borderWidth: 3 }))).toBe(
      tokens()['outline-variant'],
    );
  });
  it('borderWidth draws a border on any style, outline-variant by default', () => {
    for (const style of ['Card', 'ElevatedCard']) {
      const s = stroke({ composable: style, borderWidth: 2 });
      expect(s?.width).toBe(2);
      expect(colorOf(s)).toBe(tokens()['outline-variant']);
    }
  });
  it('color sets the border color', () => {
    const s = stroke({ composable: 'Card', borderWidth: 2, borderColor: 'error' });
    expect(colorOf(s)).toBe(tokens()['error']);
    expect(colorOf(stroke({ composable: 'OutlinedCard', borderColor: 'primary' }))).toBe(
      tokens()['primary'],
    );
  });
  it('empty keeps today (outlined 1 dp outline-variant, none otherwise)', () => {
    expect(stroke({ composable: 'OutlinedCard' })?.width).toBe(1);
    expect(colorOf(stroke({ composable: 'OutlinedCard' }))).toBe(
      tokens()['outline-variant'],
    );
    expect(colorOf(stroke({ composable: 'Card' }))).toBeUndefined();
  });
  it('the dragged outlined shadow rect keeps the border width too', () => {
    const { root } = draw('card', {
      ...base,
      composable: 'OutlinedCard',
      interaction: 'dragged',
      borderWidth: 4,
    });
    const rect = named(root, 'level 3 shadow')[0] as unknown as {
      stroke?: { width: number };
    };
    expect(rect.stroke?.width).toBe(4);
  });
});

// C1 of #5619 (decisions 2 to 5): the card's `enabled` and the disabled look of Compose 1.4.0's `Card.kt`.
describe('card enabled and the disabled look', () => {
  const styles = ['Card', 'ElevatedCard', 'OutlinedCard'] as const;
  const modes = ['light', 'dark'] as const;
  const off: Values = { enabled: 'false' };
  const channels = (hex: string): number[] => {
    const h = hex.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  /** `top` at `alpha` over `base`, like Compose's `copy(alpha).compositeOver(base)`. */
  const over = (top: string, alpha: number, base: string): number[] =>
    channels(top).map((c, i) => c * alpha + channels(base)[i]! * (1 - alpha));
  const expectNear = (got: string | undefined, want: number[]) => {
    expect(got, 'a color').toBeDefined();
    channels(got!).forEach((c, i) =>
      expect(Math.abs(c - want[i]!)).toBeLessThanOrEqual(1.5),
    );
  };
  const fillOf = (values: Values, mode: Mode = 'light') =>
    solid(
      ((draw('card', { ...base, ...values }, mode).root as unknown as { fills?: never[] })
        .fills ?? []) as never,
    );
  const strokeOf = (values: Values, mode: Mode = 'light') =>
    (
      draw('card', { ...base, ...values }, mode).root as unknown as {
        stroke?: { width: number; paints: never };
      }
    ).stroke;

  it('declares enabled next to interaction, default true', () => {
    const keys = typeOf('card').fields.map((f) => f.key);
    expect(keys.indexOf('enabled')).toBe(keys.indexOf('interaction') + 1);
    const field = typeOf('card').fields.find((f) => f.key === 'enabled');
    expect(field).toMatchObject({
      type: 'enum',
      default: 'true',
      options: ['true', 'false'],
    });
  });

  for (const mode of modes) {
    describe(`container, ${mode}`, () => {
      const t = tokens(mode);
      it('filled empty: surface-variant at 0.38 over surface-container-highest', () => {
        expectNear(
          fillOf({ ...off, composable: 'Card' }, mode),
          over(
            String(t['surface-variant']),
            0.38,
            String(t['surface-container-highest']),
          ),
        );
      });
      it('elevated and outlined empty: surface', () => {
        for (const style of ['ElevatedCard', 'OutlinedCard'])
          expect(fillOf({ ...off, composable: style }, mode)).toBe(t['surface']);
      });
      it('a filled disabledContainerColor is drawn as given, on every style', () => {
        for (const style of styles)
          expect(
            fillOf(
              { ...off, composable: style, disabledContainerColor: 'tertiaryContainer' },
              mode,
            ),
          ).toBe(t['tertiary-container']);
      });
      it('containerColor does not apply when disabled', () => {
        expect(
          fillOf({ ...off, composable: 'ElevatedCard', containerColor: 'error' }, mode),
        ).toBe(t['surface']);
      });
    });
  }

  describe('content color', () => {
    const t = tokens();
    const dim = (n: SceneNode) => (n as { opacity?: number }).opacity ?? 1;
    it('empty: on-surface at 0.38 on every text (filled and elevated, contentColor empty)', () => {
      for (const style of ['Card', 'ElevatedCard']) {
        const nodes = texts(draw('card', { ...base, ...off, composable: style }).root);
        expect(nodes.length).toBe(3);
        for (const n of nodes) {
          expect(solid(n.fills as never)).toBe(t['on-surface']);
          expect(dim(n)).toBeCloseTo(0.38, 2);
        }
      }
    });
    it('empty with a contentColor: filled and elevated dim the field, outlined does not read it', () => {
      for (const style of ['Card', 'ElevatedCard'])
        for (const n of texts(
          draw('card', { ...base, ...off, composable: style, contentColor: 'error' })
            .root,
        )) {
          expect(solid(n.fills as never)).toBe(t['error']);
          expect(dim(n)).toBeCloseTo(0.38, 2);
        }
      for (const n of texts(
        draw('card', {
          ...base,
          ...off,
          composable: 'OutlinedCard',
          contentColor: 'error',
        }).root,
      )) {
        expect(solid(n.fills as never)).toBe(t['on-surface']);
        expect(dim(n)).toBeCloseTo(0.38, 2);
      }
    });
    it('a filled disabledContentColor is drawn as given (not dimmed)', () => {
      for (const style of styles)
        for (const n of texts(
          draw('card', {
            ...base,
            ...off,
            composable: style,
            disabledContentColor: 'tertiary',
          }).root,
        )) {
          expect(solid(n.fills as never)).toBe(t['tertiary']);
          expect(dim(n)).toBe(1);
        }
    });
    it('offers content-color to the content slot: dimmed when empty, as given when filled', () => {
      expect(draw('card', { ...base, ...off }).provides?.['content-color']).toMatch(
        new RegExp(`^${String(t['on-surface'])}61$`, 'i'),
      );
      expect(
        draw('card', { ...base, ...off, disabledContentColor: 'tertiary' }).provides,
      ).toEqual({ 'content-color': t['tertiary'] });
    });
  });

  describe('elevation', () => {
    it('empty: filled 0, elevated Level1, outlined 0', () => {
      expect(shadows(draw('card', { ...base, ...off, composable: 'Card' }).root)).toEqual(
        [],
      );
      expect(
        shadows(draw('card', { ...base, ...off, composable: 'OutlinedCard' }).root),
      ).toEqual([]);
      expect(
        onlyBlurs(
          shadows(draw('card', { ...base, ...off, composable: 'ElevatedCard' }).root),
        ),
      ).toEqual(onlyBlurs(levelOf(1)));
    });
    it('a filled disabledElevation gives that level, on every style', () => {
      for (const style of styles)
        for (const dp of [3, 8])
          expect(
            onlyBlurs(
              shadows(
                draw('card', {
                  ...base,
                  ...off,
                  composable: style,
                  disabledElevation: dp,
                }).root,
              ),
            ),
          ).toEqual(onlyBlurs(levelOf(dp)));
    });
    it('disabledElevation 0 draws no shadow, even on elevated', () => {
      expect(
        shadows(
          draw('card', {
            ...base,
            ...off,
            composable: 'ElevatedCard',
            disabledElevation: 0,
          }).root,
        ),
      ).toEqual([]);
    });
    it('the other elevation fields do not apply when disabled', () => {
      const got = shadows(
        draw('card', {
          ...base,
          ...off,
          composable: 'Card',
          defaultElevation: 8,
          hoveredElevation: 8,
        }).root,
      );
      expect(got).toEqual([]);
    });
  });

  describe('outlined border', () => {
    for (const mode of modes) {
      it(`empty: outline at 0.12 over surface-container-low, 1 wide (${mode})`, () => {
        const t = tokens(mode);
        const s = strokeOf({ ...off, composable: 'OutlinedCard' }, mode);
        expect(s?.width).toBe(1);
        expectNear(
          solid(s!.paints),
          over(String(t['outline']), 0.12, String(t['surface-container-low'])),
        );
      });
    }
    it('a filled border field is drawn as given', () => {
      const t = tokens();
      const withColor = strokeOf({
        ...off,
        composable: 'OutlinedCard',
        borderColor: 'primary',
      });
      expect(solid(withColor!.paints)).toBe(t['primary']);
      expect(withColor?.width).toBe(1);
      const withWidth = strokeOf({ ...off, composable: 'OutlinedCard', borderWidth: 3 });
      expect(withWidth?.width).toBe(3);
      expect(solid(withWidth!.paints)).toBe(t['outline-variant']);
    });
    it('filled and elevated cards still have no border', () => {
      for (const style of ['Card', 'ElevatedCard'])
        expect(strokeOf({ ...off, composable: style })).toBeUndefined();
    });
  });

  describe('interaction', () => {
    it('is ignored when disabled: the drawing equals the resting disabled one', () => {
      for (const style of styles) {
        const rest = JSON.stringify(
          draw('card', { ...base, ...off, composable: style }).root,
        );
        for (const interaction of ['hovered', 'focused', 'pressed', 'dragged'])
          expect(
            JSON.stringify(
              draw('card', { ...base, ...off, composable: style, interaction }).root,
            ),
            `${style} ${interaction}`,
          ).toBe(rest);
      }
    });
  });

  describe('enabled', () => {
    it('true and empty draw the same as before (byte for byte), light and dark', () => {
      for (const mode of modes)
        for (const style of styles)
          for (const interaction of [
            'none',
            'hovered',
            'focused',
            'pressed',
            'dragged',
          ]) {
            const plain = JSON.stringify(
              draw('card', { ...base, composable: style, interaction }, mode),
            );
            expect(
              JSON.stringify(
                draw(
                  'card',
                  { ...base, composable: style, interaction, enabled: 'true' },
                  mode,
                ),
              ),
            ).toBe(plain);
          }
    });
  });
});

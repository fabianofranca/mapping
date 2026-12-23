// F4 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `top-app-bar`, `search-bar` and `carousel`
// change the drawing like Compose's `TopAppBar`, `SearchBar` and carousels, and an empty field draws exactly what the
// component drew before.
import { renameV1Values } from '../support/material3Renames';
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { absoluteBoxes, type SceneNode } from '../../src/model/components/scene';
import { resolveSizing } from '../../src/model/components/sizing';
import { resolveTokens } from '../../src/model/components/tokens';
import { drawIn, files, solid } from '../support/material3Library';
import { drawWithItems } from './material3Children';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;
type Size = { width: number; height: number };

const entryOf = (id: string) => findEntry(catalog, id)!;
/** The tables name the values by the short keys; `renameV1Values` gives the Compose names (B3 of #5493). */
const draw = (id: string, values: Values, mode: Mode = 'light', size?: Size) =>
  drawIn(catalog, entryOf(id), renameV1Values(id, values) as never, mode, size);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);

/** The catalog of the library as the component files were before F4 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    const ids = ['top-app-bar', 'search-bar', 'carousel'];
    return buildCatalog(
      files.map((f) => {
        const id = ids.find((x) => f.path === `components/${x}.json`);
        if (id === undefined) return f;
        const text = gitShowAtHead(`libraries/material3-compose/components/${id}.json`);
        return { ...f, text };
      }),
    );
  } catch (error) {
    if (error instanceof GitUnavailableError) return null;
    throw error;
  }
}
const before = beforeCatalog();

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (root: SceneNode, name: string) => all(root).filter((n) => n.name === name);
const one = (root: SceneNode, name: string) => {
  const found = named(root, name);
  expect(found.length, name).toBeGreaterThan(0);
  return found[0]!;
};
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills ?? []);
const heightOf = (n: SceneNode) => (n as unknown as { height: number }).height;
const widthOf = (n: SceneNode) => (n as unknown as { width: number }).width;
const xOf = (n: SceneNode) => n.transform[4];
const yOf = (n: SceneNode) => n.transform[5];

/** The large title as drawn before its clipping box (#5569): the box's children, in the box's parent. */
function withoutTitleBox(root: SceneNode): SceneNode {
  if (!('children' in root)) return root;
  const children = root.children.flatMap((child) => {
    if (child.name !== 'large title (box)' || !('children' in child)) return [child];
    const [a, b, c, d, x, y] = child.transform;
    return child.children.map((title) => ({
      ...title,
      visible: title.visible && child.visible,
      transform: [a, b, c, d, x + title.transform[4], y + title.transform[5]] as const,
    }));
  });
  return { ...root, children } as SceneNode;
}

/** Drops the invisible nodes and the positional `id`s: the new nodes are invisible while the fields are empty. */
function visibleOnly(n: unknown): unknown {
  if (Array.isArray(n)) return n.filter((c) => c.visible !== false).map(visibleOnly);
  if (n !== null && typeof n === 'object')
    return Object.fromEntries(
      Object.entries(n as Record<string, unknown>)
        .filter(([k]) => k !== 'id')
        .map(([k, v]) => [k, visibleOnly(v)]),
    );
  return n;
}
function expectSameAsBefore(
  id: string,
  values: Values,
  mode: Mode = 'light',
  size?: Size,
) {
  if (before === null) return;
  const old = drawIn(
    before,
    findEntry(before, id)!,
    renameV1Values(id, values) as never,
    mode,
    size,
  );
  const now = draw(id, values, mode, size);
  // #5493: the top app bar's titles wrap like a Text now: the single line keeps its box, only the text flags left
  const flags = (root: unknown) =>
    JSON.parse(
      JSON.stringify(visibleOnly(root), (key, v: unknown) =>
        id === 'top-app-bar' && ['wrap', 'ellipsis', 'maxLines'].includes(key)
          ? undefined
          : v,
      ),
    ) as unknown;
  expect(flags(withoutTitleBox(now.root)), JSON.stringify(values)).toEqual(
    flags(withoutTitleBox(old.root)),
  );
  expect(now.provides).toEqual(old.provides);
}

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
const onlyBlurs = (s: { blur: number; y: number }[]) => s.map((x) => [x.blur, x.y]);
const levelOf = (dp: number) =>
  shadows(
    drawIn(catalog, entryOf('surface'), { shadowElevation: dp } as never, 'light').root,
  );
const FILLED_ELEVATIONS = [1, 3, 5, 8, 12];

const CORNERS: [string, string][] = [
  ['none', 'corner-none'],
  ['extraSmall', 'corner-extra-small'],
  ['small', 'corner-small'],
  ['medium', 'corner-medium'],
  ['large', 'corner-large'],
  ['extraLarge', 'corner-extra-large'],
];

// ---------------------------------------------------------------- top-app-bar

const BAR = { title: 'Home', navigationIcon: 'menu', actionIcon1: 'search' };
const BAR_HEIGHT: Record<string, number> = {
  small: 64,
  center: 64,
  medium: 112,
  large: 152,
};
const barSize = (style: string, height = BAR_HEIGHT[style]!): Size => ({
  width: 412,
  height,
});
const barDraw = (values: Values, mode: Mode = 'light', height?: number) => {
  const style = String(values['style'] ?? 'small');
  return draw('top-app-bar', { ...BAR, ...values }, mode, barSize(style, height));
};
const fittedHeight = (values: Values) =>
  resolveSizing(
    entryOf('top-app-bar').component!,
    renameV1Values('top-app-bar', { ...BAR, ...values }) as never,
  ).height.spec;

describe('top-app-bar expandedHeight', () => {
  for (const style of ['small', 'center', 'medium', 'large'])
    it(`${style}: the fitted height is the field`, () => {
      expect(fittedHeight({ style, expandedHeight: 90 })).toBe(90);
      expect(fittedHeight({ style })).toBe(BAR_HEIGHT[style]);
    });
  for (const style of ['small', 'center'])
    it(`${style}: the bar and the centered title box are expandedHeight high`, () => {
      const { root } = barDraw({ style, expandedHeight: 80 }, 'light', 80);
      expect(heightOf(one(root, 'bar'))).toBe(80);
      if (style === 'center')
        expect(heightOf(one(root, 'centered title (box)'))).toBe(80);
    });
  it('medium and large keep the collapsed row at 64 and the title sits at the bottom of the taller bar', () => {
    for (const style of ['medium', 'large']) {
      const { root } = barDraw(
        { style, expandedHeight: BAR_HEIGHT[style]! + 40 },
        'light',
        BAR_HEIGHT[style]! + 40,
      );
      expect(heightOf(one(root, 'bar'))).toBe(64);
      const title = named(root, 'large title').find((n) => n.visible)!;
      expect(absoluteBoxes(root).get(title.id)!.y + heightOf(title)).toBeGreaterThan(
        BAR_HEIGHT[style]!,
      );
    }
  });
});

describe('top-app-bar collapsedHeight', () => {
  for (const style of ['medium', 'large'])
    it(`${style}: the collapsed row is collapsedHeight high`, () => {
      const { root } = barDraw({ style, collapsedHeight: 72 });
      expect(heightOf(one(root, 'bar'))).toBe(72);
    });
  for (const style of ['small', 'center'])
    it(`${style}: has no collapsed state, the field does not apply`, () => {
      const { root } = barDraw({ style, collapsedHeight: 72 });
      expect(heightOf(one(root, 'bar'))).toBe(64);
    });
  it('a collapsedHeight larger than the bar is capped by the expanded height', () => {
    const { root } = barDraw({ composable: 'MediumTopAppBar', collapsedHeight: 300 });
    expect(heightOf(one(root, 'bar'))).toBe(112);
  });
});

describe('top-app-bar scrolledContainerColor', () => {
  it('has no scroll state in the drawing: it changes nothing', () => {
    for (const style of ['small', 'center', 'medium', 'large'])
      expect(
        visibleOnly(barDraw({ style, scrolledContainerColor: 'error' }).root),
      ).toEqual(visibleOnly(barDraw({ style }).root));
  });
});

describe('top-app-bar empty fields draw what they drew before', () => {
  for (const mode of ['light', 'dark'] as const)
    for (const style of ['small', 'center', 'medium', 'large'])
      it(`${mode} ${style}`, () => {
        expectSameAsBefore(
          'top-app-bar',
          { ...BAR, style, actionIcon2: 'more_vert' },
          mode,
          barSize(style),
        );
      });
});

// ----------------------------------------------------------------- search-bar

const SEARCH = { placeholder: 'Search', leadingIcon: 'search' };
const searchDraw = (values: Values, mode: Mode = 'light') =>
  draw('search-bar', { ...SEARCH, ...values }, mode);
/** The node that holds the container: `field` (collapsed bar) or the root. */
const container = (root: SceneNode, values: Values) =>
  values['composable'] !== 'DockedSearchBar' && values['expanded'] !== 'true'
    ? one(root, 'field')
    : root;
const CONTAINER_SCENES: Values[] = [
  { composable: 'SearchBar', expanded: 'false' },
  { composable: 'SearchBar', expanded: 'true' },
  { composable: 'DockedSearchBar', expanded: 'false' },
  { composable: 'DockedSearchBar', expanded: 'true' },
];

describe('search-bar shape', () => {
  for (const [shape, token] of CORNERS)
    it(`${shape} sets the corner to ${token} on every radius node of the collapsed bar and the docked one`, () => {
      for (const scene of CONTAINER_SCENES) {
        if (scene['composable'] === 'SearchBar' && scene['expanded'] === 'true') continue;
        const { root } = searchDraw({
          ...scene,
          shape,
          interaction: 'focused',
          shadowElevation: 3,
        });
        const nodes = all(root).filter(
          (n) =>
            n.visible &&
            (n === root ||
              /^(field|state|focus ring|state shadow level \d|shadow level \d)$/.test(
                n.name,
              )),
        );
        expect(nodes.length).toBeGreaterThan(3);
        for (const n of nodes)
          expect(radius(n), `${n.name} ${JSON.stringify(scene)}`).toBe(
            Number(tokens()[token]),
          );
      }
    });
  it('the expanded bar is always the full-screen shape (corner none)', () => {
    const { root } = searchDraw({
      composable: 'SearchBar',
      expanded: 'true',
      shape: 'large',
    });
    expect(radius(root)).toBe(Number(tokens()['corner-none']));
  });
  it('empty keeps full for the bar and extra-large for the docked one', () => {
    expect(radius(one(searchDraw({ composable: 'SearchBar' }).root, 'field'))).toBe(
      Number(tokens()['corner-full']),
    );
    expect(radius(searchDraw({ composable: 'DockedSearchBar' }).root)).toBe(
      Number(tokens()['corner-extra-large']),
    );
  });
});

describe('search-bar containerColor', () => {
  for (const mode of ['light', 'dark'] as const)
    for (const scene of CONTAINER_SCENES)
      it(`${mode} ${JSON.stringify(scene)}: a role colors the container`, () => {
        const { root } = searchDraw({ ...scene, containerColor: 'error' }, mode);
        expect(fillOf(container(root, scene))).toBe(tokens(mode)['error']);
      });
  it('empty keeps surface-container-high', () => {
    for (const scene of CONTAINER_SCENES)
      expect(fillOf(container(searchDraw(scene).root, scene))).toBe(
        tokens()['surface-container-high'],
      );
  });
});

describe('search-bar dividerColor', () => {
  for (const scene of [
    { composable: 'SearchBar', expanded: 'true', node: 'divider (bar)' },
    { composable: 'DockedSearchBar', expanded: 'true', node: 'divider' },
  ])
    it(`${String(scene.composable)}: a role colors the results divider, outline by default`, () => {
      const { node, ...values } = scene;
      const withColor = searchDraw({ ...values, dividerColor: 'primary' }).root;
      expect(fillOf(one(withColor, node))).toBe(tokens()['primary']);
      expect(fillOf(one(searchDraw(values).root, node))).toBe(tokens()['outline']);
    });
});

describe('search-bar tonalElevation', () => {
  const overlay = (values: Values) => {
    const n = named(searchDraw(values).root, 'tonal elevation')[0];
    return { visible: n !== undefined && n.visible, opacity: n?.opacity };
  };
  for (const dp of [1, 3, 6, 12])
    it(`${dp} dp over a surface container draws the surface overlay`, () => {
      const got = overlay({ containerColor: 'surface', tonalElevation: dp });
      expect(got.visible).toBe(true);
      expect(got.opacity).toBeCloseTo((4.5 * Math.log(dp + 1) + 2) / 100, 6);
    });
  it('only a surface container gets the overlay (as in Compose)', () => {
    expect(overlay({ containerColor: 'primary', tonalElevation: 6 }).visible).toBe(false);
    expect(overlay({ tonalElevation: 6 }).visible).toBe(false);
  });
  it('0 and empty draw no overlay', () => {
    expect(overlay({ containerColor: 'surface', tonalElevation: 0 }).visible).toBe(false);
    expect(overlay({ containerColor: 'surface' }).visible).toBe(false);
  });
  it('the overlay follows the container shape and area', () => {
    const { root } = searchDraw({
      containerColor: 'surface',
      tonalElevation: 3,
      shape: 'medium',
    });
    const n = one(root, 'tonal elevation');
    expect(radius(n)).toBe(Number(tokens()['corner-medium']));
    expect(yOf(n)).toBe(8);
  });
});

describe('search-bar shadowElevation', () => {
  const scenes = [
    { composable: 'SearchBar' },
    { composable: 'SearchBar', expanded: 'true' },
    { composable: 'DockedSearchBar' },
  ];
  for (const scene of scenes) {
    for (const dp of FILLED_ELEVATIONS)
      it(`${JSON.stringify(scene)}: ${dp} dp draws the level of ${dp} dp`, () => {
        expect(
          onlyBlurs(shadows(searchDraw({ ...scene, shadowElevation: dp }).root)),
        ).toEqual(onlyBlurs(levelOf(dp)));
      });
    it(`${JSON.stringify(scene)}: 0 and empty draw no shadow`, () => {
      expect(shadows(searchDraw({ ...scene, shadowElevation: 0 }).root)).toEqual([]);
      expect(shadows(searchDraw(scene).root)).toEqual([]);
    });
  }
  it('the shadow sits on the 56 high field of the collapsed bar, below the 8 top inset', () => {
    const { root } = searchDraw({ shadowElevation: 5 });
    const n = named(root, 'shadow level 3')[0]!;
    expect(n.visible).toBe(true);
    expect(yOf(n)).toBe(8);
    expect(heightOf(n)).toBe(56);
  });
});

describe('search-bar empty fields draw what they drew before', () => {
  for (const mode of ['light', 'dark'] as const)
    for (const style of ['bar', 'docked'])
      for (const expanded of ['true', 'false'])
        for (const interaction of ['none', 'hovered', 'focused', 'pressed'])
          it(`${mode} ${style} expanded ${expanded} ${interaction}`, () => {
            expectSameAsBefore(
              'search-bar',
              {
                ...SEARCH,
                query: 'jazz',
                trailingIcon: 'close',
                style,
                expanded,
                interaction,
              },
              mode,
            );
          });
});

// ------------------------------------------------------------------- carousel

const ITEMS = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    image: `https://example.com/${i}.jpg`,
    label: `Item ${i}`,
  }));
const carouselDraw = (
  values: Values,
  size: Size = { width: 360, height: 205 },
  mode: Mode = 'light',
) =>
  drawWithItems(
    'carousel',
    { items: ITEMS(6), itemSpacing: 8, preferredItemWidth: 186, ...values } as never,
    mode,
    size,
  );
/** The visible items with their position in the carousel's box (the strip and the inset add up). */
function itemBoxes(values: Values, size?: Size) {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  const walk = (n: SceneNode, ox: number, oy: number) => {
    const x = ox + xOf(n);
    const y = oy + yOf(n);
    if (n.name === 'item' && n.visible) out.push({ x, y, w: widthOf(n), h: heightOf(n) });
    if ('children' in n) for (const c of n.children) walk(c, x, y);
  };
  walk(carouselDraw(values, size).root, 0, 0);
  return out;
}
const COMPOSABLES = {
  'multi-browse': 'HorizontalMultiBrowseCarousel',
  uncontained: 'HorizontalUncontainedCarousel',
  'centered-hero': 'HorizontalCenteredHeroCarousel',
};
const round = (n: number) => Math.round(n * 100) / 100;

describe('carousel small item width (minSmallItemWidth, maxSmallItemWidth)', () => {
  it('multi-browse today: the small item is 40 wide at 360', () => {
    const items = itemBoxes({ composable: 'HorizontalMultiBrowseCarousel' });
    expect(round(items[items.length - 1]!.w)).toBe(40);
  });
  it('minSmallItemWidth raises the floor of the small item', () => {
    const items = itemBoxes({
      composable: 'HorizontalMultiBrowseCarousel',
      minSmallItemWidth: 52,
    });
    expect(round(items[items.length - 1]!.w)).toBe(52);
  });
  it('maxSmallItemWidth caps the small item', () => {
    const wide = { width: 440, height: 205 };
    const base = itemBoxes({ composable: 'HorizontalMultiBrowseCarousel' }, wide);
    const small = base[base.length - 1]!.w;
    expect(small).toBeGreaterThan(40);
    const capped = itemBoxes(
      { composable: 'HorizontalMultiBrowseCarousel', maxSmallItemWidth: 42 },
      wide,
    );
    expect(capped[capped.length - 1]!.w).toBeLessThanOrEqual(42);
  });
  it('centered-hero: the small items give way down to minSmallItemWidth', () => {
    const items = itemBoxes({ composable: 'HorizontalCenteredHeroCarousel' });
    expect(round(items[0]!.x)).toBe(0);
    const moved = itemBoxes({
      composable: 'HorizontalCenteredHeroCarousel',
      minSmallItemWidth: 52,
    });
    expect(round(moved[0]!.x)).toBe(0);
    expect(round(moved[0]!.w)).toBe(round(items[0]!.w - 24));
  });
});

describe('carousel maxItemWidth', () => {
  it('centered-hero: a cap below the hero width adds large items that fit it', () => {
    const wide = { width: 480, height: 205 };
    const uncapped = itemBoxes({ composable: 'HorizontalCenteredHeroCarousel' }, wide);
    expect(round(uncapped[0]!.w)).toBe(384);
    const capped = itemBoxes(
      { composable: 'HorizontalCenteredHeroCarousel', maxItemWidth: 160 },
      wide,
    );
    expect(capped[0]!.w).toBeLessThanOrEqual(160);
    expect(capped[0]!.w).toBeGreaterThan(100);
    expect(capped.length).toBeGreaterThan(1);
    expect(round(capped[0]!.x)).toBe(0);
  });
  it('a cap above the hero width changes nothing', () => {
    const wide = { width: 480, height: 205 };
    expect(
      itemBoxes(
        { composable: 'HorizontalCenteredHeroCarousel', maxItemWidth: 1000 },
        wide,
      ),
    ).toEqual(itemBoxes({ composable: 'HorizontalCenteredHeroCarousel' }, wide));
  });
});

describe('carousel contentPadding (horizontal, vertical)', () => {
  for (const composable of Object.values(COMPOSABLES))
    it(`${composable}: vertical shrinks the item height and offsets it`, () => {
      const items = itemBoxes({ composable, contentPaddingVertical: 12 });
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) {
        expect(i.y).toBe(12);
        expect(i.h).toBe(205 - 24);
      }
    });
  for (const composable of Object.values(COMPOSABLES))
    it(`${composable}: horizontal starts the strip inset and lays the items out in the narrower width`, () => {
      const items = itemBoxes({ composable, contentPaddingHorizontal: 16 });
      const base = itemBoxes({ composable });
      expect(round(items[0]!.x)).toBe(round(base[0]!.x + 16));
      const last = items[items.length - 1]!;
      // C4 (#5571): the cut item of uncontained keeps its size and the slot (16 to 344) cuts it.
      expect(last.x).toBeLessThan(360 - 16);
    });
  it('multi-browse: the arrangement is the one of the narrower width', () => {
    const padded = itemBoxes({
      composable: 'HorizontalMultiBrowseCarousel',
      contentPaddingHorizontal: 20,
    });
    const narrow = itemBoxes(
      { composable: 'HorizontalMultiBrowseCarousel' },
      { width: 320, height: 205 },
    );
    expect(padded.map((i) => round(i.w))).toEqual(narrow.map((i) => round(i.w)));
  });
});

describe('carousel empty fields draw what they drew before', () => {
  for (const mode of ['light', 'dark'] as const)
    // C4 (#5571): centered-hero is not here, its resting state moved to the start, as in Compose.
    for (const composable of [COMPOSABLES['multi-browse'], COMPOSABLES.uncontained])
      for (const width of [200, 360, 440, 600])
        for (const count of [1, 2, 3, 6])
          it(`${mode} ${composable} ${width} wide, ${count} items`, () => {
            expectSameAsBefore(
              'carousel',
              {
                items: ITEMS(count),
                composable,
                itemSpacing: 8,
                preferredItemWidth: 186,
                itemWidth: 140,
              },
              mode,
              { width, height: 205 },
            );
          });
});

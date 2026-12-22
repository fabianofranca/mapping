// F3 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `button`, `fab` and `extended-fab` change the
// drawing like Compose's `Button`, `FloatingActionButton` and `ExtendedFloatingActionButton`, and an empty field draws
// exactly what the component drew before.
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { drawIn, files, solid } from '../support/material3Library';
import { resolveTokens } from '../../src/model/components/tokens';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;

const entryOf = (id: string) => findEntry(catalog, id)!;
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entryOf(id), values as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);

/** The catalog of the library as the component files were before F3 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    const ids = ['button', 'fab', 'extended-fab'];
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
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills ?? []);

/** #5493: the FAB's icon is the default content of its `content` slot: compare without the slot and its wrappers. */
function unwrapSlots(n: SceneNode, dx = 0, dy = 0): SceneNode[] {
  if ((n as { sourceType?: string }).sourceType === 'slot') return [];
  const [a, b, c, d, x, y] = n.transform;
  if (n.name === 'frame' || n.name === 'icon (default)')
    return ('children' in n ? n.children : []).flatMap((k) =>
      unwrapSlots(k, dx + x, dy + y),
    );
  const moved = { ...n, transform: [a, b, c, d, x + dx, y + dy] } as SceneNode;
  if (!('children' in n)) return [moved];
  return [{ ...moved, children: n.children.flatMap((k) => unwrapSlots(k)) } as SceneNode];
}
const unwrapped = (root: SceneNode) => unwrapSlots(root)[0];

/** Drops the invisible nodes and the positional `id`s: the F3 shadow level rects are new, but invisible while the fields are empty. */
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
function expectSameAsBefore(id: string, values: Values, mode: Mode = 'light') {
  if (before === null) return;
  const old = drawIn(before, findEntry(before, id)!, values as never, mode);
  const now = draw(id, values, mode);
  expect(visibleOnly(unwrapped(now.root)), JSON.stringify(values)).toEqual(
    visibleOnly(unwrapped(old.root)),
  );
  // the FAB's `content` slot provides its content color to what is marked in it
  if (id !== 'fab') expect(now.provides).toEqual(old.provides);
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
const levelOf = (dp: number) => shadows(draw('surface', { shadowElevation: dp }).root);
const onlyBlurs = (s: { blur: number; y: number }[]) => s.map((x) => [x.blur, x.y]);
const FILLED_ELEVATIONS = [1, 3, 5, 8, 12];

describe('button elevation by state', () => {
  const field: Record<string, string> = {
    none: 'defaultElevation',
    pressed: 'pressedElevation',
    focused: 'focusedElevation',
    hovered: 'hoveredElevation',
  };
  for (const style of [
    'Button',
    'FilledTonalButton',
    'ElevatedButton',
    'OutlinedButton',
    'TextButton',
  ]) {
    for (const [interaction, key] of Object.entries(field)) {
      for (const dp of FILLED_ELEVATIONS) {
        it(`${style} ${interaction}: ${key} ${dp} draws the level of ${dp} dp`, () => {
          const got = shadows(
            draw('button', {
              contentText: 'Go',
              composable: style,
              interaction,
              [key]: dp,
            }).root,
          );
          expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
        });
      }
      it(`${style} ${interaction}: ${key} 0 draws no shadow`, () => {
        expect(
          shadows(
            draw('button', {
              contentText: 'Go',
              composable: style,
              interaction,
              [key]: 0,
            }).root,
          ),
        ).toEqual([]);
      });
    }
    for (const dp of FILLED_ELEVATIONS) {
      it(`${style} disabled: disabledElevation ${dp} draws the level of ${dp} dp`, () => {
        const got = shadows(
          draw('button', {
            contentText: 'Go',
            composable: style,
            enabled: 'false',
            disabledElevation: dp,
          }).root,
        );
        expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
      });
    }
    it(`${style}: the field of another state does not apply`, () => {
      const today = shadows(
        draw('button', { contentText: 'Go', composable: style }).root,
      );
      expect(
        shadows(
          draw('button', {
            contentText: 'Go',
            composable: style,
            hoveredElevation: 12,
            pressedElevation: 12,
            disabledElevation: 12,
          }).root,
        ),
      ).toEqual(today);
      const disabled = shadows(
        draw('button', { contentText: 'Go', composable: style, enabled: 'false' }).root,
      );
      expect(
        shadows(
          draw('button', {
            contentText: 'Go',
            composable: style,
            enabled: 'false',
            defaultElevation: 12,
            hoveredElevation: 12,
          }).root,
        ),
      ).toEqual(disabled);
    });
  }
  it('elevated hovered with no field keeps the built-in level 2', () => {
    expect(
      onlyBlurs(
        shadows(
          draw('button', {
            contentText: 'Go',
            composable: 'ElevatedButton',
            interaction: 'hovered',
          }).root,
        ),
      ),
    ).toEqual(onlyBlurs(levelOf(2)));
  });
  it('the shadow follows the shape', () => {
    const { root } = draw('button', {
      contentText: 'Go',
      defaultElevation: 3,
      shape: 'extraLarge',
    });
    const rects = all(root).filter(
      (n) => n.visible && n.type === 'rect' && /shadow/.test(n.name),
    );
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) expect(radius(r)).toBe(Number(tokens()['corner-extra-large']));
  });
});

describe('button border', () => {
  const stroke = (values: Values) => {
    const rect = named(
      draw('button', { contentText: 'Go', ...values }).root,
      'outline',
    )[0] as unknown as { stroke?: { width: number; paints: never } } | undefined;
    return rect?.stroke;
  };
  const colorOf = (s: ReturnType<typeof stroke>) =>
    s === undefined ? undefined : solid(s.paints);
  it('borderWidth replaces the outlined stroke width', () => {
    expect(stroke({ composable: 'OutlinedButton', borderWidth: 3 })?.width).toBe(3);
    expect(colorOf(stroke({ composable: 'OutlinedButton', borderWidth: 3 }))).toBe(
      tokens()['outline-variant'],
    );
  });
  it('borderWidth draws a border on any style, outline-variant by default', () => {
    for (const style of ['Button', 'FilledTonalButton', 'ElevatedButton', 'TextButton']) {
      const s = stroke({ composable: style, borderWidth: 2 });
      expect(s?.width, style).toBe(2);
      expect(colorOf(s), style).toBe(tokens()['outline-variant']);
    }
  });
  it('color sets the border color (light and dark)', () => {
    for (const mode of ['light', 'dark'] as const) {
      const rect = named(
        draw(
          'button',
          {
            contentText: 'Go',
            composable: 'Button',
            borderWidth: 2,
            borderColor: 'error',
          },
          mode,
        ).root,
        'outline',
      )[0] as unknown as { stroke: { paints: never } };
      expect(solid(rect.stroke.paints)).toBe(tokens(mode)['error']);
    }
    expect(
      colorOf(stroke({ composable: 'OutlinedButton', borderColor: 'primary' })),
    ).toBe(tokens()['primary']);
  });
  it('a color alone does not draw a border on a filled button', () => {
    expect(stroke({ composable: 'Button', borderColor: 'primary' })).toBeUndefined();
  });
  it('empty keeps today (outlined 1 dp outline-variant, none otherwise)', () => {
    expect(stroke({ composable: 'OutlinedButton' })?.width).toBe(1);
    expect(colorOf(stroke({ composable: 'OutlinedButton' }))).toBe(
      tokens()['outline-variant'],
    );
    for (const style of ['Button', 'FilledTonalButton', 'ElevatedButton', 'TextButton'])
      expect(stroke({ composable: style }), style).toBeUndefined();
  });
});

describe('button shape on every radius node', () => {
  const cases: [string, string][] = [
    ['none', 'corner-none'],
    ['extraSmall', 'corner-extra-small'],
    ['small', 'corner-small'],
    ['medium', 'corner-medium'],
    ['large', 'corner-large'],
    ['extraLarge', 'corner-extra-large'],
  ];
  for (const [shape, token] of cases) {
    it(`${shape} sets the corner of container, outline, state and shadows to ${token}`, () => {
      const scenes: Values[] = [
        { composable: 'ElevatedButton', interaction: 'hovered' },
        { composable: 'OutlinedButton', interaction: 'focused', focusedElevation: 3 },
      ];
      const names = new Set<string>();
      for (const scene of scenes) {
        const { root } = draw('button', { contentText: 'Go', shape, ...scene });
        for (const n of all(root).filter((x) =>
          /^(container|outline|state|elevated shadow|state shadow level \d)$/.test(
            x.name,
          ),
        )) {
          names.add(n.name);
          expect(radius(n), n.name).toBe(Number(tokens()[token]));
        }
      }
      expect([...names].sort()).toEqual([
        'container',
        'elevated shadow',
        'outline',
        'state',
        'state shadow level 2',
      ]);
    });
  }
});

describe('button empty fields draw what they drew before', () => {
  for (const mode of ['light', 'dark'] as const)
    for (const style of [
      'Button',
      'FilledTonalButton',
      'ElevatedButton',
      'OutlinedButton',
      'TextButton',
    ])
      for (const enabled of ['true', 'false'])
        for (const interaction of ['none', 'hovered', 'focused', 'pressed'])
          it(`${mode} ${style} enabled ${enabled} ${interaction}`, () => {
            expectSameAsBefore(
              'button',
              {
                contentText: 'Go',
                contentIcon: 'add',
                composable: style,
                enabled,
                interaction,
              },
              mode,
            );
          });
});

const FAB_ELEVATION: Record<string, string> = {
  none: 'defaultElevation',
  pressed: 'pressedElevation',
  focused: 'focusedElevation',
  hovered: 'hoveredElevation',
};
const fabBase: Record<string, Values> = {
  fab: { content: 'add' },
  'extended-fab': { text: 'Create', icon: 'add' },
};
const iconColor = (root: SceneNode) =>
  solid(
    (all(root).find((n) => n.type === 'path') as unknown as { fills: never[] }).fills,
  );

for (const id of ['fab', 'extended-fab']) {
  describe(`${id} elevation by state`, () => {
    for (const [interaction, key] of Object.entries(FAB_ELEVATION)) {
      for (const dp of FILLED_ELEVATIONS) {
        it(`${interaction}: ${key} ${dp} draws the level of ${dp} dp`, () => {
          const got = shadows(draw(id, { ...fabBase[id], interaction, [key]: dp }).root);
          expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
        });
      }
      it(`${interaction}: ${key} 0 draws no shadow`, () => {
        expect(shadows(draw(id, { ...fabBase[id], interaction, [key]: 0 }).root)).toEqual(
          [],
        );
      });
    }
    it('the field of another state does not apply', () => {
      const today = shadows(draw(id, fabBase[id]!).root);
      expect(
        shadows(
          draw(id, {
            ...fabBase[id],
            hoveredElevation: 12,
            pressedElevation: 12,
            focusedElevation: 12,
          }).root,
        ),
      ).toEqual(today);
    });
    it('hovered with no field keeps the built-in level 4', () => {
      expect(
        onlyBlurs(shadows(draw(id, { ...fabBase[id], interaction: 'hovered' }).root)),
      ).toEqual(onlyBlurs(levelOf(8)));
    });
  });

  describe(`${id} shape`, () => {
    const cases: [string, string][] = [
      ['none', 'corner-none'],
      ['extraSmall', 'corner-extra-small'],
      ['small', 'corner-small'],
      ['medium', 'corner-medium'],
      ['large', 'corner-large'],
      ['extraLarge', 'corner-extra-large'],
    ];
    for (const [shape, token] of cases) {
      it(`${shape} sets the corner of every node to ${token}`, () => {
        const names = new Set<string>();
        for (const scene of [
          { interaction: 'hovered' },
          { interaction: 'hovered', hoveredElevation: 3 },
        ]) {
          const { root } = draw(id, { ...fabBase[id], shape, ...scene });
          for (const n of all(root).filter((x) =>
            /^(fab|extended fab|state|elevated shadow|state shadow level \d)$/.test(
              x.name,
            ),
          )) {
            names.add(n.name);
            expect(radius(n), n.name).toBe(Number(tokens()[token]));
          }
        }
        expect(names.size).toBe(4);
      });
    }
    it('empty keeps the default corner', () => {
      const expected = Number(tokens()[id === 'fab' ? 'corner-large' : 'corner-large']);
      const { root } = draw(id, { ...fabBase[id], interaction: 'hovered' });
      expect(radius(root)).toBe(expected);
    });
  });

  describe(`${id} content color`, () => {
    it('an enum role colors the icon (light and dark)', () => {
      for (const mode of ['light', 'dark'] as const)
        expect(
          iconColor(draw(id, { ...fabBase[id], contentColor: 'error' }, mode).root),
        ).toBe(tokens(mode)['error']);
    });
    it('empty keeps the on-container color', () => {
      expect(iconColor(draw(id, fabBase[id]!).root)).toBe(
        tokens()['on-primary-container'],
      );
    });
  });

  describe(`${id} empty fields draw what they drew before`, () => {
    for (const mode of ['light', 'dark'] as const)
      for (const interaction of ['none', 'hovered', 'focused', 'pressed'])
        for (const containerColor of ['primaryContainer', 'tertiary', 'surface'])
          it(`${mode} ${interaction} ${containerColor}`, () => {
            expectSameAsBefore(id, { ...fabBase[id], interaction, containerColor }, mode);
          });
  });
}

describe('fab shape per size and content color', () => {
  it('empty keeps the shape of each size', () => {
    const t = tokens();
    expect(
      radius(
        draw('fab', { content: 'add', composable: 'SmallFloatingActionButton' }).root,
      ),
    ).toBe(Number(t['corner-medium']));
    expect(
      radius(draw('fab', { content: 'add', composable: 'FloatingActionButton' }).root),
    ).toBe(Number(t['corner-large']));
    expect(
      radius(
        draw('fab', { content: 'add', composable: 'LargeFloatingActionButton' }).root,
      ),
    ).toBe(Number(t['corner-extra-large']));
  });
  it('a shape overrides the size shape', () => {
    expect(
      radius(
        draw('fab', {
          content: 'add',
          composable: 'LargeFloatingActionButton',
          shape: 'none',
        }).root,
      ),
    ).toBe(Number(tokens()['corner-none']));
  });
  it('the state layer follows containerColor, not contentColor', () => {
    const root = draw('fab', {
      content: 'add',
      interaction: 'hovered',
      contentColor: 'error',
    }).root;
    expect(fillOf(named(root, 'state')[0]!)).toBe(tokens()['on-primary-container']);
  });
  for (const composable of [
    'SmallFloatingActionButton',
    'FloatingActionButton',
    'LargeFloatingActionButton',
  ])
    it(`${composable}: empty draws what it drew before`, () => {
      expectSameAsBefore('fab', { content: 'add', composable, interaction: 'hovered' });
    });
});

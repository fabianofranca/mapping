// F5 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `snackbar` and `tooltip` change the drawing like
// Compose's `Snackbar`, `PlainTooltip` and `RichTooltip`, and an empty field draws exactly what the component drew before.
import { renameV1Values } from '../support/material3Renames';
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { resolveTokens } from '../../src/model/components/tokens';
import { instantiate } from '../../src/model/components/instantiate';
import { defaultValues } from '../../src/model/libraryDrawing';
import {
  drawIn,
  files,
  instantiateOptions,
  solid,
  typeOf,
} from '../support/material3Library';
import { paintedNodes } from '../support/paintedNodes';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;
const IDS = ['snackbar', 'tooltip'];

/** The tables name the values by the short keys; `renameV1Values` gives the Compose names (B3 of #5493). */
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, findEntry(catalog, id)!, renameV1Values(id, values) as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The catalog of the library as the component files were before F5 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    return buildCatalog(
      files.map((f) => {
        const id = IDS.find((x) => f.path === `components/${x}.json`);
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
const named = (root: SceneNode, name: string) =>
  all(root).filter((n) => n.name === name && n.visible);
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills ?? []);
const radiusOf = (n: SceneNode) =>
  (n as unknown as { cornerRadius: number }).cornerRadius;
const effectsOf = (n: SceneNode) =>
  (
    n as unknown as {
      effects: { offset: { y: number }; blur: number; spread?: number }[];
    }
  ).effects;

/** Drops the invisible nodes and the positional `id`s: the new overlay and shadow nodes are invisible while the fields are empty. */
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
  const old = drawIn(
    before,
    findEntry(before, id)!,
    renameV1Values(id, values) as never,
    mode,
  );
  const now = draw(id, values, mode);
  expect(paintedNodes(now.root), JSON.stringify(values)).toEqual(paintedNodes(old.root));
  expect(now.provides).toEqual(old.provides);
}

const options = (id: string, key: string): string[] => {
  const field = typeOf(id).fields.find((f) => f.key === key) as unknown as {
    options: (string | { value: string })[];
  };
  return field.options.map((o) => (typeof o === 'string' ? o : o.value));
};
const SHAPES: Record<string, string> = {
  none: 'corner-none',
  extraSmall: 'corner-extra-small',
  small: 'corner-small',
  medium: 'corner-medium',
  large: 'corner-large',
  extraLarge: 'corner-extra-large',
};
const opacity = (dp: number) => (4.5 * Math.log(dp + 1) + 2) / 100;
const LONG = 'A long tooltip text that has to wrap into several lines of text';

const SNACK: Values = {
  message: 'Message archived',
  actionLabel: 'Undo',
  dismissAction: 'true',
};
const SNACK_VARIANTS: Values[] = [
  SNACK,
  { message: 'One', actionLabel: 'Undo' },
  {
    message: 'Message archived on a new line',
    actionLabel: 'Undo',
    actionOnNewLine: 'true',
  },
  {
    message: 'A long message that wraps onto a second line of the snackbar for sure here',
    actionLabel: 'Undo',
    dismissAction: 'true',
  },
];

describe('snackbar containerColor and shape', () => {
  for (const mode of ['light', 'dark'] as const)
    for (const role of options('snackbar', 'containerColor'))
      it(`${role} fills the snackbar in ${mode}`, () => {
        expect(
          fillOf(draw('snackbar', { ...SNACK, containerColor: role }, mode).root),
        ).toBe(tokens(mode)[kebab(role)]);
      });
  it('empty keeps inverse-surface', () => {
    expect(fillOf(draw('snackbar', SNACK).root)).toBe(tokens()['inverse-surface']);
  });
  for (const shape of options('snackbar', 'shape'))
    it(`shape ${shape} rounds the snackbar`, () => {
      expect(radiusOf(draw('snackbar', { ...SNACK, shape }).root)).toBe(
        tokens()[SHAPES[shape]!],
      );
    });
  it('empty shape keeps corner-extra-small', () => {
    expect(radiusOf(draw('snackbar', SNACK).root)).toBe(tokens()['corner-extra-small']);
  });
});

describe('snackbar contentColor, actionContentColor and dismissActionContentColor', () => {
  const pick = (values: Values, name: string, mode: Mode = 'light') =>
    named(draw('snackbar', values, mode).root, name)
      .filter((n) => n.type === 'text' || n.type === 'path')
      .map(fillOf);
  for (const mode of ['light', 'dark'] as const)
    for (const role of options('snackbar', 'contentColor')) {
      it(`contentColor ${role} colors the message in ${mode}`, () => {
        const want = tokens(mode)[kebab(role)];
        expect(pick({ ...SNACK, contentColor: role }, 'message', mode)).toEqual([want]);
        // the action and the close icon keep their own colors
        expect(pick({ ...SNACK, contentColor: role }, 'action label', mode)).toEqual([
          tokens(mode)['inverse-primary'],
        ]);
        expect(pick({ ...SNACK, contentColor: role }, 'icon-path', mode)).toEqual([
          tokens(mode)['inverse-on-surface'],
        ]);
      });
      it(`actionContentColor ${role} colors the action in ${mode}`, () => {
        expect(
          pick({ ...SNACK, actionContentColor: role }, 'action label', mode),
        ).toEqual([tokens(mode)[kebab(role)]]);
      });
      it(`dismissActionContentColor ${role} colors the close icon in ${mode}`, () => {
        expect(
          pick({ ...SNACK, dismissActionContentColor: role }, 'icon-path', mode),
        ).toEqual([tokens(mode)[kebab(role)]]);
      });
    }
  it('the multi-line message and the action on a new line follow the colors too', () => {
    const colors = { contentColor: 'error', actionContentColor: 'tertiary' };
    const multi = SNACK_VARIANTS[3]!;
    expect(pick({ ...multi, ...colors }, 'multi-line message')).toEqual([
      tokens()['error'],
    ]);
    const newLine = SNACK_VARIANTS[2]!;
    expect(pick({ ...newLine, ...colors }, 'message with action on new line')).toEqual([
      tokens()['error'],
    ]);
    expect(pick({ ...newLine, ...colors }, 'action label')).toEqual([
      tokens()['tertiary'],
    ]);
    expect(
      pick(
        { ...newLine, dismissAction: 'true', dismissActionContentColor: 'scrim' },
        'icon-path',
      ),
    ).toEqual([tokens()['scrim']]);
  });
});

describe('tooltip colors (plain: containerColor and contentColor; rich: the color set)', () => {
  const plain = (values: Values, mode: Mode = 'light') =>
    draw('tooltip', { composable: 'PlainTooltip', text: 'Hint', ...values }, mode).root;
  const rich = (values: Values, mode: Mode = 'light') =>
    draw(
      'tooltip',
      {
        composable: 'RichTooltip',
        text: 'Body',
        title: 'Title',
        action: 'Go',
        ...values,
      },
      mode,
    ).root;
  for (const mode of ['light', 'dark'] as const)
    for (const role of options('tooltip', 'containerColor')) {
      const want = (m: Mode) => tokens(m)[kebab(role)];
      it(`containerColor ${role} fills the plain tooltip in ${mode}`, () => {
        expect(fillOf(named(plain({ containerColor: role }, mode), 'plain')[0]!)).toBe(
          want(mode),
        );
      });
      it(`colorsContainerColor ${role} fills the rich tooltip in ${mode}`, () => {
        expect(
          fillOf(named(rich({ colorsContainerColor: role }, mode), 'rich')[0]!),
        ).toBe(want(mode));
      });
      it(`contentColor ${role} colors the plain text in ${mode}`, () => {
        expect(fillOf(named(plain({ contentColor: role }, mode), 'text')[0]!)).toBe(
          want(mode),
        );
      });
      it(`colorsContentColor ${role} colors the rich text in ${mode}`, () => {
        const root = rich({ colorsContentColor: role }, mode);
        expect(fillOf(named(root, 'text')[0]!)).toBe(want(mode));
        expect(fillOf(named(root, 'title')[0]!)).toBe(tokens(mode)['on-surface-variant']);
      });
      it(`titleContentColor ${role} colors the rich title in ${mode}`, () => {
        const root = rich({ titleContentColor: role }, mode);
        expect(fillOf(named(root, 'title')[0]!)).toBe(want(mode));
        expect(fillOf(named(root, 'text')[0]!)).toBe(tokens(mode)['on-surface-variant']);
      });
      it(`actionContentColor ${role} colors the rich action in ${mode}`, () => {
        expect(
          fillOf(named(rich({ actionContentColor: role }, mode), 'action label')[0]!),
        ).toBe(want(mode));
      });
    }
  it('each style ignores the other style color fields', () => {
    const p = plain({ colorsContainerColor: 'error', colorsContentColor: 'error' });
    expect(fillOf(named(p, 'plain')[0]!)).toBe(tokens()['inverse-surface']);
    expect(fillOf(named(p, 'text')[0]!)).toBe(tokens()['inverse-on-surface']);
    const r = rich({ containerColor: 'error', contentColor: 'error' });
    expect(fillOf(named(r, 'rich')[0]!)).toBe(tokens()['surface-container']);
    expect(fillOf(named(r, 'text')[0]!)).toBe(tokens()['on-surface-variant']);
  });
  it('the anchored caret follows the container color', () => {
    const caretFills = (style: string, values: Values) => {
      const entry = findEntry(catalog, 'tooltip')!;
      const drawn = instantiate(
        entry.component!,
        {
          ...defaultValues(entry.type),
          ...renameV1Values('tooltip', { style, text: 'Hint', ...values }),
        } as never,
        { x: 0, y: 0, ...entry.component!.size },
        {
          ...instantiateOptions(catalog, 'light'),
          anchor: { side: 'top', centerX: 50, centerY: 48, width: 40, height: 40 },
        },
      );
      return named(drawn.root, 'caret').map(fillOf);
    };
    expect(caretFills('plain', {})).toEqual([tokens()['inverse-surface']]);
    expect(caretFills('plain', { containerColor: 'error' })).toEqual([tokens()['error']]);
    expect(caretFills('rich', {})).toEqual([tokens()['surface-container']]);
    expect(caretFills('rich', { colorsContainerColor: 'error' })).toEqual([
      tokens()['error'],
    ]);
  });
});

describe('tooltip shape', () => {
  for (const shape of options('tooltip', 'shape')) {
    it(`shape ${shape} rounds the plain and the rich tooltip`, () => {
      const want = tokens()[SHAPES[shape]!];
      const p = draw('tooltip', { composable: 'PlainTooltip', text: 'Hint', shape }).root;
      const r = draw('tooltip', { composable: 'RichTooltip', text: 'Body', shape }).root;
      expect(radiusOf(named(p, 'plain')[0]!)).toBe(want);
      expect(radiusOf(named(r, 'rich')[0]!)).toBe(want);
    });
  }
  it('empty keeps corner-extra-small (plain) and corner-medium (rich)', () => {
    const p = draw('tooltip', { composable: 'PlainTooltip', text: 'Hint' }).root;
    const r = draw('tooltip', { composable: 'RichTooltip', text: 'Body' }).root;
    expect(radiusOf(named(p, 'plain')[0]!)).toBe(tokens()['corner-extra-small']);
    expect(radiusOf(named(r, 'rich')[0]!)).toBe(tokens()['corner-medium']);
  });
});

describe('tooltip maxWidth', () => {
  it('limits the plain tooltip and its text (the padding counts, like the Compose sizeIn)', () => {
    const root = draw('tooltip', {
      composable: 'PlainTooltip',
      text: LONG,
      maxWidth: 120,
    }).root;
    expect(named(root, 'plain')[0]!.width).toBe(120);
    expect(named(root, 'text')[0]!.width).toBeLessThanOrEqual(104);
  });
  it('empty keeps the 200 of the plain tooltip', () => {
    const root = draw('tooltip', { composable: 'PlainTooltip', text: LONG }).root;
    expect(named(root, 'plain')[0]!.width).toBe(200);
  });
  it('limits the rich tooltip', () => {
    const root = draw('tooltip', {
      composable: 'RichTooltip',
      text: LONG,
      maxWidth: 150,
    }).root;
    expect(named(root, 'rich')[0]!.width).toBe(150);
  });
});

describe('tooltip tonalElevation', () => {
  const overlay = (style: string, values: Values, mode: Mode = 'light') =>
    named(
      draw('tooltip', { style, text: 'Hint', ...values }, mode).root,
      'tonal elevation',
    )[0];
  const surfaceKey = (style: string) =>
    style === 'plain' ? 'containerColor' : 'colorsContainerColor';
  for (const style of ['plain', 'rich'])
    describe(style, () => {
      for (const dp of [1, 3, 8])
        it(`${dp} dp over a surface container draws the surface tint at Compose's opacity`, () => {
          for (const mode of ['light', 'dark'] as const) {
            const node = overlay(
              style,
              { [surfaceKey(style)]: 'surface', tonalElevation: dp },
              mode,
            )!;
            expect(node.opacity).toBeCloseTo(opacity(dp), 4);
            expect(fillOf(node)).toBe(tokens(mode)['surface-tint']);
            expect(radiusOf(node)).toBe(
              tokens()[style === 'plain' ? 'corner-extra-small' : 'corner-medium'],
            );
          }
        });
      it('a container color other than surface (or empty) draws none', () => {
        expect(
          overlay(style, { [surfaceKey(style)]: 'primary', tonalElevation: 3 }),
        ).toBeUndefined();
        expect(overlay(style, { tonalElevation: 3 })).toBeUndefined();
      });
      it('empty or 0 draws none', () => {
        expect(overlay(style, { [surfaceKey(style)]: 'surface' })).toBeUndefined();
        expect(
          overlay(style, { [surfaceKey(style)]: 'surface', tonalElevation: 0 }),
        ).toBeUndefined();
      });
    });
});

describe('tooltip shadowElevation', () => {
  const shadowOf = (style: string, values: Values) => {
    const root = draw('tooltip', { style, text: 'Hint', ...values }).root;
    return all(root)
      .filter((n) => n.visible && effectsOf(n)?.length > 0)
      .flatMap(effectsOf);
  };
  for (const style of ['plain', 'rich']) {
    it(`${style}: a larger elevation casts a larger shadow (point and ambient)`, () => {
      const small = shadowOf(style, { shadowElevation: 3 });
      const big = shadowOf(style, { shadowElevation: 12 });
      expect(small).toHaveLength(2);
      expect(big).toHaveLength(2);
      for (const i of [0, 1]) {
        expect(big[i]!.offset.y).toBeGreaterThan(small[i]!.offset.y);
        expect(big[i]!.blur).toBeGreaterThan(small[i]!.blur);
      }
      expect(big[1]!.spread!).toBeGreaterThan(small[1]!.spread!);
    });
  }
  it('the shadow follows the elevation of the Material levels (12 dp: ambient y 8, blur 12, spread 6)', () => {
    const [, ambient] = shadowOf('plain', { shadowElevation: 12 });
    expect(ambient!.offset.y).toBeCloseTo(8, 0);
    expect(ambient!.blur).toBeCloseTo(12, 0);
    expect(ambient!.spread).toBeCloseTo(6, 0);
  });
  it('plain with an empty or 0 elevation casts no shadow; rich keeps its level 2 one', () => {
    expect(shadowOf('plain', {})).toEqual([]);
    expect(shadowOf('plain', { shadowElevation: 0 })).toEqual([]);
    expect(shadowOf('rich', {})).toHaveLength(2);
    expect(shadowOf('rich', { shadowElevation: 0 })).toEqual(shadowOf('rich', {}));
  });
});

describe('empty fields draw what they drew before', () => {
  const cases: [string, Values][] = [
    ...SNACK_VARIANTS.map((v, i) => [`snackbar variant ${i}`, v] as [string, Values]),
    ['snackbar', { message: 'Only a message' }],
    ['tooltip plain', { composable: 'PlainTooltip', text: 'Hint' }],
    ['tooltip plain long', { composable: 'PlainTooltip', text: LONG }],
    // A rich action sits in a 48 target since C4 of #5493 (material3NoticesComponents).
    ['tooltip rich text only', { composable: 'RichTooltip', text: 'Body' }],
    [
      'tooltip 0 elevations',
      { composable: 'RichTooltip', text: 'Body', tonalElevation: 0, shadowElevation: 0 },
    ],
  ];
  for (const [name, values] of cases)
    for (const mode of ['light', 'dark'] as const)
      it(`${name} ${mode}`, () => {
        expectSameAsBefore(
          name.startsWith('snackbar') ? 'snackbar' : 'tooltip',
          values,
          mode,
        );
      });
});

describe('the anchored tooltip draws what it drew before', () => {
  for (const style of ['plain', 'rich'])
    for (const side of ['top', 'bottom', 'start', 'end'] as const)
      it(`${style} ${side}`, () => {
        if (before === null) return;
        const run = (cat: typeof catalog) => {
          const entry = findEntry(cat, 'tooltip')!;
          return instantiate(
            entry.component!,
            { ...defaultValues(entry.type), style, text: 'Hint' } as never,
            { x: 0, y: 0, ...entry.component!.size },
            {
              ...instantiateOptions(cat, 'light'),
              anchor: { side, centerX: 50, centerY: 48, width: 40, height: 40 },
            },
          );
        };
        expect(visibleOnly(run(catalog).root)).toEqual(visibleOnly(run(before).root));
      });
});

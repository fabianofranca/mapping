// F4 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `navigation-rail` and `tabs` change the
// drawing like Compose's `NavigationRail`, `WideNavigationRail`, `ModalWideNavigationRail` and `PrimaryTabRow`, and an
// empty field draws exactly what the component drew before.
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { resolveTokens } from '../../src/model/components/tokens';
import { drawIn, files, solid, typeOf } from '../support/material3Library';
import { layoutNavigation } from '../support/material3NavLayout';

type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;

const catalog = buildCatalog(files);
const entryOf = (id: string, cat = catalog) => findEntry(cat, id)!;
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entryOf(id), values as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const roleColor = (role: string, mode: Mode = 'light') =>
  tokens(mode)[kebab(role)] as string;
const radiusOf = (shape: string) => Number(tokens()[`corner-${kebab(shape)}`] ?? 0);

/** The catalog of the library as the component files were before F4 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    const ids = ['navigation-rail', 'tabs'];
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
/** The absolute position of a node (translations only: no node here rotates). */
function absPos(
  root: SceneNode,
  target: SceneNode,
  x = 0,
  y = 0,
): { x: number; y: number } | null {
  const nx = x + root.transform[4];
  const ny = y + root.transform[5];
  if (root === target) return { x: nx, y: ny };
  if ('children' in root)
    for (const c of root.children) {
      const found = absPos(c, target, nx, ny);
      if (found !== null) return found;
    }
  return null;
}
/** The nodes that really draw: an invisible node hides its whole subtree. */
function shown(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  if (!node.visible) return out;
  out.push(node);
  if ('children' in node) for (const c of node.children) shown(c, out);
  return out;
}
const named = (root: SceneNode, name: string) => all(root).filter((n) => n.name === name);
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills ?? []);
const iconColor = (n: SceneNode) => fillOf(all(n).find((c) => c.type === 'path')!);

/** Drops the invisible nodes and the positional `id`s. */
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
  const old = drawIn(before, entryOf(id, before), values as never, mode);
  const now = draw(id, values, mode);
  expect(visibleOnly(now.root), JSON.stringify(values)).toEqual(visibleOnly(old.root));
  expect(now.provides).toEqual(old.provides);
}

const ROLES = (id: string, key: string): string[] => {
  const f = typeOf(id).fields.find((x) => x.key === key);
  const options = (f as { options?: readonly (string | { value: string })[] } | undefined)
    ?.options;
  return (options ?? []).map((o) => (typeof o === 'string' ? o : o.value));
};
const SHAPES = ['none', 'extraSmall', 'small', 'medium', 'large', 'extraLarge'];
const items = [
  { label: 'Home', icon: 'home', selected: 'true' },
  { label: 'Search', icon: 'search', selected: 'false' },
  { label: 'Profile', icon: 'person', selected: 'false' },
];

// ---------------------------------------------------------------------------------------------------------------
describe('navigation-rail', () => {
  const sheet = (values: Values, mode: Mode = 'light') =>
    named(draw('navigation-rail', { ...values }, mode).root, 'rail sheet')[0]!;
  const RAIL = { style: 'rail' };
  const WIDE_E = { style: 'wide', initialValue: 'Expanded' };
  const WIDE_C = { style: 'wide', initialValue: 'Collapsed' };
  const MODAL_E = { style: 'modal-wide', initialValue: 'Expanded' };
  const MODAL_C = { style: 'modal-wide', initialValue: 'Collapsed' };

  describe('container color by variant and state', () => {
    const cases: [string, Values, string, string][] = [
      ['rail', RAIL, 'containerColor', 'surface'],
      ['wide expanded', WIDE_E, 'colorsContainerColor', 'surface'],
      ['wide collapsed', WIDE_C, 'colorsContainerColor', 'surface'],
      ['modal-wide collapsed', MODAL_C, 'colorsContainerColor2', 'surface'],
      ['modal-wide expanded', MODAL_E, 'modalContainerColor', 'surface-container'],
    ];
    for (const [name, base, field, def] of cases) {
      it.each(['light', 'dark'] as const)(
        `${name}: ${field} draws the role (%s)`,
        (mode) => {
          for (const role of ROLES('navigation-rail', field))
            expect(fillOf(sheet({ ...base, [field]: role }, mode)), role).toBe(
              roleColor(role, mode),
            );
        },
      );
      it(`${name}: ${field} empty keeps ${def}`, () => {
        expect(fillOf(sheet(base))).toBe(tokens()[def]);
      });
      for (const other of cases.filter(([n]) => n !== name).map((c) => c[2]))
        if (other !== field)
          it(`${name}: ${other} does not apply`, () => {
            expect(fillOf(sheet({ ...base, [other]: 'error' }))).toBe(
              fillOf(sheet(base)),
            );
          });
    }
  });

  describe('shape', () => {
    for (const shape of SHAPES) {
      it(`wide: shape ${shape} sets the sheet corner (collapsed and expanded)`, () => {
        for (const base of [WIDE_E, WIDE_C])
          expect(radius(sheet({ ...base, shape }))).toBe(radiusOf(shape));
      });
      it(`modal-wide expanded: expandedShape ${shape}`, () => {
        expect(radius(sheet({ ...MODAL_E, expandedShape: shape }))).toBe(radiusOf(shape));
        expect(radius(sheet({ ...MODAL_E, collapsedShape: shape }))).toBe(
          radius(sheet(MODAL_E)),
        );
      });
      it(`modal-wide collapsed: collapsedShape ${shape}`, () => {
        expect(radius(sheet({ ...MODAL_C, collapsedShape: shape }))).toBe(
          radiusOf(shape),
        );
        expect(radius(sheet({ ...MODAL_C, expandedShape: shape }))).toBe(0);
      });
    }
    it('empty keeps 0 (large on the expanded modal) and a field of another variant does not apply', () => {
      expect(radius(sheet(WIDE_E))).toBe(0);
      expect(radius(sheet(MODAL_C))).toBe(0);
      expect(radius(sheet(MODAL_E))).toBe(radiusOf('large'));
      expect(radius(sheet({ ...RAIL, shape: 'large', expandedShape: 'large' }))).toBe(0);
      expect(radius(sheet({ ...MODAL_E, shape: 'none' }))).toBe(radiusOf('large'));
    });
  });

  describe('hideOnCollapse', () => {
    const shown = (values: Values) =>
      named(draw('navigation-rail', { ...values }).root, 'rail sheet').some(
        (n) => n.visible,
      );
    it('true hides the collapsed modal rail (it slides off the screen)', () => {
      expect(shown({ ...MODAL_C, hideOnCollapse: 'true' })).toBe(false);
    });
    it('false, empty, the expanded modal and the other variants stay on screen', () => {
      expect(shown({ ...MODAL_C, hideOnCollapse: 'false' })).toBe(true);
      expect(shown(MODAL_C)).toBe(true);
      expect(shown({ ...MODAL_E, hideOnCollapse: 'true' })).toBe(true);
      expect(shown({ ...WIDE_C, hideOnCollapse: 'true' })).toBe(true);
      expect(shown({ ...RAIL, hideOnCollapse: 'true' })).toBe(true);
    });
  });

  describe('expandedHeaderTopPadding', () => {
    // The destinations are child markings: the first one's top, in the container, after the layout of the tree.
    const top = (values: Values) =>
      layoutNavigation(
        'navigation-rail',
        values,
        items.map((row) => ({
          type:
            values.style === 'rail'
              ? 'navigation-rail-item'
              : 'wide-navigation-rail-item',
          values: row,
        })),
        { width: 220, height: 400 },
      ).kidRects[0]!.y;
    it.each([8, 24, 40])(
      '%s dp moves the destinations down on the expanded modal',
      (dp) => {
        expect(top({ ...MODAL_E, expandedHeaderTopPadding: dp })).toBe(top(MODAL_E) + dp);
      },
    );
    it('does nothing on the collapsed modal, the wide and the rail', () => {
      for (const base of [MODAL_C, WIDE_E, RAIL])
        expect(top({ ...base, expandedHeaderTopPadding: 24 })).toBe(top(base));
    });
  });

  describe('fields that no drawn node uses', () => {
    // Compose's items carry their own colors, and the scrim and the header are separate markings.
    it.each([
      'contentColor',
      'colorsContentColor',
      'colorsContentColor2',
      'modalContentColor',
      'modalScrimColor',
    ])('%s draws as before', (field) => {
      for (const base of [RAIL, WIDE_E, MODAL_E, MODAL_C])
        expectSameAsBefore('navigation-rail', { ...base, [field]: 'error' });
    });
  });

  describe('an empty field draws what the component drew before', () => {
    for (const style of ['rail', 'wide', 'modal-wide'])
      for (const initialValue of ['Expanded', 'Collapsed'])
        for (const interaction of ['none', 'hovered'])
          for (const mode of ['light', 'dark'] as const)
            it(`${style} ${initialValue} ${interaction} (${mode})`, () => {
              expectSameAsBefore(
                'navigation-rail',
                { style, initialValue, interaction },
                mode,
              );
            });
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('tabs', () => {
  const STYLES = ['primary', 'secondary', 'primary-scrollable', 'secondary-scrollable'];
  const scrollable = STYLES.filter((s) => s.endsWith('scrollable'));
  const fixed = STYLES.filter((s) => !s.endsWith('scrollable'));
  const drawn = (values: Values, mode: Mode = 'light') =>
    draw('tabs', { items, ...values }, mode).root;
  const visibleTabs = (root: SceneNode) => shown(root).filter((n) => n.name === 'tab');
  const labelColors = (root: SceneNode) =>
    shown(root)
      .filter((n) => n.type === 'text')
      .map(fillOf);
  const selectedIndexes = (root: SceneNode) =>
    visibleTabs(root)
      .map((t, i) =>
        all(t).some(
          (n) =>
            /indicator/.test(n.name) && n.visible && /primary|secondary/.test(n.name),
        )
          ? i
          : -1,
      )
      .filter((i) => i >= 0);

  it.each(STYLES)('%s: containerColor draws the role (light and dark)', (style) => {
    for (const mode of ['light', 'dark'] as const)
      for (const role of ROLES('tabs', 'containerColor'))
        expect(fillOf(drawn({ style, containerColor: role }, mode)), role).toBe(
          roleColor(role, mode),
        );
  });
  it('containerColor empty keeps surface', () => {
    expect(fillOf(drawn({}))).toBe(tokens()['surface']);
  });

  describe('contentColor', () => {
    it.each(STYLES)(
      '%s: colors the icons and labels of every tab like the row content',
      (style) => {
        for (const mode of ['light', 'dark'] as const)
          for (const role of ['error', 'tertiary', 'onSurface']) {
            const root = drawn({ style, contentColor: role }, mode);
            const want = roleColor(role, mode);
            for (const c of labelColors(root)) expect(c, role).toBe(want);
            for (const i of all(root).filter(
              (n) => n.name === 'home' || n.name === 'search',
            ))
              expect(iconColor(i)).toBe(want);
          }
      },
    );
    it('empty keeps primary or on-surface for the selected tab and on-surface-variant for the others', () => {
      expect(labelColors(drawn({ style: 'primary' }))).toEqual([
        tokens()['primary'],
        tokens()['on-surface-variant'],
        tokens()['on-surface-variant'],
      ]);
    });
  });

  describe('selectedTabIndex', () => {
    it.each(STYLES)(
      '%s: the tab at the index is the selected one, whatever the rows say',
      (style) => {
        const base = drawn({ style });
        const pick = (idx: number) =>
          labelColors(drawn({ style, selectedTabIndex: idx })).map(
            (c) => c !== tokens()['on-surface-variant'],
          );
        expect(pick(0)).toEqual([true, false, false]);
        expect(pick(1)).toEqual([false, true, false]);
        expect(pick(2)).toEqual([false, false, true]);
        expect(labelColors(drawn({ style, selectedTabIndex: 0 }))).toEqual(
          labelColors(base),
        );
      },
    );
    it('moves the indicator and the state layer', () => {
      for (const style of STYLES) {
        const root = drawn({ style, selectedTabIndex: 2, interaction: 'hovered' });
        expect(selectedIndexes(root)).toEqual([2]);
        const states = visibleTabs(root).map(
          (t) => named(t, 'state').filter((n) => n.visible).length,
        );
        expect(states).toEqual([0, 0, 1]);
      }
    });
    it('an index outside the rows selects none', () => {
      expect(selectedIndexes(drawn({ style: 'primary', selectedTabIndex: 7 }))).toEqual(
        [],
      );
    });
  });

  describe('edgePadding and minTabWidth (scrollable rows)', () => {
    const firstX = (style: string, values: Values) => {
      const root = drawn({ style, ...values });
      return absPos(root, visibleTabs(root)[0]!)!.x;
    };
    it.each(scrollable)('%s: edgePadding sets the start inset', (style) => {
      expect(firstX(style, {})).toBe(52);
      for (const dp of [0, 16, 100]) expect(firstX(style, { edgePadding: dp })).toBe(dp);
    });
    it.each(fixed)('%s: edgePadding and minTabWidth do not apply', (style) => {
      expectSameAsBefore('tabs', { items, style, edgePadding: 8, minTabWidth: 200 });
    });
    // Conflict between #5491 (the floors yield to the cut: a hug child takes at most the space left in its row) and
    // #5492 F4 (every tab at least `minTabWidth`): the test follows the child-layout engine, so only the tabs that
    // still have space keep the floor; the conflict goes to the owner's decision (a `bug` issue).
    it.each(scrollable)('%s: minTabWidth sets the smallest tab width', (style) => {
      const widths = (v: Values) =>
        visibleTabs(drawn({ style, ...v })).map((t) => t.width);
      expect(Math.min(...widths({}))).toBeGreaterThanOrEqual(90);
      for (const w of [60, 140, 200])
        expect(widths({ minTabWidth: w })[0]).toBeGreaterThanOrEqual(w);
      expect(Math.min(...widths({ minTabWidth: 60 }))).toBeLessThan(90);
    });
  });

  describe('an empty field draws what the component drew before', () => {
    for (const style of STYLES)
      for (const iconPosition of ['top', 'leading'])
        for (const interaction of ['none', 'pressed'])
          for (const mode of ['light', 'dark'] as const)
            it(`${style} ${iconPosition} ${interaction} (${mode})`, () => {
              expectSameAsBefore(
                'tabs',
                { items, style, iconPosition, interaction },
                mode,
              );
            });
  });
});

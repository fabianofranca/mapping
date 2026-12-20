// F4 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `bottom-app-bar`, `navigation-bar` and
// `short-navigation-bar` change the drawing like Compose's `BottomAppBar`, `NavigationBar` and `ShortNavigationBar`, and an
// empty field draws exactly what the component drew before.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FILE, drawIn, files, solid, typeOf } from '../support/material3Library';
import { resolveTokens } from '../../src/model/components/tokens';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;
const IDS = ['bottom-app-bar', 'navigation-bar', 'short-navigation-bar'];

const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, findEntry(catalog, id)!, values as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The catalog of the library as the component files were before F4 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    return buildCatalog(
      files.map((f) => {
        const id = IDS.find((x) => f.path === `components/${x}.json`);
        if (id === undefined) return f;
        const text = execFileSync(
          'git',
          ['show', `HEAD:libraries/material3-compose/components/${id}.json`],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
        );
        return { ...f, text };
      }),
    );
  } catch {
    return null;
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
const pos = (n: SceneNode) => ({ x: n.transform[4], y: n.transform[5], width: n.width });

/** Drops the invisible nodes and the positional `id`s: the tonal overlay is new, but invisible while the field is empty. */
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
  expect(visibleOnly(now.root), JSON.stringify(values)).toEqual(visibleOnly(old.root));
  expect(now.provides).toEqual(old.provides);
}

const ITEMS = [
  { label: 'Home', icon: 'home', selected: true },
  { label: 'Search', icon: 'search', selected: false },
  { label: 'Profile', icon: 'person', selected: false },
];
const BASE: Record<string, Values> = {
  'bottom-app-bar': {
    actionIcon1: 'check',
    actionIcon2: 'edit',
    actionIcon3: 'favorite',
    floatingActionButton: 'add',
  },
  'navigation-bar': { items: ITEMS },
  'short-navigation-bar': { items: ITEMS },
};
const roles = (id: string): string[] => {
  const field = typeOf(id).fields.find((f) => f.key === 'containerColor') as unknown as {
    options: (string | { value: string })[];
  };
  return field.options.map((o) => (typeof o === 'string' ? o : o.value));
};
const opacity = (dp: number) => (4.5 * Math.log(dp + 1) + 2) / 100;

for (const id of IDS) {
  describe(`${id} containerColor`, () => {
    for (const mode of ['light', 'dark'] as const)
      for (const role of roles(id))
        it(`${role} fills the bar in ${mode}`, () => {
          expect(fillOf(draw(id, { ...BASE[id], containerColor: role }, mode).root)).toBe(
            tokens(mode)[kebab(role)],
          );
        });
    it('empty keeps surface-container', () => {
      expect(fillOf(draw(id, BASE[id]!).root)).toBe(tokens()['surface-container']);
    });
  });
}

for (const id of ['bottom-app-bar', 'navigation-bar']) {
  describe(`${id} tonalElevation`, () => {
    const overlay = (values: Values, mode: Mode = 'light') =>
      named(draw(id, { ...BASE[id], ...values }, mode).root, 'tonal elevation')[0];
    for (const dp of [1, 3, 8])
      it(`${dp} dp over a surface container draws the surface tint at Compose's opacity`, () => {
        for (const mode of ['light', 'dark'] as const) {
          const node = overlay({ containerColor: 'surface', tonalElevation: dp }, mode)!;
          expect(node.opacity).toBeCloseTo(opacity(dp), 4);
          expect(fillOf(node)).toBe(tokens(mode)['surface-tint']);
        }
      });
    it('a container color other than surface (or empty) draws none', () => {
      expect(overlay({ containerColor: 'primary', tonalElevation: 3 })).toBeUndefined();
      expect(overlay({ tonalElevation: 3 })).toBeUndefined();
    });
    it('empty or 0 draws none', () => {
      expect(overlay({ containerColor: 'surface' })).toBeUndefined();
      expect(overlay({ containerColor: 'surface', tonalElevation: 0 })).toBeUndefined();
    });
  });
}

describe('bottom-app-bar contentColor', () => {
  const iconColors = (values: Values, mode: Mode = 'light') =>
    all(draw('bottom-app-bar', { ...BASE['bottom-app-bar'], ...values }, mode).root)
      .filter((n) => n.type === 'path' && n.visible)
      .map(fillOf);
  it('a role colors the action icons and the FAB keeps its own color', () => {
    for (const mode of ['light', 'dark'] as const) {
      const got = iconColors({ contentColor: 'error' }, mode);
      expect(got.filter((c) => c === tokens(mode)['error'])).toHaveLength(3);
      expect(got).toContain(tokens(mode)['on-secondary-container']);
    }
  });
  it('empty keeps on-surface; a container color alone gives its content color', () => {
    expect(iconColors({})[0]).toBe(tokens()['on-surface']);
    expect(iconColors({ containerColor: 'primary' })[0]).toBe(tokens()['on-primary']);
    expect(iconColors({ containerColor: 'primary', contentColor: 'error' })[0]).toBe(
      tokens()['error'],
    );
  });
});

describe('bottom-app-bar horizontal and vertical (contentPadding)', () => {
  const at = (values: Values) => {
    const root = draw('bottom-app-bar', { ...BASE['bottom-app-bar'], ...values }).root;
    const actions = pos(named(root, 'actions')[0]!);
    const fab = pos(named(root, 'floating action button')[0]!);
    return { left: actions.x, top: actions.y, fabLeft: fab.x, fabTop: fab.y };
  };
  it('empty keeps 4 on the left and 12 and 16 for the FAB', () => {
    const d = at({});
    const w = pos(draw('bottom-app-bar', BASE['bottom-app-bar']!).root).width;
    expect(d.left).toBe(4);
    expect(d.fabTop).toBe(12);
    expect(d.fabLeft).toBe(w - 16 - 56);
  });
  it('horizontal moves the actions and the FAB', () => {
    const d = at({ horizontal: 20 });
    const e = at({});
    expect(d.left).toBe(20);
    expect(d.fabLeft).toBe(e.fabLeft - 16);
  });
  it('vertical moves the actions down and the FAB', () => {
    const d = at({ vertical: 10 });
    const e = at({});
    expect(d.fabTop).toBe(18);
    expect(d.top).not.toBe(e.top);
  });
});

describe('empty fields draw what they drew before', () => {
  for (const id of IDS)
    for (const mode of ['light', 'dark'] as const)
      for (const interaction of ['none', 'hovered', 'pressed'])
        it(`${id} ${mode} ${interaction}`, () => {
          expectSameAsBefore(id, { ...BASE[id], interaction }, mode);
        });
  it('bottom-app-bar without actions or FAB', () => {
    expectSameAsBefore('bottom-app-bar', {});
  });
});

describe('swipe-to-dismiss has no visual field left', () => {
  it('validate_library reports no field only in the code', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    const left = report.warnings.filter(
      (w) =>
        w.code === 'library.fieldOnlyInCode' && w.params?.typeId === 'swipe-to-dismiss',
    );
    expect(left).toEqual([]);
  }, 60000);
});

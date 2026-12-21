// Material 3 stage with interaction states (#869), phase ME5 (#917): the `interaction` field of `tabs`,
// `navigation-bar`, `short-navigation-bar`, `navigation-rail` and `navigation-drawer`, following the
// `button` pattern (ME1, `material3Estados.test.ts`). Reference: Compose `material3` 1.4.0, commit 5113b82a….
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { drawIn, files, typeOf, plainTokens } from '../support/material3Library';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  type Project,
} from '../../src/model';
import { catalog as projectCatalog, spec } from '../support/material3Adoption';
import { emptyProject } from './fixtures';

const catalog = buildCatalog(files);
type Values = Record<string, unknown>;
type Mode = 'light' | 'dark';
const MODES: Mode[] = ['light', 'dark'];
const tokenValues = plainTokens as Record<
  string,
  { light: string; dark: string } | number
>;
const hex = (token: string, mode: Mode): string => {
  const v = tokenValues[token];
  return typeof v === 'object' ? v[mode].toLowerCase() : '';
};
const OPACITY: Record<string, number> = { hovered: 0.08, focused: 0.1, pressed: 0.1 };
const STATES = ['hovered', 'focused', 'pressed'];
const EXAMPLES = { hovered: 'Hovered', focused: 'Focused', pressed: 'Pressed' };

function entryOf(id: string) {
  const entry = findEntry(catalog, id);
  if (entry === undefined) throw new Error(`entry ${id} missing`);
  return entry;
}
const draw = (id: string, values: Values, mode: Mode) =>
  drawIn(catalog, entryOf(id), values as Record<string, string>, mode);

/** The nodes with a name, without descending into an invisible node (one style draws at a time). */
function visibleNamed(node: SceneNode, name: string, out: SceneNode[] = []): SceneNode[] {
  if (!node.visible) return out;
  if (node.name === name) out.push(node);
  if ('children' in node) node.children.forEach((c) => visibleNamed(c, name, out));
  return out;
}
const solid = (node: SceneNode | undefined): string | undefined => {
  const fills = node !== undefined && 'fills' in node ? node.fills : undefined;
  const paint = fills?.[0];
  return paint?.type === 'solid' ? paint.color.toLowerCase() : undefined;
};

const row = (label: string, icon: string, selected: boolean) => ({
  label,
  icon,
  selected: String(selected),
});
const items = [row('Home', 'home', true), row('Search', 'search', false)];
const unselected = [row('Home', 'home', false), row('Search', 'search', false)];

/** A4 of #5493: the item type of each navigation parent (the rail's depends on its style). */
const ITEM_TYPES: Record<string, (v: Values) => string> = {
  'navigation-bar': () => 'navigation-bar-item',
  'short-navigation-bar': () => 'short-navigation-bar-item',
  'navigation-rail': (v) =>
    v.style === 'rail' ? 'navigation-rail-item' : 'wide-navigation-rail-item',
  'navigation-drawer': () => 'navigation-drawer-item',
};
const isNavigation = (id: string): boolean => id in ITEM_TYPES;

/**
 * The drawn roots that hold the state layers. `tabs` draws its rows itself (`items` table); the navigation parents have
 * their destinations as child markings (`rows`, with the `kid` values of the item type), laid out as the store does and
 * drawn with what the content slot provides (`interaction`): the roots are the destinations'.
 */
function render(
  id: string,
  values: Values,
  rows: readonly Values[],
  kid: Values,
  mode: Mode,
): { roots: SceneNode[]; warnings: string[] } {
  if (!isNavigation(id)) {
    const d = draw(id, { ...values, items: rows }, mode);
    return { roots: [d.root], warnings: [...d.warnings] };
  }
  const size = entryOf(id).component!.size;
  let n = 0;
  const empty = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  const base = addContainer(empty, { id: 'I1', file: null, ...size } as never);
  const put = (
    p: Project,
    mid: string,
    typeId: string,
    v: Values,
    parent: string | null,
  ) =>
    addComponentMarking(
      p,
      projectCatalog,
      {
        markingId: mid,
        annotationId: `A_${mid}`,
        containerId: 'I1',
        parentId: parent,
        specId: spec.id,
        typeId,
        rect:
          parent === null
            ? { x: 0, y: 0, ...size }
            : { x: 0, y: 0, width: 40, height: 40 },
        values: v as never,
      },
      approximateMeasurer,
    );
  let p = put(base, 'P', id, values, null);
  const itemType = ITEM_TYPES[id]!(values);
  rows.forEach((r, i) => {
    p = put(p, `K${i}`, itemType, { ...r, ...kid }, 'P');
  });
  p = layoutAfterOperation(base, p, projectCatalog, approximateMeasurer).project;
  const drawings = createDrawingCache()(
    { ...p, drawingMode: { mode } },
    projectCatalog,
    approximateMeasurer,
    0,
  );
  const ids = ['P', ...rows.map((_, i) => `K${i}`)];
  return {
    roots: ids.map((k) => drawings.get(k)!.root),
    warnings: ids.flatMap((k) => drawings.get(k)!.warnings.map((w) => w.text)),
  };
}
const layersOf = (r: { roots: SceneNode[] }) =>
  r.roots.flatMap((root) => visibleNamed(root, 'state'));
const json = (r: { roots: SceneNode[] }): string => JSON.stringify(r.roots);

interface Variant {
  /** The values of the parent (or of `tabs`, with its own fields). */
  values: Values;
  /** The values every destination gets (the fields the item type owns). */
  kid?: Values;
}
interface Suite {
  id: string;
  variants: Variant[];
  /** Token of the layer color (the ripple's in Compose). */
  color: (v: Values) => string;
}

function suite({ id, variants, color }: Suite) {
  describe(`${id}: interaction field`, () => {
    const field = typeOf(id).fields.find((f) => f.key === 'interaction');
    const entry = entryOf(id);
    const combos = variants.flatMap((v) =>
      MODES.map((m) => [JSON.stringify({ ...v.values, ...v.kid }), v, m] as const),
    );
    const go = (v: Variant, interaction: string, rows: readonly Values[], mode: Mode) =>
      render(id, { ...v.values, interaction }, rows, v.kid ?? {}, mode);

    it('is an optional enum with the options of the tokens, default none, outside the code', () => {
      expect(field).toMatchObject({
        key: 'interaction',
        label: 'interaction',
        type: 'enum',
        default: 'none',
        options: ['none', ...STATES],
      });
      expect(field?.required).not.toBe(true);
      expect(JSON.stringify(typeOf(id).code ?? {})).not.toContain('"interaction"');
    });

    it('the description says it applies to the selected item and that the type has no disabled state', () => {
      expect(field?.description).toMatch(/selected/i);
      expect(field?.description).toMatch(/no enabled|no disabled state/i);
    });

    it.each(STATES)('has the example "%s" without warnings in both modes', (state) => {
      const example = entry.examples.find((e) => e.values?.interaction === state);
      expect(example, `example of ${state}`).toBeDefined();
      expect(example?.name).toBe(EXAMPLES[state as keyof typeof EXAMPLES]);
      for (const mode of MODES)
        expect(drawIn(catalog, entry, example?.values ?? {}, mode).warnings).toEqual([]);
    });

    it.each(combos)('%s (%s): each state draws without warnings', (_n, v, mode) => {
      for (const interaction of STATES)
        expect(go(v, interaction, items, mode).warnings).toEqual([]);
    });

    it.each(combos)(
      '%s (%s): the selected layer, in the content color and with the state opacity',
      (_n, v, mode) => {
        expect(layersOf(go(v, 'none', items, mode))).toEqual([]);
        for (const interaction of STATES) {
          const found = layersOf(go(v, interaction, items, mode));
          expect(found, interaction).toHaveLength(1);
          expect(solid(found[0]), interaction).toBe(hex(color(v.values), mode));
          expect(found[0]?.opacity, interaction).toBe(OPACITY[interaction]);
        }
        const base = json(go(v, 'none', items, mode));
        for (const interaction of STATES)
          expect(json(go(v, interaction, items, mode)), interaction).not.toBe(base);
      },
    );

    it.each(combos)('%s (%s): with no selected item nothing changes', (_n, v, mode) => {
      const base = json(go(v, 'none', unselected, mode));
      for (const interaction of STATES)
        expect(json(go(v, interaction, unselected, mode)), interaction).toBe(base);
    });
  });
}

/** The first node whose `children` branch contains the `state` and its content (icon). */
function drawOrder(node: SceneNode, out: string[] = []): string[] {
  if ('children' in node) {
    const names = node.children.filter((c) => c.visible).map((c) => c.name ?? c.type);
    if (names.includes('state')) out.push(names.join('>'));
    node.children.forEach((c) => drawOrder(c, out));
  }
  return out;
}

describe('the layer stays behind the content where Compose draws it behind (indicator ripple)', () => {
  const cases: [string, Values, Values][] = [
    ['navigation-bar', {}, {}],
    ['short-navigation-bar', { arrangement: 'EqualWeight' }, { iconPosition: 'Top' }],
    ['short-navigation-bar', { arrangement: 'Centered' }, { iconPosition: 'Start' }],
    ['navigation-rail', { style: 'rail' }, {}],
    ['navigation-rail', { style: 'wide', initialValue: 'Expanded' }, {}],
  ];
  it.each(cases)('%s: the state comes before the content', (id, values, kid) => {
    for (const mode of MODES) {
      const r = render(id, { ...values, interaction: 'pressed' }, items, kid, mode);
      const orders = r.roots.flatMap((root) => drawOrder(root));
      expect(orders, id).toHaveLength(1);
      expect(orders[0]?.startsWith('state>'), orders[0]).toBe(true);
    }
  });
});

describe('the catalog shows the state in the preview (the table comes from the preview)', () => {
  it('tabs: previewValues + interaction draws the layer', () => {
    const entry = entryOf('tabs');
    for (const mode of MODES) {
      const values = { ...(entry.previewValues ?? {}), interaction: 'pressed' };
      expect(layersOf({ roots: [draw('tabs', values, mode).root] }), 'tabs').toHaveLength(
        1,
      );
    }
  });

  // The destinations are child markings: the preview of each item type is the selected one, and the parent's
  // `interaction` reaches it through the content slot.
  it.each(Object.keys(ITEM_TYPES))(
    '%s: the preview of its item type + the parent interaction draws the layer',
    (id) => {
      const parent = entryOf(id);
      const values = { ...(parent.previewValues ?? {}), interaction: 'pressed' };
      const itemType = ITEM_TYPES[id]!(values);
      const preview = (entryOf(itemType).previewValues ?? {}) as Values;
      expect(preview.selected, itemType).toBe('true');
      for (const mode of MODES) {
        const rows = [preview, { ...preview, selected: 'false' }];
        expect(layersOf(render(id, values, rows, {}, mode)), id).toHaveLength(1);
      }
    },
  );
});

describe('tabs (PrimaryNavigationTabTokens.kt, SecondaryNavigationTabTokens.kt)', () => {
  const tabStyle = (style: string, iconPosition: string): Variant => ({
    values: { style, iconPosition },
  });
  suite({
    id: 'tabs',
    variants: [
      tabStyle('primary', 'top'),
      tabStyle('secondary', 'leading'),
      tabStyle('primary-scrollable', 'leading'),
      tabStyle('secondary-scrollable', 'top'),
    ],
    color: (v) => (String(v.style).startsWith('secondary') ? 'on-surface' : 'primary'),
  });
});

describe('navigation-bar (NavigationBarTokens.kt)', () => {
  suite({
    id: 'navigation-bar',
    variants: [
      { values: {}, kid: { alwaysShowLabel: 'true' } },
      { values: {}, kid: { alwaysShowLabel: 'false' } },
    ],
    color: () => 'on-surface',
  });

  it('the layer has the size of the indicator, 56 × 32', () => {
    for (const mode of MODES) {
      const [layer] = layersOf(
        render('navigation-bar', { interaction: 'pressed' }, items, {}, mode),
      );
      expect([layer?.width, layer?.height]).toEqual([56, 32]);
    }
  });
});

describe('short-navigation-bar (NavigationBarVerticalItemTokens.kt)', () => {
  suite({
    id: 'short-navigation-bar',
    variants: [
      { values: { arrangement: 'EqualWeight' }, kid: { iconPosition: 'Top' } },
      { values: { arrangement: 'Centered' }, kid: { iconPosition: 'Start' } },
    ],
    color: () => 'on-surface',
  });
});

describe('navigation-rail (NavigationRailCollapsedTokens.kt)', () => {
  suite({
    id: 'navigation-rail',
    variants: [
      { values: { style: 'rail' }, kid: { alwaysShowLabel: 'true' } },
      { values: { style: 'wide', initialValue: 'Collapsed' } },
      { values: { style: 'wide', initialValue: 'Expanded' } },
      { values: { style: 'modal-wide', initialValue: 'Expanded' } },
    ],
    color: () => 'on-surface',
  });
});

describe('navigation-drawer (NavigationDrawerTokens.kt)', () => {
  suite({
    id: 'navigation-drawer',
    variants: [
      { values: { style: 'modal', headline: 'Mapping' } },
      { values: { style: 'permanent' } },
    ],
    color: () => 'on-secondary-container',
  });

  it('the layer covers the 56 item and takes the full radius', () => {
    for (const mode of MODES) {
      const [layer] = layersOf(
        render(
          'navigation-drawer',
          { style: 'modal', interaction: 'focused' },
          items,
          {},
          mode,
        ),
      );
      expect(layer?.height).toBe(56);
      expect(layer).toMatchObject({ cornerRadius: tokenValues['corner-full'] });
    }
  });
});

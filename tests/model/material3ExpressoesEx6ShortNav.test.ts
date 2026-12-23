// EX6 of the "expressions that compute in format 4" stage (#897): the margin of the `Centered` arrangement of the
// short-navigation-bar comes from the width of the instance and the number of items (`$size` and `$rows`), like
// Compose's `calculateCenteredContentHorizontalPadding` (20%, 15%, 10% and 5% of the width with 3, 4, 5
// and 6 items), and no longer from the fixed 10% of before; and the item grows up to `width / items` when its
// content is wider than the slice, with the margin shrinking by half of what grew
// (`CenteredContentMeasurePolicy`). The rest of the drawing stays like the scenes from before the stage
// (tests/fixtures/material3-ex6-v1.json) within ≤ 0.5 px per node.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  type ComponentDrawing,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import type { SceneNode } from '../../src/model/components/scene';
import { text, typeOf } from '../support/material3Library';
import { catalog, spec } from '../support/material3Adoption';
import {
  missingNodesIn,
  oldScenes,
  type OldNode,
  type Mode,
  type Values,
} from '../support/material3Ex6Fixture';
import { emptyProject } from './fixtures';

// A4 of #5493: each destination is a child marking (`short-navigation-bar-item`) of the bar. The bar and its items
// are drawn as a project (the layout puts each item at its width / items slice), and the checks read the item
// rectangles and the item drawings. The item rectangles are whole numbers (the layout rounds them), so the
// positions are compared within 1 px.
// pt-BR kept: node names of libraries/material3-compose and of tests/fixtures/material3-ex6-v1.json are Portuguese data
/** The recorded scenes of the frozen fixture hold Compose icon names (`Home`); the icon field now takes set names (`home`). */
const snake = (name: string) => name.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();
const ICONS = [
  'home',
  'search',
  'person',
  'menu',
  'settings',
  'favorite',
  'info',
  'delete',
];
/** The rounding of the item rectangles by the layout. */
const TOL = 1;
/** The rounding of up to six items adds up inside a group: the scenes from before are matched within 1.5 px. */
const REGRESSION_TOL = 1.5;

interface ItemRow {
  label: string;
  icon: string;
  selected: string;
}
interface Bar {
  /** The bar's drawing. */
  readonly bar: ComponentDrawing;
  /** Each item, in order: its drawing and its rectangle (container pixels). */
  readonly items: readonly {
    readonly drawing: ComponentDrawing;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }[];
  readonly warnings: readonly unknown[];
}

/** Short labels (fit in any slice with the icon above): no item grows. */
function items(n: number, label = (i: number) => `T${i + 1}`): ItemRow[] {
  return Array.from({ length: n }, (_, i) => ({
    label: label(i),
    icon: ICONS[i % ICONS.length]!,
    selected: i === 0 ? 'true' : 'false',
  }));
}

/**
 * Draws a bar of the given width and one `short-navigation-bar-item` child per row (the layout runs, as the app
 * does after each operation), in the given mode.
 */
function drawBar(
  list: readonly ItemRow[],
  width: number,
  barValues: Values = {},
  mode: Mode = 'light',
  itemValues: Values = {},
): Bar {
  let n = 0;
  let p: Project = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: null, width, height: 64 } as never);
  p = { ...p, drawingMode: { mode } } as Project;
  const before = p;
  const put = (
    id: string,
    typeId: string,
    rect: { x: number; y: number; width: number; height: number },
    extra: Partial<NewComponentArgs> = {},
  ) => {
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: null,
        specId: spec.id,
        typeId,
        rect,
        ...extra,
      },
      approximateMeasurer,
    );
  };
  put(
    'B',
    'short-navigation-bar',
    { x: 0, y: 0, width, height: 64 },
    { values: barValues as never },
  );
  list.forEach((row, i) =>
    put(
      `C${i}`,
      'short-navigation-bar-item',
      { x: 0, y: 0, width: 80, height: 64 },
      { parentId: 'B', values: { ...row, ...itemValues } as never },
    ),
  );
  p = layoutAfterOperation(before, p, catalog, approximateMeasurer).project;
  const drawings = createDrawingCache()(p, catalog, approximateMeasurer, 0);
  const bar = drawings.get('B')!;
  const kids = list.map((_, i) => {
    const marking = p.markings.find((m) => m.id === `C${i}`)!;
    return { drawing: drawings.get(`C${i}`)!, ...marking.rect };
  });
  return {
    bar,
    items: kids,
    warnings: [bar, ...kids.map((k) => k.drawing)].flatMap((d) => d.warnings),
  };
}

const visible = (d: { root: SceneNode }): SceneNode[] =>
  [...walk(d.root)].filter((n) => n.visible);
const rectOf = (d: { root: SceneNode }, n: SceneNode) => {
  const b = absoluteBoxes(d.root).get(n.id)!;
  return [b.x, b.y, b.width, b.height] as [number, number, number, number];
};
const near = (actual: number, expected: number, what: string) =>
  expect(
    Math.abs(actual - expected),
    `${what}: ${actual} vs ${expected}`,
  ).toBeLessThanOrEqual(TOL);

/** The margin of each side that Compose uses, as a fraction of the width (`ShortNavigationBar.kt` 436 to 511). */
const composePadding = (n: number) => (n > 6 ? 0 : (100 - 10 * (n + 3)) / 2 / 100);

/**
 * The group of destinations: each item is `slice` wide (the layout rounds a width, by at most 1 px), they follow
 * each other with no gap, the margins on both sides are equal, and each is `pad` (within the rounding of the group).
 */
function expectGroup(
  kids: Bar['items'],
  width: number,
  pad: number,
  slice: number,
  what: string,
) {
  const n = kids.length;
  kids.forEach((k, i) => {
    expect(k.width, `${what}: width of ${i}`).toBeGreaterThanOrEqual(slice - 1);
    expect(k.width, `${what}: width of ${i}`).toBeLessThanOrEqual(slice + 1);
    if (i > 0) near(k.x, kids[i - 1]!.x + kids[i - 1]!.width, `${what}: gap before ${i}`);
    expect(k.height, `${what}: height of ${i}`).toBe(64);
  });
  const left = kids[0]!.x;
  const right = width - (kids[n - 1]!.x + kids[n - 1]!.width);
  near(left, right, `${what}: the margins are symmetric`);
  expect(
    Math.abs(left - pad),
    `${what}: left margin ${left} vs ${pad}`,
  ).toBeLessThanOrEqual(n / 2 + 1);
}

describe('EX6 short-navigation-bar — the Centered margin by the number of items', () => {
  it('the margin is 20%, 15%, 10% and 5% of the width with 3, 4, 5 and 6 items', () => {
    const expected: [number, number][] = [
      [3, 0.2],
      [4, 0.15],
      [5, 0.1],
      [6, 0.05],
    ];
    for (const [n, fraction] of expected) {
      const { items: kids } = drawBar(items(n), 412, { arrangement: 'Centered' });
      expect(kids, `${n} items`).toHaveLength(n);
      // the margin is what is left on each side of the group of destinations
      expectGroup(
        kids,
        412,
        412 * fraction,
        (412 * (1 - 2 * fraction)) / n,
        `${n} items`,
      );
      expect(composePadding(n)).toBeCloseTo(fraction, 10);
    }
  });

  it('the margins are symmetric and the destinations fill the middle, in equal slices', () => {
    for (const n of [3, 4, 5, 6]) {
      const { items: kids } = drawBar(items(n), 412, { arrangement: 'Centered' });
      const pad = 412 * composePadding(n);
      expect(kids, `${n} items`).toHaveLength(n);
      expectGroup(kids, 412, pad, (412 - 2 * pad) / n, `${n} items`);
      const widths = new Set(kids.map((k) => k.width));
      expect(widths.size, `${n} items: equal slices`).toBe(1);
    }
  });

  it('the margin follows the width of the instance ($size), not the 412 of the initial size', () => {
    for (const width of [320, 600, 840]) {
      const { items: kids } = drawBar(items(4), width, { arrangement: 'Centered' });
      expectGroup(kids, width, width * 0.15, (width * 0.7) / 4, `${width}`);
    }
  });

  it('with 7 items or more the margin is 0, as in Compose (itemsCount > 6), and never goes negative', () => {
    for (const n of [7, 8]) {
      const { items: kids } = drawBar(items(n), 412, { arrangement: 'Centered' });
      expectGroup(kids, 412, 0, 412 / n, `${n} items`);
    }
  });

  it('with no items the bar stays empty, without warnings', () => {
    const d = drawBar([], 412, { arrangement: 'Centered' });
    expect(d.warnings).toEqual([]);
    expect(d.items).toEqual([]);
  });

  it('in EqualWeight there is no margin and the destinations split the whole width', () => {
    for (const n of [3, 4, 5, 6]) {
      const { items: kids } = drawBar(items(n), 412, { arrangement: 'EqualWeight' });
      expect(kids).toHaveLength(n);
      expectGroup(kids, 412, 0, 412 / n, `${n} items`);
    }
  });
});

describe('EX6 short-navigation-bar — the item grows up to width / items (CenteredContentMeasurePolicy)', () => {
  const NAMES = ['Home', 'Search', 'Profile'];
  const named3 = items(3, (i) => NAMES[i]!);
  const start = { iconPosition: 'Start' };

  it('icon beside, 3 items: the pill (60 + label) is wider than the 82.4 slice and the item grows up to it, without warnings', () => {
    const d = drawBar(named3, 412, { arrangement: 'Centered' }, 'light', start);
    expect(d.warnings).toEqual([]);
    const slice = (412 * 0.6) / 3;
    const pills = d.items.map((k) =>
      visible(k.drawing).find(
        (n) =>
          n.name === 'indicator' && n.type === 'frame' && rectOf(k.drawing, n)[3] === 40,
      )!,
    );
    expect(pills).toHaveLength(3);
    pills.forEach((pill, i) => {
      const width = rectOf(d.items[i]!.drawing, pill)[2];
      expect(width, `pill ${i}`).toBeGreaterThan(slice);
      near(d.items[i]!.width, width, `item ${i}`);
    });
    // the margin shrinks by half of what the items grew, on both sides
    const grown = d.items.reduce((sum, s) => sum + (s.width - slice), 0);
    const left = d.items[0]!.x;
    near(left, 412 * 0.2 - grown / 2, 'left margin');
    const last = d.items[2]!;
    near(412 - (last.x + last.width), left, 'right margin');
  });

  it('the growth stops at width / items (82.4 → at most 137.3 with 3 items)', () => {
    const long = items(3, () => 'Advanced application settings');
    const d = drawBar(long, 412, { arrangement: 'Centered' }, 'light', start);
    for (const s of d.items) near(s.width, 412 / 3, 'item width');
    near(d.items[0]!.x, 0, 'left margin');
    near(412 - (d.items[2]!.x + d.items[2]!.width), 0, 'right margin');
  });

  it('in EqualWeight the item never goes past the slice, whatever the label', () => {
    const long = items(3, () => 'Advanced application settings');
    const d = drawBar(long, 412, { arrangement: 'EqualWeight' }, 'light', start);
    for (const s of d.items) near(s.width, 412 / 3, 'item width');
  });
});

// ---------------------------------------------------------------------------------------------
// Regression: the scenes from before, within ≤ 1.5 px per node (the item rectangles are rounded)
// ---------------------------------------------------------------------------------------------

/** `Centered` with n ≠ 5: the margin changed on purpose (10% → Compose's). */
const centeredChanged = (values: Values): boolean =>
  values['arrangement'] === 'Centered' && (values['items'] as unknown[]).length !== 5;

/**
 * `EqualWeight` with the icon beside and 4 or more items: the pill (up to 110) is wider than the slice
 * (412 / n), and before it stuck out of it; now a hug frame is cut to the space it gets (C1), so the
 * pill stops at the slice.
 */
const pillCut = (values: Values): boolean =>
  values['arrangement'] === 'EqualWeight' &&
  values['iconPosition'] === 'Start' &&
  (values['items'] as unknown[]).length >= 4;

/**
 * `Centered` with 5 items and the icon beside: the pill (up to 110) is wider than the 65.9 slice, and
 * before the item stayed in the slice, with the pill sticking out of it; now it grows up to `width / items`
 * (82.4), as in Compose. It is the only difference outside the margins.
 */
const centeredGrows = (values: Values): boolean =>
  values['arrangement'] === 'Centered' &&
  values['iconPosition'] === 'Start' &&
  (values['items'] as unknown[]).length === 5;

/**
 * Draws a recorded scene as a bar with one item child per row, and returns the old nodes of the scene that the
 * drawing (the bar and its items, in container pixels) lacks. The old `margem` and `destinos` wrappers are skipped:
 * the margin and the group are now the position of the items themselves, which the nodes of each item check.
 */
function missingIn(
  s: { values: Values; mode: Mode },
  nodes: readonly OldNode[],
  tol = REGRESSION_TOL,
): string[] {
  const rows = (
    s.values['items'] as { label: string; icon: string; selected: string }[]
  ).map((r) => ({ ...r, icon: snake(r.icon) }));
  const barValues: Values = {
    arrangement: s.values['arrangement'],
    ...(s.values['interaction'] === undefined
      ? {}
      : { interaction: s.values['interaction'] }),
  } as Values;
  const d = drawBar(rows, 412, barValues, s.mode, {
    iconPosition: s.values['iconPosition'],
  } as Values);
  // C4 (#5571): beside the icon the label box is 24 inside the 8 of padding of the pill (it wraps and the pill
  // grows), centered where the 40 box was. pt-BR kept: the node name is data of the recorded scenes.
  const now =
    s.values['iconPosition'] === 'Start'
      ? nodes.map((o) =>
          o.t === 'text' && o.n === 'rótulo'
            ? { ...o, r: [o.r[0]!, o.r[1]! + 8, o.r[2]!, 24] }
            : o,
        )
      : nodes;
  return missingNodesIn([d.bar, ...d.items.map((k) => k.drawing)], now, {
    component: 'short-navigation-bar',
    tol,
    rename: { destino: 'short navigation bar item' },
    skip: (o) => o.n === 'margem' || o.n === 'destinos',
  });
}

describe('EX6 short-navigation-bar — regression against the scenes from before', () => {
  it('the 6 examples (light and dark): all equal, except the Centered with 3 items', () => {
    const scenes = oldScenes('short-navigation-bar-');
    expect(scenes).toHaveLength(12);
    let compared = 0;
    for (const s of scenes) {
      if (centeredChanged(s.values)) continue;
      expect(missingIn(s, s.nodes), s.key).toEqual([]);
      compared++;
    }
    // ex1 and ex2 (Centered, 3 items) leave, in both modes
    expect(compared).toBe(8);
  });

  it('3 to 6 items, EqualWeight and Centered with 5 items: all equal (except the icon beside with growth)', () => {
    const scenes = oldScenes('snb-');
    expect(scenes).toHaveLength(32);
    let compared = 0;
    for (const s of scenes) {
      if (centeredChanged(s.values) || centeredGrows(s.values) || pillCut(s.values))
        continue;
      expect(missingIn(s, s.nodes), s.key).toEqual([]);
      compared++;
    }
    // 32 scenes minus the Centered with 3, 4 and 6 items (12), the Centered with 5 and the icon beside (2)
    // and the cut pill of EqualWeight with the icon beside and 4 or more items (6)
    expect(compared).toBe(12);
  });

  it('in the scenes that changed (Centered with 3, 4 and 6 items with the icon above), the one from before shifted to the new margin', () => {
    // with the icon above no item grows: all that changes is the margin and the slice
    const changed = oldScenes('snb-').filter(
      (o) => centeredChanged(o.values) && o.values['iconPosition'] === 'Top',
    );
    expect(changed).toHaveLength(6);
    const width = 412;
    for (const s of changed) {
      const n = (s.values['items'] as unknown[]).length;
      const oldPad = width * 0.1;
      const newPad = width * composePadding(n);
      const oldSlice = (width - 2 * oldPad) / n;
      const newSlice = (width - 2 * newPad) / n;
      const remapped = s.nodes.map((o): OldNode => {
        const [x, y, w, h] = o.r as [number, number, number, number];
        if (o.n === 'short navigation bar') return o;
        if (o.n === 'margem')
          return { ...o, r: [x === 0 ? 0 : width - newPad, y, newPad, h] };
        if (o.n === 'destinos') return { ...o, r: [newPad, y, width - 2 * newPad, h] };
        // the rest is inside a slice, centered in it: the center follows the new slice
        const slot = Math.min(n - 1, Math.floor((x + w / 2 - oldPad) / oldSlice));
        if (o.n === 'destino')
          return { ...o, r: [newPad + slot * newSlice, y, newSlice, h] };
        const shift =
          newPad +
          slot * newSlice +
          newSlice / 2 -
          (oldPad + slot * oldSlice + oldSlice / 2);
        return { ...o, r: [x + shift, y, w, h] };
      });
      // the rounding of each item's width adds up along the group: half a pixel per item on top of the 1.5
      expect(missingIn(s, remapped, REGRESSION_TOL + n / 2), s.key).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Without tables
// ---------------------------------------------------------------------------------------------

/**
 * Each `$switch` with more than 12 cases (the icon name one no longer exists: the icon fields read the field directly) and each `$eq` over a `number` field of the type.
 */
/**
 * The one table over 12 cases that is allowed: the 36 color roles of `containerColor` (F4 of #5492), a field's options
 * mapped to their tokens. It has to be exactly that: the `containerColor` switch, 36 cases, each one a plain `$token`.
 */
function isColorRoleTable(
  obj: Record<string, unknown>,
  cases: Record<string, unknown>,
): boolean {
  const values = Object.values(cases);
  return (
    obj['$switch'] === 'containerColor' &&
    values.length === 36 &&
    values.every((v) => {
      const keys = typeof v === 'object' && v !== null ? Object.keys(v) : [];
      return keys.length === 1 && keys[0] === '$token';
    })
  );
}

/** The offenders of one component tree (`root`): `numberFields` are the type's number fields. */
function scanOffenders(root: unknown, numberFields: ReadonlySet<string>, name: string) {
  const found: string[] = [];
  const visit = (value: unknown, path: string): void => {
    if (Array.isArray(value)) return value.forEach((v, i) => visit(v, `${path}[${i}]`));
    if (typeof value !== 'object' || value === null) return;
    const obj = value as Record<string, unknown>;
    const cases = obj['cases'];
    if ('$switch' in obj && typeof cases === 'object' && cases !== null) {
      const count = Object.keys(cases).length;
      if (count > 12 && !isColorRoleTable(obj, cases as Record<string, unknown>))
        found.push(`${path}: $switch of ${count} cases`);
    }
    const eq = obj['$eq'];
    if (Array.isArray(eq) && typeof eq[0] === 'string' && numberFields.has(eq[0]))
      found.push(`${path}: $eq over the number field ${eq[0]}`);
    for (const [k, v] of Object.entries(obj)) visit(v, `${path}.${k}`);
  };
  visit(root, name);
  return found;
}

function offenders(id: 'short-navigation-bar' | 'short-navigation-bar-item') {
  const numberFields = new Set(
    typeOf(id)
      .fields.filter((f) => f.type === 'number')
      .map((f) => f.key),
  );
  return scanOffenders(JSON.parse(text(`components/${id}.json`)), numberFields, id);
}

describe('EX6 short-navigation-bar — without enumerated tables', () => {
  it('there is no $switch with more than 12 cases nor $eq over a number field', () => {
    expect(offenders('short-navigation-bar')).toEqual([]);
    expect(offenders('short-navigation-bar-item')).toEqual([]);
  });

  it('a stray $switch of more than 12 cases on containerColor is caught; the 36-role token table is not', () => {
    const table = (n: number, value: unknown) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${i}`, value]));
    const none = new Set<string>();
    expect(
      scanOffenders(
        { $switch: 'containerColor', cases: table(36, { $token: 'primary' }) },
        none,
        'ok',
      ),
    ).toEqual([]);
    expect(
      scanOffenders({ $switch: 'containerColor', cases: table(20, 4) }, none, 'x'),
    ).toEqual(['x: $switch of 20 cases']);
    expect(
      scanOffenders(
        { $switch: 'containerColor', cases: table(36, { $token: 'a', x: 1 }) },
        none,
        'y',
      ),
    ).toEqual(['y: $switch of 36 cases']);
    expect(
      scanOffenders(
        { $switch: 'containerColor', cases: table(37, { $token: 'a' }) },
        none,
        'z',
      ),
    ).toEqual(['z: $switch of 37 cases']);
  });

  it('the destination slice is a computation from the bar width and the sibling count, with no list of cases', () => {
    // A4 of #5493: the slice is the minWidth/maxWidth of each item, from what the bar's slot provides
    const component = JSON.parse(text('components/short-navigation-bar-item.json')) as {
      template: Record<string, unknown>;
    };
    for (const key of ['minWidth', 'maxWidth']) {
      const json = JSON.stringify(component.template[key]);
      expect(json, key).toContain('"$slot.width"');
      expect(json, key).toContain('"$sibling.count"');
      expect(json, key).not.toContain('$switch');
    }
    expect(JSON.stringify(component.template['minWidth'])).toContain('0.05');
  });
});

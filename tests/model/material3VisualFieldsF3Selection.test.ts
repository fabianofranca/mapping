// Stage #5492, phase F3 (decision 45), selection group: the visual fields of Material 3's icon-button,
// icon-toggle-button, switch, checkbox, slider and segmented-button change the drawing the way Compose's do when filled,
// and an empty field draws exactly what the component drew before (compared with the component file at HEAD).
import { describe, expect, it } from 'vitest';
import { gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { resolveTokens } from '../../src/model/components/tokens';
import { drawComposed } from '../support/material3Composed';
import { drawIn, files, solid, ROOT } from '../support/material3Library';

type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;
const MODES: readonly Mode[] = ['light', 'dark'];

const catalog = buildCatalog(files);
const entryOf = (id: string, cat = catalog) => {
  const entry = findEntry(cat, id);
  if (entry === undefined || entry.component === null) throw new Error(`missing ${id}`);
  return entry;
};
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entryOf(id), values as never, mode);

/** The same library with the given component files as they were at HEAD (before this phase). */
function headCatalog(ids: string[]) {
  const old = new Map<string, string>();
  for (const id of ids) {
    const path = `libraries/material3-compose/components/${id}.json`;
    old.set(`components/${id}.json`, gitShowAtHead(path, ROOT));
  }
  return buildCatalog(
    files.map((f) => (old.has(f.path) ? { ...f, text: old.get(f.path) } : f)),
  );
}
const oldCatalog = headCatalog([
  'icon-button',
  'icon-toggle-button',
  'switch',
  'checkbox',
  'slider',
]);
const drawOld = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(oldCatalog, entryOf(id, oldCatalog), values as never, mode);
/** What an empty field must keep: the scene is the one drawn at HEAD. */
const sameAsBefore = (id: string, values: Values, mode: Mode = 'light') =>
  expect(draw(id, values, mode).root).toEqual(drawOld(id, values, mode).root);

const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const roleColor = (role: string, mode: Mode = 'light') =>
  tokens(mode)[kebab(role)] as string;

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (root: SceneNode, name: string) => all(root).filter((n) => n.name === name);
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills ?? []);
const strokeOf = (n: SceneNode) =>
  (n as unknown as { stroke?: { paints: { color: string }[]; width: number } }).stroke;
/** The color of an icon node: the fill of its drawn path. */
const iconColor = (n: SceneNode) => fillOf(all(n).find((c) => c.type === 'path')!);

// ---------------------------------------------------------------------------------------------------------------
describe.each(['icon-button', 'icon-toggle-button'])('%s', (id) => {
  const base: Values = id === 'icon-toggle-button' ? { checked: 'false' } : {};
  /** The composable of an old `style`: IconButton, FilledIconButton, FilledTonalIconButton, OutlinedIconButton. */
  const composableOf = (style: string): string => {
    const prefix = {
      standard: '',
      filled: 'Filled',
      tonal: 'FilledTonal',
      outlined: 'Outlined',
    }[style];
    return `${prefix}${id === 'icon-toggle-button' ? 'IconToggleButton' : 'IconButton'}`;
  };
  const cases: [string, string][] = [
    ['none', 'corner-none'],
    ['extraSmall', 'corner-extra-small'],
    ['small', 'corner-small'],
    ['medium', 'corner-medium'],
    ['large', 'corner-large'],
    ['extraLarge', 'corner-extra-large'],
  ];
  const cornerNodes = (root: SceneNode) =>
    all(root).filter((n) => /^(container|outline|state)$/.test(n.name));

  for (const [shape, token] of cases) {
    it(`shape ${shape} sets the corner of the container, outline and state layer to ${token}`, () => {
      const expected = Number(tokens()[token]);
      const { root } = draw(id, {
        ...base,
        composable: composableOf('outlined'),
        interaction: 'focused',
        shape,
      });
      const nodes = cornerNodes(root);
      expect(nodes.map((n) => n.name).sort()).toEqual(['container', 'outline', 'state']);
      for (const n of nodes) expect(radius(n), n.name).toBe(expected);
    });
  }
  it('shape empty keeps the full corner', () => {
    const expected = Number(tokens()['corner-full']);
    const { root } = draw(id, {
      ...base,
      composable: composableOf('outlined'),
      interaction: 'focused',
    });
    for (const n of cornerNodes(root)) expect(radius(n), n.name).toBe(expected);
  });

  it.each([1, 3, 0.5])('width %s is the outlined border width', (width) => {
    const { root } = draw(id, {
      ...base,
      composable: composableOf('outlined'),
      borderWidth: width,
    });
    expect(strokeOf(named(root, 'outline')[0]!)!.width).toBe(width);
  });
  it('width empty keeps the 1 dp border', () => {
    const { root } = draw(id, { ...base, composable: composableOf('outlined') });
    expect(strokeOf(named(root, 'outline')[0]!)!.width).toBe(1);
  });
  it.each(MODES)(
    'color sets the outlined border color (%s), enabled and disabled',
    (mode) => {
      for (const enabled of ['true', 'false']) {
        const { root } = draw(
          id,
          {
            ...base,
            composable: composableOf('outlined'),
            enabled,
            borderColor: 'error',
          },
          mode,
        );
        expect(strokeOf(named(root, 'outline')[0]!)!.paints[0]!.color).toBe(
          roleColor('error', mode),
        );
      }
    },
  );
  it('color empty keeps the on-surface border', () => {
    const { root } = draw(id, { ...base, composable: composableOf('outlined') });
    expect(strokeOf(named(root, 'outline')[0]!)!.paints[0]!.color).toBe(
      tokens()['on-surface'],
    );
  });
  it.each(['standard', 'filled', 'tonal'])(
    'width and color apply only to the outlined style (%s draws as before)',
    (style) => {
      const plain = draw(id, { ...base, composable: composableOf(style) });
      expect(
        draw(id, {
          ...base,
          composable: composableOf(style),
          borderWidth: 4,
          borderColor: 'error',
        }).root,
      ).toEqual(plain.root);
    },
  );
  it('outlined with a filled width and color: the toggle outline is only drawn unchecked', () => {
    if (id !== 'icon-toggle-button') return;
    const { root } = draw(id, {
      composable: composableOf('outlined'),
      checked: 'true',
      borderWidth: 4,
      borderColor: 'error',
    });
    expect(named(root, 'outline')).toHaveLength(0);
  });

  const matrix: Values[] = [];
  for (const style of ['standard', 'filled', 'tonal', 'outlined'])
    for (const enabled of ['true', 'false'])
      for (const interaction of ['none', 'hovered', 'focused', 'pressed'])
        for (const checked of id === 'icon-toggle-button' ? ['true', 'false'] : ['false'])
          matrix.push({
            ...base,
            composable: composableOf(style),
            enabled,
            interaction,
            checked,
          });
  it.each(MODES)('empty fields draw exactly what it drew before (%s)', (mode) => {
    for (const v of matrix) sameAsBefore(id, v, mode);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('switch icon colors', () => {
  const base: Values = { thumbContent: 'true' };
  /** The visible icons of the thumb: [name, color, opacity]. */
  const icons = (values: Values, mode: Mode = 'light') =>
    all(draw('switch', { ...base, ...values }, mode).root)
      .filter((n) => n.type === 'group' && (n.name === 'check' || n.name === 'close'))
      .map((n) => ({ name: n.name, color: iconColor(n), opacity: n.opacity }));

  const states: [string, Values, string][] = [
    ['checkedIconColor', { checked: 'true', enabled: 'true' }, 'check'],
    ['uncheckedIconColor', { checked: 'false', enabled: 'true' }, 'close'],
    ['disabledCheckedIconColor', { checked: 'true', enabled: 'false' }, 'check'],
    ['disabledUncheckedIconColor', { checked: 'false', enabled: 'false' }, 'close'],
  ];
  for (const [field, state, icon] of states) {
    it.each(MODES)(`${field} colors the thumb icon in its state only (%s)`, (mode) => {
      const drawn = icons({ ...state, [field]: 'tertiary' }, mode);
      expect(drawn.length).toBeGreaterThanOrEqual(1);
      for (const i of drawn) {
        expect(i.name).toBe(icon);
        expect(i.color).toBe(roleColor('tertiary', mode));
        expect(i.opacity).toBe(1);
      }
      // another state is untouched
      for (const [other, otherState] of states) {
        if (other === field) continue;
        expect(
          draw('switch', { ...base, ...otherState, [field]: 'tertiary' }, mode).root,
        ).toEqual(draw('switch', { ...base, ...otherState }, mode).root);
      }
    });
  }
  it.each(MODES)('empty keeps the token icon colors (%s)', (mode) => {
    const t = tokens(mode);
    expect(icons({ checked: 'true' }, mode)[0]!.color).toBe(t['on-primary-container']);
    expect(icons({ checked: 'false' }, mode)[0]!.color).toBe(
      t['surface-container-highest'],
    );
    for (const checked of ['true', 'false'])
      for (const enabled of ['true', 'false'])
        for (const thumbIcon of ['true', 'false'])
          for (const interaction of ['none', 'pressed', 'focused'])
            sameAsBefore(
              'switch',
              { checked, enabled, thumbContent: thumbIcon, interaction },
              mode,
            );
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('checkbox colors', () => {
  const draws = (values: Values, mode: Mode = 'light') =>
    draw('checkbox', values, mode).root;
  const box = (values: Values, mode: Mode = 'light') =>
    named(draws(values, mode), 'box')[0]!;
  const boxStroke = (values: Values, mode: Mode = 'light') =>
    strokeOf(box(values, mode))?.paints[0]?.color;

  it.each(MODES)('checkedColor fills the box checked and indeterminate (%s)', (mode) => {
    for (const state of ['checked', 'indeterminate'])
      expect(fillOf(box({ state, checkedColor: 'tertiary' }, mode))).toBe(
        roleColor('tertiary', mode),
      );
    expect(
      fillOf(box({ state: 'unchecked', checkedColor: 'tertiary' }, mode)),
    ).toBeUndefined();
  });
  it.each(MODES)(
    'uncheckedColor is the outline of the unchecked box, with any interaction (%s)',
    (mode) => {
      for (const interaction of ['none', 'hovered', 'focused', 'pressed'])
        expect(
          boxStroke({ state: 'unchecked', interaction, uncheckedColor: 'error' }, mode),
        ).toBe(roleColor('error', mode));
      // checked: the box is filled, so the outline color is not drawn
      expect(
        boxStroke({ state: 'checked', uncheckedColor: 'error' }, mode),
      ).toBeUndefined();
    },
  );
  it.each(MODES)('checkmarkColor strokes the check and the dash (%s)', (mode) => {
    const check = named(
      draws({ state: 'checked', checkmarkColor: 'error' }, mode),
      'check',
    )[0]!;
    expect(strokeOf(check)!.paints[0]!.color).toBe(roleColor('error', mode));
    const dash = named(
      draws({ state: 'indeterminate', checkmarkColor: 'error' }, mode),
      'dash',
    )[0]!;
    expect(strokeOf(dash)!.paints[0]!.color).toBe(roleColor('error', mode));
  });
  it.each(MODES)('disabled colors: checked, unchecked and indeterminate (%s)', (mode) => {
    const d = { enabled: 'false' };
    expect(
      fillOf(box({ ...d, state: 'checked', disabledCheckedColor: 'tertiary' }, mode)),
    ).toBe(roleColor('tertiary', mode));
    expect(
      boxStroke({ ...d, state: 'unchecked', disabledUncheckedColor: 'tertiary' }, mode),
    ).toBe(roleColor('tertiary', mode));
    expect(
      fillOf(
        box(
          { ...d, state: 'indeterminate', disabledIndeterminateColor: 'tertiary' },
          mode,
        ),
      ),
    ).toBe(roleColor('tertiary', mode));
    // the opacity rule of the disabled box stays
    expect(
      box({ ...d, state: 'checked', disabledCheckedColor: 'tertiary' }, mode).opacity,
    ).toBe(Number(tokens(mode)['state-disabled-content']));
  });
  it('each disabled field only touches its own state', () => {
    const d = { enabled: 'false' };
    for (const [field, other] of [
      ['disabledCheckedColor', 'indeterminate'],
      ['disabledCheckedColor', 'unchecked'],
      ['disabledIndeterminateColor', 'checked'],
      ['disabledUncheckedColor', 'checked'],
    ] as const)
      expect(draws({ ...d, state: other, [field]: 'tertiary' })).toEqual(
        draws({ ...d, state: other }),
      );
  });
  it('enabled colors do not leak into the disabled drawing', () => {
    const d = { enabled: 'false' };
    for (const state of ['checked', 'unchecked', 'indeterminate'])
      expect(
        draws({
          ...d,
          state,
          checkedColor: 'tertiary',
          uncheckedColor: 'error',
          checkmarkColor: 'error',
        }),
      ).toEqual(draws({ ...d, state, checkmarkColor: 'error' }));
  });
  it.each(MODES)('empty fields draw exactly what it drew before (%s)', (mode) => {
    for (const state of ['checked', 'unchecked', 'indeterminate'])
      for (const enabled of ['true', 'false'])
        for (const interaction of ['none', 'hovered', 'focused', 'pressed']) {
          const values = { state, enabled, interaction, label: 'Label' };
          // #5493: the checkbox hugs, so the label is as wide as its text: compared without the label's width
          const scene = (root: SceneNode) =>
            JSON.stringify(root, (key, v: unknown) =>
              key === 'width' && typeof v === 'number' && [152, 46.5].includes(v) ? 0 : v,
            );
          expect(scene(draw('checkbox', values, mode).root)).toBe(
            scene(drawOld('checkbox', values, mode).root),
          );
        }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('slider colors', () => {
  const FIELDS = [
    ['thumbColor', 'handle'],
    ['activeTrackColor', 'active track'],
    ['inactiveTrackColor', 'inactive track'],
    ['activeTickColor', 'tick'],
    ['inactiveTickColor', 'tick'],
  ] as const;
  const shapes: Values[] = [
    { composable: 'Slider', steps: 4, value: 0.5 },
    { composable: 'RangeSlider', steps: 4, valueStart: 0.25, valueEndInclusive: 0.75 },
    { composable: 'Slider', value: 0.5 },
    { composable: 'Slider', steps: 400, value: 0.5 },
    { composable: 'RangeSlider', steps: 400, valueStart: 0.25, valueEndInclusive: 0.75 },
  ];
  const drawn = (values: Values, mode: Mode = 'light') =>
    draw('slider', values, mode).root;
  /** The nodes (in order) of a name in both scenes, paired. */
  const pairs = (a: SceneNode, b: SceneNode, name: string) => {
    const x = named(a, name);
    const y = named(b, name);
    expect(y.length).toBe(x.length);
    return x.map((n, i) => [n, y[i]!] as const);
  };
  /** The nodes that changed color between the empty scene and the filled one. */
  const changed = (
    values: Values,
    field: string,
    name: string,
    mode: Mode,
    enabled: string,
  ) => {
    const empty = drawn({ ...values, enabled }, mode);
    const filled = drawn({ ...values, enabled, [field]: 'error' }, mode);
    const ps = pairs(empty, filled, name);
    return {
      changed: ps.filter(([a, b]) => fillOf(a) !== fillOf(b)),
      unchanged: ps.filter(([a, b]) => fillOf(a) === fillOf(b)),
    };
  };
  const tickName = (values: Values) => (values.steps === 400 ? 'step strip' : 'tick');

  for (const mode of MODES) {
    for (const values of shapes) {
      const label = `${String(values.type)} steps=${String(values.steps)} (${mode})`;
      it(`thumbColor, activeTrackColor and inactiveTrackColor color every thumb and track, ${label}`, () => {
        for (const [field, name] of FIELDS.slice(0, 3)) {
          const { root } = { root: drawn({ ...values, [field]: 'error' }, mode) };
          const nodes = named(root, name);
          expect(nodes.length).toBeGreaterThan(0);
          for (const n of nodes)
            expect(fillOf(n), `${field} ${name}`).toBe(roleColor('error', mode));
        }
      });
      it(`activeTickColor and inactiveTickColor color only their ticks, ${label}`, () => {
        if (values.steps === undefined) return; // continuous: no ticks
        const name = tickName(values);
        const a = changed(values, 'activeTickColor', name, mode, 'true');
        const i = changed(values, 'inactiveTickColor', name, mode, 'true');
        expect(a.changed.length).toBeGreaterThan(0);
        expect(i.changed.length).toBeGreaterThan(0);
        for (const [, f] of [...a.changed, ...i.changed])
          expect(fillOf(f)).toBe(roleColor('error', mode));
        // the two sets are different ticks
        const ids = new Set(a.changed.map(([n]) => n.id));
        for (const [n] of i.changed) expect(ids.has(n.id)).toBe(false);
        // a tick on the active track is the light one of before (secondary-container), on the inactive track it is primary
        for (const [n] of a.changed)
          expect(fillOf(n)).toBe(tokens(mode)['secondary-container']);
        for (const [n] of i.changed) expect(fillOf(n)).toBe(tokens(mode)['primary']);
      });
      it(`the disabled fields color the same nodes when disabled, and the enabled ones do not, ${label}`, () => {
        const off = { ...values, enabled: 'false' };
        for (const [field, name] of FIELDS) {
          if (/Tick/.test(field) && values.steps === undefined) continue; // continuous: no ticks
          const dis = `disabled${field[0]!.toUpperCase()}${field.slice(1)}`;
          const nodeName = /Tick/.test(field) ? tickName(values) : name;
          const withDisabled = changed(values, dis, nodeName, mode, 'false');
          expect(withDisabled.changed.length, dis).toBeGreaterThan(0);
          for (const [, f] of withDisabled.changed)
            expect(fillOf(f)).toBe(roleColor('error', mode));
          // an enabled field does not touch the disabled drawing
          expect(drawn({ ...off, [field]: 'error' }, mode)).toEqual(drawn(off, mode));
          // and a disabled field does not touch the enabled one
          expect(drawn({ ...values, [dis]: 'error' }, mode)).toEqual(drawn(values, mode));
        }
      });
      it(`empty fields draw exactly what it drew before, ${label}`, () => {
        for (const enabled of ['true', 'false'])
          for (const interaction of ['none', 'pressed'])
            sameAsBefore('slider', { ...values, enabled, interaction }, mode);
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
describe('segmented-button space', () => {
  const options = [
    { label: 'Day', icon: null, selected: 'false' },
    { label: 'Week', icon: null, selected: 'true' },
    { label: 'Month', icon: null, selected: 'false' },
  ];
  // The segments are child markings: their places are the layout's, in whole pixels.
  const rowOf = (values: Values) =>
    drawComposed('segmented-button', { options, ...values });
  const segments = (values: Values) =>
    rowOf(values).kids.map((n) => ({ x: n.transform[4], width: n.width }));
  it.each([0, 1, 4, 8])(
    'space %s overlaps consecutive segments by that many dp',
    (space) => {
      const s = segments({ space });
      expect(s).toHaveLength(3);
      expect(s[0]!.x).toBeCloseTo(0, 6);
      for (let k = 0; k < 2; k++)
        expect(
          Math.abs(s[k + 1]!.x - s[k]!.x - (s[k]!.width - space)),
        ).toBeLessThanOrEqual(1);
    },
  );
  it('empty overlaps by 1, the border width', () => {
    expect(segments({})).toEqual(segments({ space: 1 }));
  });
  it('selection draws the same in single and multi (it is code only)', () => {
    expect(rowOf({ composable: 'MultiChoiceSegmentedButtonRow' }).root).toEqual(
      rowOf({ composable: 'SingleChoiceSegmentedButtonRow' }).root,
    );
  });
});

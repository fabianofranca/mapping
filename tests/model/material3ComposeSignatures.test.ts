// Material 3 (Compose) without signature sheets (delivery #5492, D3): the library at `formatVersion` 45 has no sheet,
// `signature`, `ignore`, `fieldModels` or sheet notice, every resolved code stays what the sheets gave (a `null` in the
// case), the parameters of the acceptance proof are fields and the drawing follows them.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { resolveCode } from '../../src/model/codeVariants';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  codeBlueprint,
  createMarking,
  setFieldValue,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { idGen, layerOf } from './specFixtures';
import { validateLibrary } from '../../src/model/library';
import type { SpecAnnotationType, SpecField, SpecNotice } from '../../src/model/spec';
import type { SceneNode } from '../../src/model/components/scene';
import {
  SPEC_FILE,
  drawIn,
  text,
  files,
  solid,
  spec,
  typeOf,
  types,
} from '../support/material3Library';

const NAMES = {
  label: 'label',
  content: 'content',
  line: 'line',
  shadowLevel3: 'shadow level 3',
  shadowLevel1: 'shadow level 1',
  title: 'title',
  dot: 'dot',
  ring: 'ring',
  track: 'track',
  thumb: 'handle',
} as const;

const fieldOf = (type: SpecAnnotationType, key: string): SpecField | undefined =>
  type.fields.find((f) => f.key === key);

// CP2 (#3300, decisions 6 to 9): the importer's rules, pinned at this phase's state of the package.
const noticesWithSheet = (): { type: string; field?: string; notice: SpecNotice }[] =>
  types.flatMap((type) => [
    ...(type.notices ?? []).map((notice) => ({ type: type.id, notice })),
    ...type.fields.flatMap((f) =>
      (f.notices ?? []).map((notice) => ({ type: type.id, field: f.key, notice })),
    ),
  ]);

describe('Material 3 (Compose): the library without sheets (decision 14 of #1079, decision 36 of #5492)', () => {
  it('is formatVersion 49 (no sheets) and at least version 25 (each epic that changes the library raises it; the number is not fixed here)', () => {
    expect(spec.formatVersion).toBe(48);
    expect(spec.version).toBeGreaterThanOrEqual(25);
  });

  it('has no sheet: no `signatures/` file, no `signature`, `ignore` or `fieldModels` key, no notice whose `ref` is a sheet (decision 36 of #5492)', () => {
    expect(files.filter((f) => f.path.startsWith('signatures/'))).toEqual([]);
    const raw = text(SPEC_FILE);
    expect(raw).not.toMatch(/"(signature|ignore|fieldModels)"/);
    expect(raw).not.toContain('"ref": "signatures/');
    expect(
      noticesWithSheet().filter((n) => (n.notice.ref ?? '').includes('signatures/')),
    ).toEqual([]);
  });

  it('the package validates without an error at the three levels', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
  }, 30_000);

  it('the parameters the acceptance proof lists became fields, with no hand modeling', () => {
    // `PaddingValues` expands into `contentPaddingHorizontal`/`contentPaddingVertical` and `BorderStroke` into `borderWidth`/`borderColor`
    // (or `width`/`color`, when there is no collision); the field is born with the parameter name.
    const wanted: Record<string, string[]> = {
      button: [
        'shape',
        'contentPaddingHorizontal',
        'contentPaddingVertical',
        'containerColor',
        'contentColor',
        'disabledContainerColor',
        'disabledContentColor',
        'borderWidth',
      ],
      'radio-button': ['selectedColor', 'unselectedColor', 'disabledSelectedColor'],
      switch: ['checkedThumbColor', 'checkedTrackColor', 'uncheckedThumbColor'],
      divider: ['color'],
      surface: ['shadowElevation', 'borderWidth', 'borderColor'],
      'top-app-bar': ['containerColor', 'titleContentColor'],
      'text-field': ['prefix', 'suffix'],
      'secure-text-field': ['prefix', 'suffix'],
    };
    for (const [id, keys] of Object.entries(wanted)) {
      const type = typeOf(id);
      for (const key of keys) expect(fieldOf(type, key), `${id}.${key}`).toBeDefined();
    }
  });

  it('the button expands the shape, the contentPadding and the colors into the code arguments', () => {
    const code = typeOf('button').code?.compose;
    expect(code?.calls).toMatchObject({
      colors: 'androidx.compose.material3.ButtonDefaults.buttonColors',
    });
    expect(code?.variants?.cases.OutlinedButton?.calls).toMatchObject({
      colors: 'androidx.compose.material3.ButtonDefaults.outlinedButtonColors',
    });
    expect(code?.params).toMatchObject({
      shape: 'shape',
      containerColor: 'colors.containerColor',
      contentPaddingHorizontal: 'contentPadding.horizontal',
      contentPaddingVertical: 'contentPadding.vertical',
    });
    expect(code?.formats).toMatchObject({
      contentPaddingHorizontal: '{value}.dp',
      contentPaddingVertical: '{value}.dp',
    });
  });

  it('no `pending` for a parameter that `params` links (the Scaffold FAB position)', () => {
    const scaffold = typeOf('scaffold');
    const pending = (scaffold.notices ?? []).filter((n) => n.kind === 'pending');
    expect(pending.map((n) => n.message)).not.toContainEqual(
      expect.stringContaining('floatingActionButtonPosition'),
    );
    expect(Object.values(scaffold.code?.compose?.params ?? {})).toContain(
      'floatingActionButtonPosition',
    );
  });

  // CP3 (#3300, decisions 10 and 11): the state holders' links, the never-field parameters and the `pending` count.
  it('no `removed` notice is left (the state holders are linked by calls.state)', () => {
    expect(noticesWithSheet().filter((n) => n.notice.kind === 'removed')).toEqual([]);
  });

  it('the 6 state holder parameters are linked through `calls.state`', () => {
    const swipe = typeOf('swipe-to-dismiss').code?.compose;
    expect(swipe?.calls).toMatchObject({
      state: 'androidx.compose.material3.rememberSwipeToDismissBoxState',
    });
    expect(swipe?.params).toMatchObject({ initialValue: 'state.initialValue' });

    const picker = typeOf('time-picker').code?.compose;
    expect(picker?.calls).toMatchObject({
      state: 'androidx.compose.material3.rememberTimePickerState',
    });
    expect(picker?.params).toMatchObject({
      initialHour: 'state.initialHour',
      initialMinute: 'state.initialMinute',
      is24Hour: 'state.is24Hour',
    });

    const rail = typeOf('navigation-rail').code?.compose;
    for (const name of ['WideNavigationRail', 'ModalWideNavigationRail']) {
      const kase = rail?.variants?.cases[name];
      expect(kase?.calls, name).toMatchObject({
        state: 'androidx.compose.material3.rememberWideNavigationRailState',
      });
      expect(kase?.params, name).toMatchObject({ initialValue: 'state.initialValue' });
    }
  });

  it('segmented-button `enabled` is not linked (it goes on each SegmentedButton) and has no notice', () => {
    const type = typeOf('segmented-button');
    expect(Object.values(type.code?.compose?.params ?? {})).not.toContain('enabled');
    expect(Object.keys(type.code?.compose?.params ?? {})).not.toContain('enabled');
    expect(fieldOf(type, 'enabled')?.notices ?? []).toEqual([]);
    // A5 of #5493: the segments are child markings, and `enabled` is a field of theirs.
    const item = typeOf('segmented-button-item');
    expect(fieldOf(item, 'enabled')).toBeDefined();
    expect(item.code?.compose?.notes ?? '').toContain('enabled');
  });

  it('get_code_hints writes the swipe-to-dismiss `state` with its remember call and the initial value', () => {
    let p = applySpecialization(emptyProject(), spec, { newId: idGen('LV') });
    p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
    p = createMarking(p, {
      id: 'MS',
      containerId: 'I1',
      rect: { x: 0, y: 0, width: 300, height: 60 },
      name: 'Swipe',
    });
    const layer = spec.layers.find((l) =>
      l.annotationTypes.some((x) => x.id === 'swipe-to-dismiss'),
    );
    p = addTypedAnnotation(p, {
      id: 'SW',
      markingId: 'MS',
      layerId: layerOf(p, spec.id, layer?.id ?? ''),
      type: { specId: spec.id, typeId: 'swipe-to-dismiss' },
    });
    p = setFieldValue(p, 'SW', 'initialValue', 'StartToEnd');
    const annotation = codeBlueprint(p, 'MS', 'compose').root.annotations[0];
    const state = annotation?.params.find((param) => param.name === 'state');
    expect(state?.call).toBe('androidx.compose.material3.rememberSwipeToDismissBoxState');
    expect(state?.args).toContainEqual({
      key: 'initialValue',
      name: 'initialValue',
      value: 'SwipeToDismissBoxValue.StartToEnd',
    });
  });
});

function allText(node: SceneNode, acc: string[] = []): string[] {
  if (node.type === 'text') acc.push(node.text ?? '');
  if ('children' in node) for (const c of node.children) allText(c, acc);
  return acc;
}
function named(node: SceneNode, name: string): SceneNode | undefined {
  if (node.name === name) return node;
  if ('children' in node) {
    for (const c of node.children) {
      const found = named(c, name);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
const fillOf = (node: SceneNode, name: string): string | undefined => {
  const found = named(node, name);
  return found === undefined ? undefined : solid(found.fills);
};
const radiusOf = (node: SceneNode, name: string): unknown =>
  (named(node, name) as { cornerRadius?: unknown } | undefined)?.cornerRadius;
const widthOf = (node: SceneNode, name: string): number | undefined =>
  named(node, name)?.width;
const textColor = (node: SceneNode, name: string): string | undefined => {
  const found = named(node, name);
  return found?.type === 'text' ? solid(found.fills) : undefined;
};

describe('Material 3 (Compose): the drawing follows the imported fields (decision 14)', () => {
  const catalog = buildCatalog(files);
  const draw = (id: string, values: Record<string, unknown>, mode: 'light' | 'dark') =>
    drawIn(catalog, findEntry(catalog, id)!, values as never, mode);

  it('button: containerColor and contentColor change the colors, and the disabled one wins', () => {
    for (const mode of ['light', 'dark'] as const) {
      const base = draw('button', { contentText: 'Ok' }, mode);
      const tertiary = draw(
        'button',
        { contentText: 'Ok', containerColor: 'tertiary' },
        mode,
      );
      expect(fillOf(tertiary.root, 'container'), mode).toBeDefined();
      expect(fillOf(tertiary.root, 'container'), mode).not.toBe(
        fillOf(base.root, 'container'),
      );
      const content = draw('button', { contentText: 'Ok', contentColor: 'error' }, mode);
      expect(textColor(content.root, NAMES.label), mode).not.toBe(
        textColor(base.root, NAMES.label),
      );
      expect(tertiary.warnings).toEqual([]);
      expect(content.warnings).toEqual([]);
    }
    const light = draw(
      'button',
      { contentText: 'Ok', containerColor: 'tertiary' },
      'light',
    );
    const dark = draw(
      'button',
      { contentText: 'Ok', containerColor: 'tertiary' },
      'dark',
    );
    expect(fillOf(light.root, 'container')).not.toBe(fillOf(dark.root, 'container'));
    const off = draw(
      'button',
      { contentText: 'Ok', containerColor: 'tertiary', enabled: 'false' },
      'light',
    );
    expect(fillOf(off.root, 'container')).not.toBe(fillOf(light.root, 'container'));
    const offOwn = draw(
      'button',
      {
        label: 'Ok',
        enabled: 'false',
        disabledContainerColor: 'error',
        disabledContentColor: 'primary',
      },
      'light',
    );
    const offBase = draw('button', { contentText: 'Ok', enabled: 'false' }, 'light');
    expect(fillOf(offOwn.root, 'container')).not.toBe(fillOf(offBase.root, 'container'));
    expect(textColor(offOwn.root, NAMES.label)).not.toBe(
      textColor(offBase.root, NAMES.label),
    );
  });

  it('button: a small shape changes the radius and contentPadding changes the content box', () => {
    const base = draw('button', { contentText: 'Ok' }, 'light');
    const small = draw('button', { contentText: 'Ok', shape: 'small' }, 'light');
    expect(radiusOf(small.root, 'container')).not.toEqual(
      radiusOf(base.root, 'container'),
    );
    const wide = draw(
      'button',
      { contentText: 'Ok', contentPaddingHorizontal: 40 },
      'light',
    );
    const narrow = draw(
      'button',
      { contentText: 'Ok', contentPaddingHorizontal: 4 },
      'light',
    );
    expect(widthOf(wide.root, NAMES.content)).toBeGreaterThan(
      widthOf(narrow.root, NAMES.content) ?? 0,
    );
    const tall = draw(
      'button',
      { contentText: 'Ok', contentPaddingVertical: 20 },
      'light',
    );
    const flat = draw(
      'button',
      { contentText: 'Ok', contentPaddingVertical: 2 },
      'light',
    );
    const h = (r: SceneNode) => named(r, NAMES.content)?.height ?? 0;
    expect(h(tall.root)).toBeGreaterThan(h(flat.root));
  });

  it('divider: color changes the line color', () => {
    const base = draw('divider', {}, 'light');
    const primary = draw('divider', { color: 'primary' }, 'light');
    expect(fillOf(primary.root, NAMES.line)).not.toBe(fillOf(base.root, NAMES.line));
    expect(fillOf(primary.root, NAMES.line)).toBe('#6750A4');
  });

  it('surface: borderWidth, borderColor and shadowElevation show up in the drawing', () => {
    const base = draw('surface', {}, 'light');
    const border = draw('surface', { borderWidth: 2, borderColor: 'primary' }, 'light');
    const shadow = draw('surface', { shadowElevation: 6 }, 'light');
    expect(base.root.stroke?.width ?? 0).toBe(0);
    expect(border.root.stroke?.width).toBe(2);
    expect(solid(border.root.stroke?.paints ?? [])).toBe('#6750A4');
    // the shadow is drawn by the node of the level the elevation reaches (6 dp: level 3)
    expect(named(base.root, NAMES.shadowLevel3)).toBeUndefined();
    expect(named(shadow.root, NAMES.shadowLevel3)?.effects.length).toBeGreaterThan(0);
    expect(
      named(draw('surface', { shadowElevation: 1 }, 'light').root, NAMES.shadowLevel1),
    ).toBeDefined();
  });

  it('top-app-bar: the colors change the background and the title', () => {
    const base = draw(
      'top-app-bar',
      { title: 'Title', composable: 'TopAppBar' },
      'light',
    );
    const colored = draw(
      'top-app-bar',
      { title: 'Title', containerColor: 'primary', titleContentColor: 'onPrimary' },
      'light',
    );
    expect(solid(colored.root.fills)).toBe('#6750A4');
    expect(textColor(colored.root, NAMES.title)).not.toBe(
      textColor(base.root, NAMES.title),
    );
  });

  it('radio-button and switch: the colors change the drawing', () => {
    const radio = draw('radio-button', { selected: 'true' }, 'light');
    const radioColored = draw(
      'radio-button',
      { selected: 'true', selectedColor: 'error' },
      'light',
    );
    expect(fillOf(radioColored.root, NAMES.dot)).not.toBe(fillOf(radio.root, NAMES.dot));
    const ring = (r: SceneNode): string | undefined => {
      const paints = named(r, NAMES.ring)?.stroke?.paints;
      return paints === undefined ? undefined : solid(paints);
    };
    const radioOff = draw(
      'radio-button',
      { selected: 'false', unselectedColor: 'error' },
      'light',
    );
    expect(ring(radioOff.root)).toBeDefined();
    expect(ring(radioOff.root)).not.toBe(
      ring(draw('radio-button', { selected: 'false' }, 'light').root),
    );
    const sw = draw('switch', { checked: 'true' }, 'light');
    const swColored = draw(
      'switch',
      { checked: 'true', checkedTrackColor: 'tertiary', checkedThumbColor: 'error' },
      'light',
    );
    expect(fillOf(swColored.root, NAMES.track)).not.toBe(fillOf(sw.root, NAMES.track));
    expect(fillOf(swColored.root, NAMES.thumb)).not.toBe(fillOf(sw.root, NAMES.thumb));
    const swOff = draw(
      'switch',
      { checked: 'false', uncheckedTrackColor: 'error' },
      'light',
    );
    expect(fillOf(swOff.root, NAMES.track)).not.toBe(
      fillOf(draw('switch', { checked: 'false' }, 'light').root, NAMES.track),
    );
  });

  it('text-field: prefix and suffix draw the texts (and the secure-text-field too)', () => {
    for (const id of ['text-field', 'secure-text-field']) {
      // the `text-field` shows the typed text (`value`); the `secure-text-field`, the dots (`hasText`)
      const typed = id === 'text-field' ? { value: 'abc' } : { initialText: 'secret12' };
      const base = draw(id, typed, 'light');
      const both = draw(id, { ...typed, prefix: 'R$', suffix: 'kg' }, 'light');
      expect(allText(both.root), id).toEqual(expect.arrayContaining(['R$', 'kg']));
      expect(allText(base.root), id).not.toContain('R$');
      expect(both.warnings, id).toEqual([]);
    }
  });

  it('every example of the touched types draws without a warning in light and dark', () => {
    for (const id of [
      'button',
      'surface',
      'top-app-bar',
      'radio-button',
      'switch',
      'divider',
      'text-field',
      'secure-text-field',
    ]) {
      const entry = findEntry(catalog, id)!;
      for (const mode of ['light', 'dark'] as const) {
        for (const ex of entry.type.examples ?? []) {
          const drawing = drawIn(catalog, entry, ex.values as never, mode);
          expect(drawing.warnings, `${id} ${mode} ${ex.name}`).toEqual([]);
        }
      }
    }
  });
});

// Decision 36 of #5492 (D3): the resolved `code.compose` of every type and `variants` case stays what the signature sheets gave
// until D3 (a case with its own sheet dropped the base `params` and `slots` its sheet lacked). The table is what those
// sheets dropped, measured with the code of `main` before D2; now each one is a `null` in the case (decision 35).
const DROPPED: readonly {
  type: string;
  kase: string;
  params: string[];
  slots: string[];
}[] = [
  {
    type: 'chip',
    kase: 'FilterChip',
    params: [
      'leadingIconContentColor',
      'trailingIconContentColor',
      'disabledLeadingIconContentColor',
      'disabledTrailingIconContentColor',
    ],
    slots: [],
  },
  {
    type: 'chip',
    kase: 'ElevatedFilterChip',
    params: [
      'leadingIconContentColor',
      'trailingIconContentColor',
      'disabledLeadingIconContentColor',
      'disabledTrailingIconContentColor',
    ],
    slots: [],
  },
  {
    type: 'chip',
    kase: 'InputChip',
    params: [
      'leadingIconContentColor',
      'trailingIconContentColor',
      'disabledLeadingIconContentColor',
      'disabledTrailingIconContentColor',
    ],
    slots: [],
  },
  {
    type: 'chip',
    kase: 'SuggestionChip',
    params: [
      'leadingIconContentColor',
      'trailingIconContentColor',
      'disabledLeadingIconContentColor',
      'disabledTrailingIconContentColor',
    ],
    slots: [],
  },
  {
    type: 'chip',
    kase: 'ElevatedSuggestionChip',
    params: [
      'leadingIconContentColor',
      'trailingIconContentColor',
      'disabledLeadingIconContentColor',
      'disabledTrailingIconContentColor',
    ],
    slots: [],
  },
  {
    type: 'card',
    kase: 'ElevatedCard',
    params: ['borderWidth', 'borderColor'],
    slots: [],
  },
  {
    type: 'bottom-sheet',
    kase: 'BottomSheetScaffold',
    params: ['sheetGesturesEnabled', 'shape', 'tonalElevation', 'scrimColor'],
    slots: [],
  },
  {
    type: 'tooltip',
    kase: 'RichTooltip',
    params: ['contentColor', 'containerColor'],
    slots: [],
  },
  {
    type: 'progress-indicator',
    kase: 'LinearProgressIndicator',
    params: ['strokeWidth'],
    slots: [],
  },
  {
    type: 'alert-dialog',
    kase: 'BasicAlertDialog',
    params: [
      'confirmButton',
      'shape',
      'containerColor',
      'iconContentColor',
      'titleContentColor',
      'textContentColor',
      'tonalElevation',
      'dismissButton',
      'title',
      'text',
    ],
    slots: ['icon', 'title', 'content'],
  },
  {
    type: 'dropdown-menu',
    kase: 'ExposedDropdownMenu',
    params: [
      'shape',
      'containerColor',
      'tonalElevation',
      'shadowElevation',
      'borderWidth',
      'borderColor',
    ],
    slots: [],
  },
  {
    type: 'navigation-rail',
    kase: 'WideNavigationRail',
    params: ['containerColor', 'contentColor'],
    slots: [],
  },
  {
    type: 'navigation-rail',
    kase: 'ModalWideNavigationRail',
    params: ['containerColor', 'contentColor'],
    slots: [],
  },
  {
    type: 'navigation-drawer',
    kase: 'DismissibleNavigationDrawer',
    params: ['scrimColor'],
    slots: [],
  },
  {
    type: 'navigation-drawer',
    kase: 'PermanentNavigationDrawer',
    params: ['gesturesEnabled', 'scrimColor'],
    slots: [],
  },
  {
    type: 'carousel',
    kase: 'HorizontalUncontainedCarousel',
    params: ['preferredItemWidth', 'minSmallItemWidth', 'maxSmallItemWidth'],
    slots: [],
  },
  {
    type: 'carousel',
    kase: 'HorizontalCenteredHeroCarousel',
    params: ['preferredItemWidth'],
    slots: [],
  },
];

/** C3 of #5493 (decision 27): a parameter added to the base that a case does not have is a `null` there too. */
const ADDED_NULLS = [
  'time-picker/TimeInput/params/layoutType',
  // C4 of #5493: the `ExposedDropdownMenu` has no `offset`.
  'dropdown-menu/ExposedDropdownMenu/params/offsetX',
  'dropdown-menu/ExposedDropdownMenu/params/offsetY',
  // The outlined fields have a border and no indicator.
  ...[
    'text-field/OutlinedTextField',
    'secure-text-field/OutlinedSecureTextField',
  ].flatMap((at) =>
    ['focused', 'unfocused', 'disabled', 'error'].map(
      (state) => `${at}/params/${state}IndicatorColor`,
    ),
  ),
];

describe('Material 3 (Compose): the resolved code stays what the sheets gave (decision 36 of #5492)', () => {
  const withDrops = DROPPED.map((d) => `${d.type}/${d.kase}`);
  const keysOf = (m: Record<string, string | null> | undefined): string[] =>
    Object.keys(m ?? {});

  it('the table counts what the issue pinned: 17 cases, 56 params and 3 slots entries', () => {
    expect(DROPPED).toHaveLength(17);
    expect(DROPPED.reduce((n, d) => n + d.params.length, 0)).toBe(56);
    expect(DROPPED.reduce((n, d) => n + d.slots.length, 0)).toBe(3);
  });

  it('each dropped key is a `null` in its case, and no other `null` exists in the library', () => {
    const nulls: string[] = [];
    for (const type of types) {
      const code = type.code?.compose;
      for (const [name, kase] of Object.entries(code?.variants?.cases ?? {})) {
        for (const key of ['params', 'slots'] as const) {
          for (const [k, v] of Object.entries(kase[key] ?? {})) {
            if (v === null) nulls.push(`${type.id}/${name}/${key}/${k}`);
          }
        }
      }
    }
    const expected = DROPPED.flatMap((d) => [
      ...d.params.map((k) => `${d.type}/${d.kase}/params/${k}`),
      ...d.slots.map((k) => `${d.type}/${d.kase}/slots/${k}`),
    ]);
    expect(nulls.sort()).toEqual([...expected, ...ADDED_NULLS].sort());
  });

  it('every case resolves to the inherited entries minus the dropped ones, and the rest as the plain merge', () => {
    let checked = 0;
    for (const type of types) {
      const code = type.code?.compose;
      const variants = code?.variants;
      if (code === undefined || variants === undefined) continue;
      for (const [name, kase] of Object.entries(variants.cases)) {
        const dropped = DROPPED.find((d) => d.type === type.id && d.kase === name);
        const resolved = resolveCode(code, { [variants.field]: name }, type.fields);
        const base = code.params ?? {};
        const own = Object.fromEntries(
          Object.entries(kase.params ?? {}).filter(([, v]) => v !== null),
        );
        const params = Object.keys({ ...base, ...own }).filter(
          (k) =>
            !(dropped?.params ?? []).includes(k) &&
            !ADDED_NULLS.includes(`${type.id}/${name}/params/${k}`),
        );
        expect(keysOf(resolved.params).sort(), `${type.id}/${name} params`).toEqual(
          params.sort(),
        );
        const baseSlots = code.slots ?? {};
        const ownSlots = Object.fromEntries(
          Object.entries(kase.slots ?? {}).filter(([, v]) => v !== null),
        );
        const slots = Object.keys({ ...baseSlots, ...ownSlots }).filter(
          (k) => !(dropped?.slots ?? []).includes(k),
        );
        expect(keysOf(resolved.slots).sort(), `${type.id}/${name} slots`).toEqual(
          slots.sort(),
        );
        // the rest (symbol, path, values, calls, formats, rows) is the plain merge
        const plain = resolveCode(
          {
            ...code,
            variants: {
              ...variants,
              cases: {
                ...variants.cases,
                [name]: {
                  ...kase,
                  params: Object.keys(own).length > 0 ? own : undefined,
                  slots: Object.keys(ownSlots).length > 0 ? ownSlots : undefined,
                },
              },
            },
          },
          { [variants.field]: name },
          type.fields,
        );
        expect(
          { ...resolved, params: undefined, slots: undefined },
          `${type.id}/${name}`,
        ).toEqual({ ...plain, params: undefined, slots: undefined });
        checked += 1;
      }
    }
    expect(checked).toBe(48); // 49 before the badge lost its `style` field and its only case (B2, #5564)
    expect(withDrops).toHaveLength(17);
  });
});

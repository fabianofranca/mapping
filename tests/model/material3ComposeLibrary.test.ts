// Material 3 (Compose) library (`libraries/material3-compose/`, ready to use and applied by the person):
// the specialization (`formatVersion` 40, with the named slots of SL7 of #1080 and the accessibility of A4 of #1081: light and dark tokens and an icon set) with the layout and content structures and the
// Jetpack Compose Material 3 components, 51 types in four layers, each with `code.compose` (symbol and file in
// androidx, at the pinned commit), a component that draws, a document and examples. The variants that swap the
// symbol (`variants`) and the icons by `suggestions` follow the library's pattern.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import type { Spec, SpecField } from '../../src/model/spec';
import { resolveCode } from '../../src/model/codeVariants';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { computedClassOf } from '../../src/model/containerClasses';
import { resolveSizing } from '../../src/model/components/sizing';
import { resolveTokens } from '../../src/model/components/tokens';
import { missingMigrations } from '../../src/model/specVersions';
import reference from '../fixtures/material3-tokens-reference.json';
import {
  MIGRATED,
  ROOT,
  SPEC_FILE,
  drawIn,
  files,
  instantiateOptions,
  findText,
  solid,
  spec,
  text,
  typeOf,
  types,
} from '../support/material3Library';
import { drawComposed } from '../support/material3Composed';
import { drawFitted } from '../support/material3Fitted';
import autoMirroredFixture from '../fixtures/material3-automirrored-filled.json';
import { instantiate } from '../../src/model/components/instantiate';
import {
  contentExtent,
  findSlot,
  layoutChildren,
  resolveSlotLayout,
  slotBoxesOfScene,
  slotsOfScene,
} from '../../src/model/components/arrange';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import type { FrameNode, SceneNode, TextNode } from '../../src/model/components/scene';
import { componentAnchorDefaults } from '../../src/model/components/anchor';
import { defaultValues } from '../../src/model/libraryDrawing';
import { drawWithItems } from './material3Children';

const COMMIT = '5113b82a4ed6416d6344efa50e41db8cb65928ff';

/** The exact notice of the `list-item` (decision 9 of #1134); no `roadmap` of the lambda types exists, so it is `diverges` with no issue. */
const LIST_ITEM_NOTICE =
  'compose: leadingContent and trailingContent accept any composable; the type draws only icon, avatar and text through the fields';

/** The catalog is built once, at collection: building it inside each test took them to ~4 s (limit of 5 s) with coverage on in CI. */
const sharedCatalog = buildCatalog(files);

const LAYERS: Record<string, string[]> = {
  layout: [
    ...['scaffold', 'surface', 'box', 'row', 'column', 'lazy-column', 'lazy-row'],
    ...['lazy-vertical-grid', 'flow-row', 'spacer', 'horizontal-pager'],
  ],
  content: ['text', 'icon', 'image'],
  components: [
    ...['top-app-bar', 'button', 'fab', 'extended-fab', 'text-field', 'switch'],
    ...['checkbox', 'chip', 'card', 'list-item', 'navigation-bar'],
    ...['navigation-bar-item', 'bottom-sheet'],
    ...[
      'icon-button',
      'icon-toggle-button',
      'segmented-button',
      'segmented-button-item',
      'radio-button',
      'slider',
    ],
    ...['search-bar', 'date-picker', 'time-picker', 'badge', 'snackbar', 'tooltip'],
    ...['progress-indicator', 'secure-text-field'],
    ...[
      'divider',
      'alert-dialog',
      'dropdown-menu',
      'dropdown-menu-item',
      'navigation-rail',
    ],
    ...['navigation-rail-item', 'wide-navigation-rail-item', 'short-navigation-bar'],
    ...['short-navigation-bar-item', 'navigation-drawer', 'navigation-drawer-item'],
    ...['tabs', 'tab', 'leading-icon-tab', 'bottom-app-bar'],
    ...['carousel', 'carousel-item', 'pull-to-refresh', 'swipe-to-dismiss'],
  ],
  flow: ['transition'],
};
/** The types with a component (the `flow` layer's Transition is arrow-only: no component, no signature). */
const ALL_TYPES = Object.entries(LAYERS)
  .filter(([layer]) => layer !== 'flow')
  .flatMap(([, ids]) => ids);

/** The 30 suggestions of library v1: all of them remain in the v2 subset (decision 11). */
const V1_ICONS = [
  ...['Home', 'Search', 'Person', 'Menu', 'MoreVert', 'Add', 'Check', 'Close'],
  ...['ArrowBack', 'Favorite', 'Edit', 'Delete', 'Share', 'Notifications'],
  ...['Settings', 'Info', 'Star', 'Email', 'Phone', 'Place', 'DateRange'],
  ...['ShoppingCart', 'AccountCircle', 'KeyboardArrowRight', 'KeyboardArrowDown'],
  ...['Refresh', 'Clear', 'Done', 'Lock', 'List'],
];
/** The icons the components still draw on their own and that the subset must have. */
const SELF_DRAWN_ICONS = [
  ...['arrow_drop_down', 'check', 'close', 'schedule', 'calendar_today', 'search'],
  ...['menu', 'more_vert', 'edit', 'keyboard', 'keyboard_arrow_left'],
  ...['keyboard_arrow_right', 'keyboard_arrow_down'],
];
/** The four components migrated in M1 (format 4, no literal color, no `family`). */
const ICON_KEYS = [
  ...['icon', 'imageVector', 'navigationIcon', 'actionIcon1', 'actionIcon2'],
  ...['actionIcon3', 'actionIcon4', 'floatingActionButton'],
  ...['contentIcon', 'leadingContentIcon', 'trailingContentIcon'],
];

const MATERIAL = 'androidx.compose.material3.';
const CAROUSEL = 'androidx.compose.material3.carousel.';
/** type → variant field and value → expected symbol (an absent value falls back to the field's `default`). */
const VARIANT_SYMBOLS: Record<
  string,
  { field: string; symbols: Record<string, string> }
> = {
  button: {
    field: 'composable',
    symbols: {
      Button: 'Button',
      FilledTonalButton: 'FilledTonalButton',
      OutlinedButton: 'OutlinedButton',
      TextButton: 'TextButton',
      ElevatedButton: 'ElevatedButton',
    },
  },
  'top-app-bar': {
    field: 'composable',
    symbols: {
      TopAppBar: 'TopAppBar',
      CenterAlignedTopAppBar: 'CenterAlignedTopAppBar',
      MediumTopAppBar: 'MediumTopAppBar',
      LargeTopAppBar: 'LargeTopAppBar',
    },
  },
  fab: {
    field: 'composable',
    symbols: {
      SmallFloatingActionButton: 'SmallFloatingActionButton',
      FloatingActionButton: 'FloatingActionButton',
      LargeFloatingActionButton: 'LargeFloatingActionButton',
    },
  },
  'text-field': {
    field: 'composable',
    symbols: {
      TextField: 'TextField',
      OutlinedTextField: 'OutlinedTextField',
    },
  },
  checkbox: {
    field: 'state',
    symbols: {
      unchecked: 'Checkbox',
      checked: 'Checkbox',
      indeterminate: 'TriStateCheckbox',
    },
  },
  chip: {
    field: 'composable',
    symbols: {
      AssistChip: 'AssistChip',
      ElevatedAssistChip: 'ElevatedAssistChip',
      FilterChip: 'FilterChip',
      ElevatedFilterChip: 'ElevatedFilterChip',
      InputChip: 'InputChip',
      SuggestionChip: 'SuggestionChip',
      ElevatedSuggestionChip: 'ElevatedSuggestionChip',
    },
  },
  card: {
    field: 'composable',
    symbols: {
      Card: 'Card',
      ElevatedCard: 'ElevatedCard',
      OutlinedCard: 'OutlinedCard',
    },
  },
  'bottom-sheet': {
    field: 'composable',
    symbols: {
      ModalBottomSheet: 'ModalBottomSheet',
      BottomSheetScaffold: 'BottomSheetScaffold',
    },
  },
  'icon-button': {
    field: 'composable',
    symbols: {
      IconButton: 'IconButton',
      FilledIconButton: 'FilledIconButton',
      FilledTonalIconButton: 'FilledTonalIconButton',
      OutlinedIconButton: 'OutlinedIconButton',
    },
  },
  'icon-toggle-button': {
    field: 'composable',
    symbols: {
      IconToggleButton: 'IconToggleButton',
      FilledIconToggleButton: 'FilledIconToggleButton',
      FilledTonalIconToggleButton: 'FilledTonalIconToggleButton',
      OutlinedIconToggleButton: 'OutlinedIconToggleButton',
    },
  },
  'segmented-button': {
    field: 'composable',
    symbols: {
      SingleChoiceSegmentedButtonRow: 'SingleChoiceSegmentedButtonRow',
      MultiChoiceSegmentedButtonRow: 'MultiChoiceSegmentedButtonRow',
    },
  },
  slider: {
    field: 'composable',
    symbols: {
      Slider: 'Slider',
      RangeSlider: 'RangeSlider',
    },
  },
  'search-bar': {
    field: 'composable',
    symbols: {
      SearchBar: 'SearchBar',
      DockedSearchBar: 'DockedSearchBar',
    },
  },
  'date-picker': {
    field: 'composable',
    symbols: {
      DatePicker: 'DatePicker',
      DateRangePicker: 'DateRangePicker',
    },
  },
  'time-picker': {
    field: 'composable',
    symbols: {
      TimePicker: 'TimePicker',
      TimeInput: 'TimeInput',
    },
  },
  tooltip: {
    field: 'composable',
    symbols: {
      PlainTooltip: 'PlainTooltip',
      RichTooltip: 'RichTooltip',
    },
  },
  'progress-indicator': {
    field: 'composable',
    symbols: {
      CircularProgressIndicator: 'CircularProgressIndicator',
      LinearProgressIndicator: 'LinearProgressIndicator',
    },
  },
  'secure-text-field': {
    field: 'composable',
    symbols: {
      SecureTextField: 'SecureTextField',
      OutlinedSecureTextField: 'OutlinedSecureTextField',
    },
  },
  divider: {
    field: 'composable',
    symbols: {
      HorizontalDivider: 'HorizontalDivider',
      VerticalDivider: 'VerticalDivider',
    },
  },
  'alert-dialog': {
    field: 'composable',
    symbols: {
      AlertDialog: 'AlertDialog',
      BasicAlertDialog: 'BasicAlertDialog',
    },
  },
  'dropdown-menu': {
    field: 'composable',
    symbols: {
      DropdownMenu: 'DropdownMenu',
      ExposedDropdownMenu: 'ExposedDropdownMenu',
    },
  },
  'navigation-rail': {
    field: 'composable',
    symbols: {
      NavigationRail: 'NavigationRail',
      WideNavigationRail: 'WideNavigationRail',
      ModalWideNavigationRail: 'ModalWideNavigationRail',
    },
  },
  'navigation-drawer': {
    field: 'composable',
    symbols: {
      ModalNavigationDrawer: 'ModalNavigationDrawer',
      DismissibleNavigationDrawer: 'DismissibleNavigationDrawer',
      PermanentNavigationDrawer: 'PermanentNavigationDrawer',
    },
  },
  tabs: {
    field: 'composable',
    symbols: {
      PrimaryTabRow: 'PrimaryTabRow',
      SecondaryTabRow: 'SecondaryTabRow',
      PrimaryScrollableTabRow: 'PrimaryScrollableTabRow',
      SecondaryScrollableTabRow: 'SecondaryScrollableTabRow',
    },
  },
  carousel: {
    field: 'composable',
    symbols: {
      HorizontalMultiBrowseCarousel: CAROUSEL + 'HorizontalMultiBrowseCarousel',
      HorizontalUncontainedCarousel: CAROUSEL + 'HorizontalUncontainedCarousel',
      HorizontalCenteredHeroCarousel: CAROUSEL + 'HorizontalCenteredHeroCarousel',
    },
  },
};

/** The signature sheets that `code.compose` and the `variants` cases cite (S5 of #1079). */
function signatureFiles(): string[] {
  const paths: string[] = [];
  for (const type of types) {
    const code = type.code?.compose;
    if (code?.signature !== undefined) paths.push(code.signature);
    for (const kase of Object.values(code?.variants?.cases ?? {}))
      if (kase.signature !== undefined) paths.push(kase.signature);
  }
  return paths;
}

/** The library documents of the root `documents` (stage #1905, LA3), in the order of the Catalog. */
const LIBRARY_DOCUMENTS = ['foundations', 'conventions'];

/** The screen patterns of the root `patterns` (delivery #3658, C1), each a pattern file and a document. */
const PATTERN_IDS = [
  'list-detail',
  'supporting-pane',
  'feed',
  'list-compact',
  'detail-compact',
  'supporting-pane-compact',
];

/** The Window classes each pattern applies in: the expanded ones, the compact ones (B3 of #5319) and the feed. */
function windowOf(id: string): string[] {
  if (id === 'feed') return ['compact', 'medium', 'expanded'];
  return id.endsWith('-compact') ? ['compact'] : ['expanded'];
}

describe('Material 3 (Compose) library', () => {
  it('has the specialization, the fonts, a component and a document per type', () => {
    expect(files.map((f) => f.path)).toEqual(
      [
        SPEC_FILE,
        // pt-BR kept: file names of the library package (libraries/material3-compose/), outside this phase
        'fonts/LEIA-ME.txt',
        'fonts/LICENSE-Roboto.txt',
        'fonts/Roboto-Medium.woff2',
        'fonts/Roboto-Regular.woff2',
        'icons/LEIA-ME.txt',
        'icons/LICENSE-material-icons.txt',
        'icons/material-icons.json',
        ...ALL_TYPES.map((id) => `components/${id}.json`),
        ...ALL_TYPES.map((id) => `docs/${id}.md`),
        'docs/transition.md',
        ...LIBRARY_DOCUMENTS.map((id) => `docs/${id}.md`),
        ...signatureFiles(),
        ...PATTERN_IDS.flatMap((id) => [`patterns/${id}.json`, `patterns/${id}.md`]),
      ].sort(),
    );
  });

  it('declares the six screen patterns, each with when, whenNot, doc and appliesIn', () => {
    const patterns = (spec as unknown as { patterns?: Record<string, unknown>[] })
      .patterns;
    expect(patterns?.map((p) => p['id'])).toEqual(PATTERN_IDS);
    for (const pattern of patterns ?? []) {
      const id = String(pattern['id']);
      expect(typeof pattern['when'], id).toBe('string');
      expect(typeof pattern['whenNot'], id).toBe('string');
      expect(pattern['file'], id).toBe(`patterns/${id}.json`);
      expect(pattern['doc'], id).toBe(`patterns/${id}.md`);
      expect(pattern['appliesIn'], id).toEqual({
        window: windowOf(id),
      });
    }
  });

  it('every document states Fidelity in component units (decision 11 of #1085)', () => {
    const docs = files.filter(
      (f) =>
        f.path.startsWith('docs/') &&
        !LIBRARY_DOCUMENTS.some((id) => f.path === `docs/${id}.md`),
    );
    expect(docs).toHaveLength(61);
    for (const doc of docs) {
      const body = text(doc.path);
      // the translation of the docs words it in three ways ("the container density converts [it] to", "the container's density")
      expect(body, doc.path).toMatch(
        /1 dp = 1 component unit; the container(?:'s)? density converts (?:it )?to image pixels/,
      );
      expect(body, doc.path).not.toContain('1 dp = 1 px do componente');
    }
  });

  it('has 61 types in the layout, content, components and flow layers, in order', () => {
    expect(spec.layers.map((l) => l.id)).toEqual(Object.keys(LAYERS));
    for (const layer of spec.layers) {
      expect(layer.annotationTypes.map((t) => t.id)).toEqual(LAYERS[layer.id]);
    }
    expect(types).toHaveLength(61);
  });

  it('validates with no error or warning at the three levels', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({
      level: 3,
      types: 61,
      components: 60,
      docs: 63,
    });
    // The package validates with no warnings: the fonts come in it and a `variants` case no longer inherits a base
    // parameter that its own sheet lacks.
    // The visual fields only the code uses are pinned by `material3VisualFields.test.ts` until F5 draws them all.
    expect(report.warnings.filter((w) => w.code !== 'library.fieldOnlyInCode')).toEqual(
      [],
    );
  }, 30_000);

  it('is formatVersion 48, version 27, with tokens in light and dark modes and the compose platform in androidx pinned at the commit', () => {
    expect(spec).toMatchObject({
      formatVersion: 48,
      id: 'material3-compose',
      version: 27,
      icons: 'icons/material-icons.json',
    });
    expect(spec.tokens?.modes).toEqual(['light', 'dark']);
    expect(spec.platforms).toHaveLength(1);
    expect(spec.platforms?.[0]).toMatchObject({
      id: 'compose',
      repo: {
        url: 'https://github.com/androidx/androidx',
        ref: COMMIT,
        urlTemplate: `https://github.com/androidx/androidx/blob/${COMMIT}/{path}`,
      },
    });
  });

  it('every type has code.compose with an androidx symbol and a file in compose/', () => {
    for (const type of types.filter((t) => t.id !== 'transition')) {
      const code = type.code?.compose;
      expect(code, type.id).toBeDefined();
      expect(code?.symbol.startsWith('androidx.compose.'), type.id).toBe(true);
      expect(code?.path?.startsWith('compose/'), type.id).toBe(true);
      expect(code?.path?.endsWith('.kt'), type.id).toBe(true);
      for (const [value, kase] of Object.entries(code?.variants?.cases ?? {})) {
        expect(
          kase.symbol?.startsWith('androidx.compose.'),
          `${type.id}/${value}`,
        ).not.toBe(false);
        if (kase.path !== undefined) {
          expect(kase.path.startsWith('compose/'), `${type.id}/${value}`).toBe(true);
          expect(kase.path.endsWith('.kt'), `${type.id}/${value}`).toBe(true);
        }
      }
    }
  });

  it('every variants resolves to a symbol, for each option of the field', () => {
    let withVariants = 0;
    for (const type of types) {
      const code = type.code?.compose;
      if (code?.variants === undefined) continue;
      withVariants += 1;
      const field = type.fields.find((f) => f.key === code.variants?.field);
      expect(field?.type, type.id).toBe('enum');
      if (field?.type !== 'enum') continue;
      for (const option of field.options) {
        const resolved = resolveCode(code, { [field.key]: option }, type.fields);
        expect(resolved.symbol, `${type.id}/${option}`).not.toBe('');
        expect(resolved.variants, `${type.id}/${option}`).toBeUndefined();
      }
    }
    expect(withVariants).toBe(Object.keys(VARIANT_SYMBOLS).length);
  });

  it.each(Object.keys(VARIANT_SYMBOLS))(
    '%s resolves each value to the right symbol',
    (id) => {
      const type = typeOf(id);
      const code = type.code?.compose;
      const expected = VARIANT_SYMBOLS[id]!;
      expect(code).toBeDefined();
      const field = type.fields.find((f) => f.key === expected.field);
      expect(field?.type).toBe('enum');
      expect(field?.type === 'enum' ? [...field.options].sort() : []).toEqual(
        Object.keys(expected.symbols).sort(),
      );
      for (const [value, symbol] of Object.entries(expected.symbols)) {
        const resolved = resolveCode(code!, { [expected.field]: value }, type.fields);
        expect(resolved.symbol, `${id}/${value}`).toBe(
          symbol.includes('.') ? symbol : MATERIAL + symbol,
        );
      }
      // An absent value falls back to the field's default.
      const absent = resolveCode(code!, {}, type.fields);
      const dflt = field?.type === 'enum' ? field.default : undefined;
      const dfltSymbol = expected.symbols[dflt ?? '']!;
      expect(absent.symbol).toBe(
        dfltSymbol.includes('.') ? dfltSymbol : MATERIAL + dfltSymbol,
      );
    },
  );

  it('the indeterminate checkbox adds params and values of the base', () => {
    const type = typeOf('checkbox');
    const base = resolveCode(type.code!.compose!, { state: 'checked' }, type.fields);
    expect(base.params?.state).toBe('checked');
    expect(base.values?.state).toMatchObject({ checked: 'true', unchecked: 'false' });
    const tri = resolveCode(type.code!.compose!, { state: 'indeterminate' }, type.fields);
    expect(tri.symbol).toBe(`${MATERIAL}TriStateCheckbox`);
    expect(tri.params?.state).toBe('state');
    expect(tri.values?.state?.indeterminate).toBe('ToggleableState.Indeterminate');
  });

  it('every icon field is of the icon type (snake_case names of the Material set), with no suggestions list', () => {
    const imageVectorField = typeOf('icon').fields.find((f) => f.key === 'imageVector');
    expect(imageVectorField?.type).toBe('icon');
    expect(imageVectorField).not.toHaveProperty('suggestions');
    let checked = 0;
    const check = (f: SpecField, where: string): void => {
      if (!ICON_KEYS.includes(f.key)) return;
      expect(f.type, where).toBe('icon');
      expect(f, where).not.toHaveProperty('suggestions');
      checked += 1;
    };
    for (const type of types) {
      for (const f of type.fields) {
        check(f, `${type.id}.${f.key}`);
        if (f.type === 'table') {
          for (const c of f.columns) check(c, `${type.id}.${f.key}.${c.key}`);
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it.each(ALL_TYPES)(
    '%s draws the preview and the examples without warnings at the initial size, in light and dark modes',
    (id) => {
      const catalog = sharedCatalog;
      expect(catalog.report.errors).toEqual([]);
      const entry = findEntry(catalog, id);
      expect(entry?.component).not.toBeNull();
      for (const mode of ['light', 'dark'] as const) {
        const preview = drawIn(catalog, entry!, entry?.previewValues ?? {}, mode);
        expect(preview.warnings, `${id} ${mode} preview`).toEqual([]);
        for (const example of entry?.examples ?? []) {
          if (example.mode !== 'values') continue;
          const drawing = drawIn(catalog, entry!, example.values ?? {}, mode);
          expect(drawing.warnings, `${id} ${mode}: ${example.name}`).toEqual([]);
        }
      }
    },
  );

  it('a remote image is a string field and the component is formatVersion 3 to 5', () => {
    const catalog = sharedCatalog;
    for (const [id, key] of [
      ['image', 'url'],
      ['card', 'media'],
      ['list-item', 'leadingContentImage'],
    ] as const) {
      expect(typeOf(id).fields.find((f) => f.key === key)?.type, id).toBe('string');
      expect([3, 4, 5], id).toContain(findEntry(catalog, id)?.component?.formatVersion);
    }
  });

  it('no parent of items repeats table rows, their items are children', () => {
    // A4 and A5 of #5493: each item is a child marking of its own type, so no such parent repeats rows
    for (const id of [
      ...['navigation-bar', 'short-navigation-bar', 'navigation-rail'],
      ...['navigation-drawer', 'navigation-bar-item', 'short-navigation-bar-item'],
      ...['navigation-rail-item', 'wide-navigation-rail-item', 'navigation-drawer-item'],
      ...['tabs', 'tab', 'leading-icon-tab', 'segmented-button', 'segmented-button-item'],
      ...['dropdown-menu', 'dropdown-menu-item'],
      ...['bottom-sheet', 'carousel', 'carousel-item'],
    ])
      expect(text(`components/${id}.json`), id).not.toContain('"type": "repeat"');
  });

  it('every values example of a type with repeat over a table field brings the rows (decision 25 of #897)', () => {
    /** The `table` fields the component repeats (`repeat.field`), at any depth. */
    const repeated = (node: unknown, out = new Set<string>()): Set<string> => {
      if (Array.isArray(node)) node.forEach((n) => repeated(n, out));
      else if (typeof node === 'object' && node !== null) {
        const n = node as Record<string, unknown>;
        if (n.type === 'repeat' && typeof n.field === 'string') out.add(n.field);
        Object.values(n).forEach((v) => repeated(v, out));
      }
      return out;
    };
    const checked: string[] = [];
    for (const type of types) {
      if (type.component === undefined) continue;
      const component = JSON.parse(text(type.component)) as { template: unknown };
      const tables = new Set(
        type.fields.filter((f) => f.type === 'table').map((f) => f.key),
      );
      const fields = [...repeated(component.template)].filter((f) => tables.has(f));
      if (fields.length === 0) continue;
      checked.push(type.id);
      (type.examples ?? []).forEach((example, i) => {
        if (example.values === undefined) return;
        for (const field of fields) {
          const rows = example.values[field];
          expect(
            Array.isArray(rows) && rows.length >= 1,
            `${type.id}, example ${i} "${example.name}": the field "${field}" has no rows`,
          ).toBe(true);
        }
      });
    }
    // A6 of #5493: the last two such types take their items as children
    expect(checked).toEqual([]);
  });
});

// --- M1 of the "faithful Material 3" stage: tokens, icons and the migration pattern -------------------

type Rec = Record<string, unknown>;
const specRaw = JSON.parse(text(SPEC_FILE)) as Rec;
const tokenEntries = (specRaw.tokens as { values: Rec } | undefined)?.values ?? {};
/** Every token is a wrapper (`$value`, `$group`, `$description`); this is the `$value` of each name. */
const tokenValues: Rec = Object.fromEntries(
  Object.entries(tokenEntries).map(([name, entry]) => [
    name,
    (entry as { $value?: unknown }).$value,
  ]),
);
const snake = (name: string): string =>
  name.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();
const iconSet = JSON.parse(text('icons/material-icons.json') || '{"icons":{}}') as {
  format: string;
  formatVersion: number;
  icons: Record<string, { mirror?: boolean; paths: { d: string }[] }>;
};

describe('Material 3 (Compose) library v2 tokens', () => {
  it('has every color role of ColorLightTokens and ColorDarkTokens, with both modes and the .kt value', () => {
    const roles = Object.keys(reference.colors);
    expect(roles).toHaveLength(48);
    for (const role of roles) {
      const expected = reference.colors[role as keyof typeof reference.colors];
      expect(tokenValues[role], role).toEqual({
        light: expected.light,
        dark: expected.dark,
      });
    }
    // `shadow` does not come from ColorLightTokens: it is ColorSchemeKeyTokens.Shadow (black) in both modes.
    expect(tokenValues.shadow).toEqual({ light: '#000000', dark: '#000000' });
  });

  it('has the 15 typography scales as composites with size, lineHeight, weight and letterSpacing, and the Roboto font-sans', () => {
    const scales = Object.keys(reference.typography);
    expect(scales).toHaveLength(15);
    const fields = {
      size: 'size',
      lineHeight: 'line-height',
      weight: 'weight',
      letterSpacing: 'tracking',
    } as const;
    for (const scale of scales) {
      const expected = reference.typography[scale as keyof typeof reference.typography];
      const composite = tokenValues[scale] as Record<string, unknown>;
      expect(Object.keys(composite).sort(), scale).toEqual([
        'letterSpacing',
        'lineHeight',
        'size',
        'weight',
      ]);
      for (const [field, prop] of Object.entries(fields)) {
        expect(composite[field], `${scale}.${field}`).toBe(expected[prop]);
      }
    }
    expect(tokenValues['body-large']).toEqual({
      size: 16,
      lineHeight: 24,
      weight: 400,
      letterSpacing: 0.5,
    });
    expect(String(tokenValues['font-sans'])).toMatch(/^Roboto\b/);
  });

  it('has shape, elevation and state', () => {
    for (const [name, value] of Object.entries(reference.shapes)) {
      expect(tokenValues[name], name).toBe(value);
    }
    expect(tokenValues['corner-full']).toBeGreaterThanOrEqual(1000);
    for (let n = 1; n <= 5; n++) {
      for (const kind of ['point', 'ambient'] as const) {
        const composite = tokenValues[`elevation-${n}-${kind}`] as Record<
          string,
          unknown
        >;
        expect(Object.keys(composite).sort(), `elevation-${n}-${kind}`).toEqual([
          'blur',
          'color',
          'spread',
          'y',
        ]);
        expect(composite.color).toEqual({ $token: `elevation-${kind}-shadow` });
        for (const field of ['y', 'blur', 'spread']) {
          expect(typeof composite[field], `elevation-${n}-${kind}.${field}`).toBe(
            'number',
          );
        }
      }
    }
    expect((tokenValues['elevation-1-ambient'] as { blur: number }).blur).toBeLessThan(
      (tokenValues['elevation-5-ambient'] as { blur: number }).blur,
    );
    expect(tokenValues['elevation-1-point']).toMatchObject({ y: 1, blur: 2, spread: 0 });
    expect(tokenValues['elevation-1-ambient']).toMatchObject({
      y: 1,
      blur: 3,
      spread: 1,
    });
    expect(tokenValues['state-disabled-content']).toBe(0.38);
    expect(tokenValues['state-disabled-container']).toBe(0.12);
  });

  it('resolves primary to different colors in light and dark', () => {
    const light = resolveTokens(spec.tokens, {}, 'light');
    const dark = resolveTokens(spec.tokens, {}, 'dark');
    expect(light.primary).toBe('#6750A4');
    expect(dark.primary).toBe('#D0BCFF');
    expect(light.primary).not.toBe(dark.primary);
  });
});

describe('Material 3 (Compose) library — named values of the tokens (stage #1905, LA1)', () => {
  const REMOVED =
    /^(?:(?:display|headline|title|body|label)-(?:large|medium|small)-(?:size|line-height|weight|tracking)|elevation-[1-5]-(?:point|ambient)-(?:y|blur|spread)|elevation-[1-5]-(?:y|blur)|elevation-shadow)$/;
  const removedNames = (): string[] => {
    const names: string[] = [];
    for (const scale of ['display', 'headline', 'title', 'body', 'label']) {
      for (const size of ['large', 'medium', 'small']) {
        for (const prop of ['size', 'line-height', 'weight', 'tracking']) {
          names.push(`${scale}-${size}-${prop}`);
        }
      }
    }
    for (let n = 1; n <= 5; n++) {
      for (const kind of ['point', 'ambient']) {
        for (const field of ['y', 'blur', 'spread'])
          names.push(`elevation-${n}-${kind}-${field}`);
      }
      names.push(`elevation-${n}-y`, `elevation-${n}-blur`);
    }
    names.push('elevation-shadow');
    return names;
  };

  it('has 95 tokens and none of the 101 removed names', () => {
    expect(removedNames()).toHaveLength(101);
    expect(new Set(removedNames()).size).toBe(101);
    expect(Object.keys(tokenEntries)).toHaveLength(95);
    for (const name of removedNames()) expect(tokenEntries[name], name).toBeUndefined();
    expect(Object.keys(tokenEntries).filter((n) => REMOVED.test(n))).toEqual([]);
  });

  it('no component or package doc names a removed token', () => {
    const names = removedNames();
    for (const file of files) {
      if (file.text === undefined || file.path === SPEC_FILE) continue;
      if (!file.path.startsWith('components/') && !file.path.startsWith('docs/'))
        continue;
      for (const name of names) {
        expect(
          new RegExp(`(?<![a-z0-9-])${name}(?![a-z0-9-])`).test(file.text),
          `${file.path} names ${name}`,
        ).toBe(false);
      }
    }
    // The README of the libraries folder, too ("Tokens and icons").
    const readme = readFileSync(join(ROOT, '../README.md'), 'utf8');
    for (const name of names) {
      expect(new RegExp(`(?<![a-z0-9-])${name}(?![a-z0-9-])`).test(readme), name).toBe(
        false,
      );
    }
    // A wildcard such as `label-large-*` or `elevation-2-*` names the removed family, too.
    const wildcard = new RegExp(
      `(?<![a-z0-9-])(?:${[...Object.keys(reference.typography), 'elevation-\\d'].join('|')})-\\*`,
    );
    for (const file of files) {
      if (file.text === undefined || !file.path.startsWith('docs/')) continue;
      expect(wildcard.test(file.text), `${file.path} names a removed family`).toBe(false);
    }
    expect(wildcard.test(readme), 'README').toBe(false);
  });

  it('every token is a wrapper with the $group of its family', () => {
    const groupOf = (name: string): string => {
      if (name === 'font-sans') return 'font';
      if (name.startsWith('corner-')) return 'shape';
      if (name.startsWith('state-')) return 'state';
      if (name.startsWith('elevation-')) return 'elevation';
      if (Object.keys(reference.typography).includes(name)) return 'typography';
      return 'color';
    };
    const groups = new Map<string, number>();
    for (const [name, entry] of Object.entries(tokenEntries)) {
      const wrapper = entry as { $value?: unknown; $group?: string };
      expect(wrapper.$value, name).toBeDefined();
      expect(wrapper.$group, name).toBe(groupOf(name));
      groups.set(groupOf(name), (groups.get(groupOf(name)) ?? 0) + 1);
    }
    expect(Object.fromEntries(groups)).toEqual({
      color: 49,
      typography: 15,
      shape: 11,
      elevation: 12,
      state: 7,
      font: 1,
    });
  });

  it('has a $description on the 48 color roles and the 15 scales, and none on the rest', () => {
    const described = Object.entries(tokenEntries)
      .filter(
        ([, e]) => typeof (e as { $description?: unknown }).$description === 'string',
      )
      .map(([n]) => n)
      .sort();
    expect(described).toEqual(
      [...Object.keys(reference.colors), ...Object.keys(reference.typography)].sort(),
    );
    expect(described).toHaveLength(63);
    for (const name of described) {
      const d = (tokenEntries[name] as { $description: string }).$description;
      expect(d.trim(), name).toBe(d);
      expect(d, name).not.toMatch(/\s{2,}|\[[A-Za-z]+\]/);
    }
  });

  it('the drawing reads the composites: no component has a loose font object or shadow built from tokens', () => {
    for (const file of files) {
      if (file.text === undefined || !file.path.startsWith('components/')) continue;
      const component = JSON.parse(file.text) as unknown;
      const visit = (node: unknown, path: string): void => {
        if (Array.isArray(node)) return node.forEach((v, i) => visit(v, `${path}[${i}]`));
        if (node === null || typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node)) {
          if (key === 'font' && value !== null && typeof value === 'object') {
            const font = value as Record<string, unknown>;
            // The whole composite, or (the conditional ones) each field a literal, an `$if`/`$switch`, or one field `<scale>.<field>`.
            const fieldOk = (f: string): boolean => {
              const field = font[f] as Record<string, unknown> | number | undefined;
              if (field === undefined || typeof field === 'number') return true;
              return (
                '$if' in field ||
                '$switch' in field ||
                (typeof field.$token === 'string' && field.$token.includes('.'))
              );
            };
            const fields = ['size', 'weight', 'lineHeight', 'letterSpacing'];
            expect(
              '$token' in font || fields.every(fieldOk),
              `${file.path} ${path}.font`,
            ).toBe(true);
          }
          if (key === 'shadow') {
            for (const item of Array.isArray(value) ? value : [value]) {
              expect(
                Object.keys(item as object),
                `${file.path} ${path}.shadow`,
              ).toContain('$token');
            }
          }
          visit(value, `${path}.${key}`);
        }
      };
      visit(component, '');
    }
  });
});

describe('Material 3 (Compose) library — ready-made sizes and window size classes (stage #1905, LA2)', () => {
  it('the four sizes fill the background with the background token', () => {
    expect(spec.containers?.map((c) => c.id)).toEqual([
      'phone',
      'phone-large',
      'tablet',
      'desktop',
    ]);
    for (const c of spec.containers ?? [])
      expect(c.background, c.id).toEqual({ $token: 'background' });
  });

  it('containerClasses is exactly the computed window set, and no size carries classes', () => {
    expect(spec.containerClasses).toEqual([
      {
        id: 'window',
        name: 'Window',
        by: 'width',
        classes: [
          { id: 'compact', name: 'Compact', below: 600 },
          { id: 'medium', name: 'Medium', below: 840 },
          { id: 'expanded', name: 'Expanded' },
        ],
      },
    ]);
    for (const c of spec.containers ?? []) expect(c.classes, c.id).toBeUndefined();
  });

  it('the window class of each size: compact for 360 and 412, medium for 800, expanded for 1440', () => {
    const set = spec.containerClasses?.[0];
    expect(set).toBeDefined();
    const byId = (id: string) => spec.containers?.find((c) => c.id === id);
    const classOf = (id: string) => computedClassOf(set!, byId(id)!.width)?.id;
    expect(classOf('phone')).toBe('compact');
    expect(classOf('phone-large')).toBe('compact');
    expect(classOf('tablet')).toBe('medium');
    expect(classOf('desktop')).toBe('expanded');
  });

  it('no type has appliesIn and containerClasses comes right after containers in the root order', () => {
    for (const t of types) expect(t.appliesIn, t.id).toBeUndefined();
    const keys = Object.keys(JSON.parse(readFileSync(join(ROOT, SPEC_FILE), 'utf8')));
    expect(keys.indexOf('containerClasses')).toBe(keys.indexOf('containers') + 1);
  });
});

describe('Material 3 (Compose) library — documents (stage #1905, LA3)', () => {
  const TOKEN_GROUPS = ['color', 'typography', 'shape', 'elevation', 'state'];

  it('documents is exactly foundations and conventions, right after the platforms in the root order', () => {
    expect(spec.documents).toEqual([
      {
        id: 'foundations',
        name: 'Foundations',
        doc: 'docs/foundations.md',
        topics: ['color', 'typography', 'states'],
      },
      {
        id: 'conventions',
        name: 'Conventions',
        doc: 'docs/conventions.md',
        topics: ['layout', 'components', 'alignment'],
      },
    ]);
    const keys = Object.keys(JSON.parse(readFileSync(join(ROOT, SPEC_FILE), 'utf8')));
    // the order of the root: `documents` comes right after `docRepos`, and the library has no `docRepos`
    expect(keys.indexOf('documents')).toBe(keys.indexOf('platforms') + 1);
    expect(keys).not.toContain('fieldModels');
  });

  it('both files exist, are not empty and are not reported as unreferenced', () => {
    for (const id of LIBRARY_DOCUMENTS)
      expect(text(`docs/${id}.md`).length, id).toBeGreaterThan(500);
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(
      report.warnings.filter((w) => /unreferenced/i.test(JSON.stringify(w))),
    ).toEqual([]);
  }, 120_000);

  it('foundations names in backticks every token of the color, typography, shape, elevation and state groups', () => {
    const body = text('docs/foundations.md');
    const names = Object.entries(tokenEntries)
      .filter(([, e]) => TOKEN_GROUPS.includes((e as { $group?: string }).$group ?? ''))
      .map(([name]) => name);
    expect(names.length).toBeGreaterThan(80);
    const missing = names.filter((name) => !body.includes('`' + name + '`'));
    expect(missing).toEqual([]);
  });

  it('foundations has the five sections of decision 8 and cites its sources', () => {
    const body = text('docs/foundations.md');
    for (const h of ['Color roles', 'Type scale', 'Shape', 'Elevation', 'State layers'])
      expect(body, h).toMatch(new RegExp(`^## ${h}$`, 'm'));
    expect(body).toContain(COMMIT);
    expect(body).toContain('material-components/material-web');
    expect(body).toContain('elevation/internal/_elevation.scss');
  });

  it('conventions holds the patterns that left the README, and the README only points to the two documents', () => {
    const body = text('docs/conventions.md');
    for (const h of [
      'Slots',
      'Scaffold by the child',
      'Size',
      'Alignment',
      'Icons',
      'Remote image',
      'Opt-in',
    ])
      expect(body, h).toMatch(new RegExp(`^## ${h}`, 'm'));
    const readme = readFileSync(join(__dirname, '../../libraries/README.md'), 'utf8');
    expect(readme).not.toContain('**Patterns.**');
    expect(readme).toContain('material3-compose/docs/foundations.md');
    expect(readme).toContain('material3-compose/docs/conventions.md');
  });
});

describe('Material 3 (Compose) library v2 icon set', () => {
  it('is a valid mapping-icons (the library validates with 0 errors and no warning but the pinned visual fields at the three levels)', () => {
    expect(iconSet.format).toBe('mapping-icons');
    expect(iconSet.formatVersion).toBe(3);
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    // The visual fields only the code uses are pinned by `material3VisualFields.test.ts` until F5 draws them all.
    expect(report.warnings.filter((w) => w.code !== 'library.fieldOnlyInCode')).toEqual(
      [],
    );
    expect(report.summary.level).toBe(3);
  }, 30_000);

  it('the icon node reads the field directly, every V1 icon is in the set, and what the components draw on their own too', () => {
    const iconComponent = JSON.parse(text('components/icon.json')) as {
      template: { children: { type: string; name: { $field?: string } }[] };
    };
    const node = iconComponent.template.children[0]!;
    expect(node.type).toBe('icon');
    expect(node.name).toEqual({ $field: 'imageVector' });
    for (const name of V1_ICONS) expect(iconSet.icons[snake(name)], name).toBeDefined();
    for (const name of SELF_DRAWN_ICONS) expect(iconSet.icons[name], name).toBeDefined();
  });

  it('an icon name outside the list becomes the placeholder, with the warning', () => {
    const catalog = sharedCatalog;
    const entry = findEntry(catalog, 'icon')!;
    const drawing = drawIn(catalog, entry, { imageVector: 'does_not_exist' }, 'light');
    expect(drawing.warnings.join('|')).toMatch(/unknown icon/);
  });
});

describe('components migrated in M1 (text, icon, divider, surface)', () => {
  it.each(MIGRATED)(
    '%s is format 4 to 7, with no literal color and no literal family',
    (id) => {
      const raw = text(`components/${id}.json`);
      const component = JSON.parse(raw) as Rec;
      expect([4, 5, 6, 7]).toContain(component.formatVersion);
      expect(raw).not.toMatch(/"family"/);
      // no #hex or rgb()/rgba() in the file (color only through `$token` or `none`; pure layout has no color)
      expect(raw).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(raw).not.toMatch(/rgba?\(/);
    },
  );

  it('text drops the family and uses the typography and color tokens', () => {
    const catalog = sharedCatalog;
    const entry = findEntry(catalog, 'text')!;
    const light = drawIn(
      catalog,
      entry,
      { text: 'Hello', style: 'titleMedium' },
      'light',
    );
    const dark = drawIn(catalog, entry, { text: 'Hello', style: 'titleMedium' }, 'dark');
    const textNode = (d: typeof light) => findText(d.root);
    expect(textNode(light)?.style.fontSize).toBe(16);
    expect(textNode(light)?.style.fontWeight).toBe(500);
    expect(textNode(light)?.style.lineHeight).toBe(24);
    expect(textNode(light)?.style.letterSpacing).toBe(0.2);
    expect(solid(textNode(light)?.fills ?? [])).toBe('#1D1B20');
    expect(solid(textNode(dark)?.fills ?? [])).toBe('#E6E0E9');
    expect(textNode(light)?.style.fontFamily).toMatch(/Roboto/);
  });

  it('surface changes color between light and dark and only applies tonal elevation over the surface color', () => {
    const catalog = sharedCatalog;
    const entry = findEntry(catalog, 'surface')!;
    const light = drawIn(
      catalog,
      entry,
      { color: 'surface', tonalElevation: 3 },
      'light',
    );
    const dark = drawIn(catalog, entry, { color: 'surface', tonalElevation: 3 }, 'dark');
    expect(solid(light.root.fills)).toBe('#FEF7FF');
    expect(solid(dark.root.fills)).toBe('#141218');
    const other = drawIn(
      catalog,
      entry,
      { color: 'primary', tonalElevation: 3 },
      'light',
    );
    expect(solid(other.root.fills)).toBe('#6750A4');
    const tonal = (d: typeof light) =>
      d.root.children.find((c) => c.name === 'tonal elevation');
    expect(tonal(other)?.visible ?? false).toBe(false);
    expect(tonal(light)?.visible).toBe(true);
  });
});

describe('Material 3 (Compose) library update with the numeric slider', () => {
  it('the slider break (enum → number) has a migration in every earlier version', () => {
    // Versions 1 to 5 had the same types; only the slider's `value`, `valueStart` and `valueEnd`
    // were `enum` in tenths. The current version declares them `number` and covers them with `fill-field`.
    const tenths = Array.from({ length: 11 }, (_, i) => String(i / 10));
    const previous = JSON.parse(JSON.stringify(spec)) as Spec;
    (previous as { version: number }).version = 5;
    (previous as { formatVersion: number }).formatVersion = 9;
    delete (previous as { migrations?: unknown }).migrations;
    for (const layer of previous.layers)
      for (const type of layer.annotationTypes)
        if (type.id === 'slider')
          type.fields = type.fields.map((f) =>
            ['value', 'valueStart', 'valueEndInclusive'].includes(f.key)
              ? ({
                  // version 5 still had the key `valueEnd`, renamed by the last migration
                  key: f.key === 'valueEndInclusive' ? 'valueEnd' : f.key,
                  type: 'enum',
                  options: tenths,
                  default: '0.5',
                } as typeof f)
              : f,
          );
    expect(missingMigrations(previous, spec)).toEqual([]);
    expect(spec.migrations?.map((m) => [m.from, m.to])).toEqual([
      [1, 22],
      [2, 22],
      [3, 22],
      [4, 22],
      [5, 22],
      [22, 23], // versions 24 (the Scaffold column) and 25 (#5511) have no migration step of their own
      [23, 27], // version 27 (B1 of #5493): weights move to the marking, `fill` → `fillMax*`, keys renamed
      [24, 27],
      [25, 27],
      [26, 27], // version 26 (C1 of #5619) has no migration step of its own
    ]);
    const report = validateLibrary({ files, specPath: SPEC_FILE, previous });
    expect(report.errors).toEqual([]);
  }, 30_000);
});

/** The notices of a type: the type's, its fields' and its table columns' (with the `ref` each one may use). */
function allNotices(): {
  where: string;
  type: string;
  kind: string;
  message: string;
  ref?: string;
}[] {
  const out: {
    where: string;
    type: string;
    kind: string;
    message: string;
    ref?: string;
  }[] = [];
  for (const t of types) {
    for (const n of t.notices ?? []) out.push({ where: t.id, type: t.id, ...n });
    for (const f of t.fields) {
      for (const n of f.notices ?? [])
        out.push({ where: `${t.id}.${f.key}`, type: t.id, ...n });
      for (const c of 'columns' in f ? (f.columns ?? []) : [])
        for (const n of c.notices ?? [])
          out.push({ where: `${t.id}.${f.key}.${c.key}`, type: t.id, ...n });
    }
  }
  return out;
}

describe('Material 3 (Compose) fidelity notices (C1 of #1134)', () => {
  it('every notice has a ref equal to the type doc or to a signature sheet of the type; those of the doc start with compose: and the pending ones cite an issue', () => {
    for (const n of allNotices()) {
      const t = typeOf(n.type);
      const sheets = new Set<string>();
      const compose = t.code?.compose;
      if (compose?.signature !== undefined) sheets.add(compose.signature);
      for (const c of Object.values(compose?.variants?.cases ?? {}))
        if (c.signature !== undefined) sheets.add(c.signature);
      expect(n.ref, `${n.where}: the notice has no ref`).toBeDefined();
      expect(
        n.ref === t.doc || sheets.has(n.ref ?? ''),
        `${n.where}: ref ${n.ref} is neither the doc (${t.doc}) nor a signature of the type`,
      ).toBe(true);
      if (n.ref === t.doc) {
        expect(
          n.message.startsWith('compose: '),
          `${n.where}: message without the compose: prefix`,
        ).toBe(true);
        if (n.kind === 'pending')
          expect(n.message, `${n.where}: pending of the doc without an issue`).toMatch(
            /#\d+/,
          );
      }
    }
  });

  it('snackbar.actionOnNewLine describes the 92 height of the code and tabs.style the 2 indicator of the secondary', () => {
    const on =
      typeOf('snackbar').fields.find((f) => f.key === 'actionOnNewLine')?.description ??
      '';
    expect(on).toContain('48 to 92');
    expect(on).not.toContain('48 to 68');
    const style =
      typeOf('tabs').fields.find((f) => f.key === 'composable')?.description ?? '';
    expect(style).toContain('secondary (2 indicator');
    expect(style).not.toContain('secondary (3');
  });

  it('the list-item no longer carries the free-content lambdas notice (notice 56, deleted by A3 of #5511)', () => {
    expect(typeOf('list-item').notices ?? []).not.toContainEqual({
      kind: 'diverges',
      message: LIST_ITEM_NOTICE,
      ref: 'docs/list-item.md',
    });
  });

  it('no type has a weight field (it is the marking’s) and no component declares the root key (B1)', () => {
    for (const t of types) {
      expect(
        t.fields.map((f) => f.key),
        `${t.id} weight field`,
      ).not.toContain('weight');
      const component = (t as { component?: string }).component;
      if (component === undefined) continue;
      const body = JSON.parse(text(component)) as { weight?: unknown };
      expect(body.weight, `${t.id} root weight`).toBeUndefined();
    }
    for (const t of types)
      expect(
        (t.notices ?? []).filter((n) => /weight/.test(n.message) && n.ref === t.doc),
        `${t.id} must not carry the weight notice`,
      ).toEqual([]);
  });
});

describe('Material 3 (Compose) library: the update from the previous version', () => {
  it('the package at version n passes the update from version n - 1 with no contract error (the check is relative)', () => {
    // Notices and descriptions are outside the version contract (`diffSpecs` ignores them): the `previous` is the same
    // specialization one version below, without migrations or notices.
    const previous = JSON.parse(JSON.stringify(spec)) as Spec;
    (previous as { version: number }).version = spec.version - 1;
    delete (previous as { migrations?: unknown }).migrations;
    for (const layer of previous.layers)
      for (const type of layer.annotationTypes) {
        delete (type as { notices?: unknown }).notices;
        for (const f of type.fields) delete (f as { notices?: unknown }).notices;
      }
    expect(missingMigrations(previous, spec)).toEqual([]);
    const report = validateLibrary({ files, specPath: SPEC_FILE, previous });
    expect(report.errors).toEqual([]);
  }, 30_000);
});

describe('MC5 (#1033): every example draws without warnings at the size and at the fitted size', () => {
  const catalog = buildCatalog(files);
  const cases = ALL_TYPES.flatMap((id) => {
    const entry = findEntry(catalog, id)!;
    return entry.examples.map((example) => ({
      id,
      name: example.name,
      values: example.values ?? {},
    }));
  });

  it.each(['light', 'dark'] as const)(
    'each example, at the size and at the fitted size, without warnings (%s)',
    (mode) => {
      expect(cases.length).toBeGreaterThan(100);
      for (const { id, name, values } of cases) {
        const entry = findEntry(catalog, id)!;
        const atSize = drawIn(catalog, entry, values, mode);
        expect(atSize.warnings, `${id} / ${name} at size`).toEqual([]);
        const fitted = drawFitted(id, values, mode);
        expect(
          fitted.drawing.warnings,
          `${id} / ${name} at ${fitted.box.width}×${fitted.box.height}`,
        ).toEqual([]);
      }
    },
  );
});

// R5 (#1110, decisions 16 and 20 of #1096): Material 3 adopts the reading direction and the anchor.
describe('reading direction and anchor in the Material 3 (Compose) library (R5, #1110)', () => {
  const autoMirrored = new Set<string>(
    (autoMirroredFixture as { names: string[] }).names,
  );
  const pascal = (name: string): string =>
    name
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('');
  const catalog = buildCatalog(files);

  it('the icon set is formatVersion 3 (mirror and fillRule) and the specialization is at least at version 18', () => {
    expect(iconSet.formatVersion).toBe(3);
    expect(spec.version).toBeGreaterThanOrEqual(18);
  });

  it('every androidx AutoMirrored icon has mirror: true in the set, and no other does', () => {
    const marked: string[] = [];
    for (const [name, icon] of Object.entries(iconSet.icons)) {
      const expected = autoMirrored.has(pascal(name));
      expect(icon.mirror === true, `${name}: mirror`).toBe(expected);
      if (!expected) expect(icon.mirror, `${name}: without the key`).toBeUndefined();
      if (expected) marked.push(name);
    }
    for (const name of [
      ...['arrow_back', 'arrow_forward', 'keyboard_arrow_left', 'keyboard_arrow_right'],
      ...['list', 'send', 'help'],
    ])
      expect(marked, name).toContain(name);
    expect(marked.length).toBeGreaterThanOrEqual(24);
  });

  /** The instance's anchor (units): the center relative to the box and the logical side. */
  const anchorOf = (
    side: 'top' | 'bottom' | 'start' | 'end',
    centerX: number,
    centerY: number,
  ) => ({ side, centerX, centerY, width: 40, height: 40 });

  type Values = Parameters<typeof instantiate>[1];
  function drawWith(
    id: string,
    values: Values,
    extra: {
      mode?: 'light' | 'dark';
      direction?: 'ltr' | 'rtl';
      anchor?: ReturnType<typeof anchorOf>;
      box?: { width: number; height: number };
    } = {},
  ) {
    const entry = findEntry(catalog, id)!;
    const component = entry.component!;
    const box = { x: 0, y: 0, ...(extra.box ?? component.size) };
    const result = instantiate(
      component,
      { ...defaultValues(entry.type), ...values },
      box,
      {
        ...instantiateOptions(catalog, extra.mode ?? 'light'),
        ...(extra.direction === undefined ? {} : { direction: extra.direction }),
        ...(extra.anchor === undefined ? {} : { anchor: extra.anchor }),
      },
    );
    const boxes = absoluteBoxes(result.root);
    const nodes = [...walk(result.root)];
    return { ...result, boxes, nodes, box };
  }

  /** The visible arrows drawn by the tooltip. */
  const carets = (drawn: ReturnType<typeof drawWith>) =>
    drawn.nodes.filter((n) => n.name === 'caret' && n.visible);

  describe('the anchored tooltip draws the arrow under the center of the anchor', () => {
    // The 120 × 24 plain tooltip and the 40 × 40 anchor 4 apart (Compose's spacing).
    const W = 120;
    const H = 24;
    const box = { width: W, height: H };
    const cases = [
      {
        side: 'top',
        anchor: anchorOf('top', 50, H + 4 + 20),
        x: 50 - 8,
        y: H,
        w: 16,
        h: 8,
      },
      {
        side: 'bottom',
        anchor: anchorOf('bottom', 70, -4 - 20),
        x: 70 - 8,
        y: -8,
        w: 16,
        h: 8,
      },
      {
        side: 'start',
        anchor: anchorOf('start', W + 4 + 20, 10),
        x: W,
        y: 10 - 8,
        w: 8,
        h: 16,
      },
      {
        side: 'end',
        anchor: anchorOf('end', -4 - 20, 16),
        x: -8,
        y: 16 - 8,
        w: 8,
        h: 16,
      },
    ] as const;

    it.each(cases)(
      'side $side (ltr): the 16 × 8 arrow on the edge facing the anchor, at its center',
      ({ anchor, x, y, w, h }) => {
        const drawn = drawWith('tooltip', { text: 'Help' }, { anchor, box });
        expect(drawn.warnings).toEqual([]);
        const [caret, ...rest] = carets(drawn);
        expect(rest).toEqual([]);
        const at = drawn.boxes.get(caret!.id)!;
        expect({ x: at.x, y: at.y, w: caret!.width, h: caret!.height }).toEqual({
          x,
          y,
          w,
          h,
        });
        expect(caret!.type).toBe('path');
      },
    );

    it('in rtl, start and end swap edges and the arrow flips to keep pointing at the anchor', () => {
      const start = drawWith(
        'tooltip',
        { text: 'Help' },
        { anchor: cases[2].anchor, box, direction: 'rtl' },
      );
      const end = drawWith(
        'tooltip',
        { text: 'Help' },
        { anchor: cases[3].anchor, box, direction: 'rtl' },
      );
      // `start` in rtl: the anchor is to the left of the tooltip, and the arrow comes out of the left edge.
      const startCaret = carets(start)[0]!;
      const endCaret = carets(end)[0]!;
      const horizontalExtent = (n: typeof startCaret) => {
        const tx = n.transform[4];
        return n.transform[0] < 0 ? [tx - n.width, tx] : [tx, tx + n.width];
      };
      expect(horizontalExtent(startCaret)).toEqual([-8, 0]);
      expect(horizontalExtent(endCaret)).toEqual([W, W + 8]);
      // Mirrored (rtl): the horizontal scale is negative on both.
      expect(startCaret.transform[0]).toBeLessThan(0);
      expect(endCaret.transform[0]).toBeLessThan(0);
    });

    it('in rtl, top and bottom follow the physical center of the anchor (the x of the pseudo-field does not mirror)', () => {
      for (const anchorCase of [cases[0], cases[1]]) {
        const ltr = drawWith(
          'tooltip',
          { text: 'Help' },
          { anchor: anchorCase.anchor, box },
        );
        const rtl = drawWith(
          'tooltip',
          { text: 'Help' },
          { anchor: anchorCase.anchor, box, direction: 'rtl' },
        );
        const at = (d: typeof ltr) => d.boxes.get(carets(d)[0]!.id)!;
        expect(at(rtl).x, anchorCase.side).toBe(at(ltr).x);
        expect(at(rtl).y, anchorCase.side).toBe(anchorCase.y);
        expect(carets(rtl)[0]!.transform[0]).toBeGreaterThan(0);
        expect(rtl.warnings).toEqual([]);
      }
    });

    it('without an anchor, no arrow, and no warning (as today)', () => {
      const drawn = drawWith('tooltip', { text: 'Help' }, { box });
      expect(carets(drawn)).toEqual([]);
      expect(drawn.warnings).toEqual([]);
    });

    it('the rich tooltip also gets the arrow, in the card color, in light and dark', () => {
      for (const mode of ['light', 'dark'] as const) {
        const drawn = drawWith(
          'tooltip',
          { composable: 'RichTooltip', text: 'Rich tooltip text', title: 'Title' },
          { anchor: cases[0].anchor, box: { width: 200, height: 80 }, mode },
        );
        expect(drawn.warnings, mode).toEqual([]);
        const [caret] = carets(drawn);
        expect(caret, mode).toBeDefined();
        const tokens = resolveTokens(spec.tokens, {}, mode);
        expect(solid(caret!.fills), mode).toBe(tokens['surface-container']);
      }
    });

    it('the plain arrow is inverse-surface and follows the center of the anchor off the center of the tooltip', () => {
      const drawn = drawWith(
        'tooltip',
        { text: 'Help' },
        { anchor: anchorOf('top', 100, 48), box },
      );
      const [caret] = carets(drawn);
      expect(drawn.boxes.get(caret!.id)!.x).toBe(100 - 8);
      expect(solid(caret!.fills)).toBe(
        resolveTokens(spec.tokens, {}, 'light')['inverse-surface'],
      );
    });
  });

  describe('anchor on the root of the tooltip, the badge and the dropdown-menu (the numbers of the commit)', () => {
    const rootAnchor = (id: string) => findEntry(catalog, id)!.component!.anchor;

    it('tooltip: top/center, 4 of spacing (SpacingBetweenTooltipAndAnchor)', () => {
      expect(rootAnchor('tooltip')).toEqual({
        side: 'top',
        align: 'center',
        offset: { main: 4, cross: 0 },
        flip: true,
      });
    });

    it('badge: end/start, the offset follows `style` (BadgeOffset; the counter 12 and 14)', () => {
      const file = findEntry(catalog, 'badge')!.component!;
      expect(componentAnchorDefaults(file, 1, { composable: 'TopAppBar' })).toMatchObject(
        {
          side: 'end',
          align: 'start',
          offset: { main: -6, cross: 0 },
        },
      );
    });

    it('dropdown-menu: bottom/start, no offset (DropdownMenu offset 0, 0)', () => {
      expect(rootAnchor('dropdown-menu')).toEqual({
        side: 'bottom',
        align: 'start',
        offset: { main: 0, cross: 0 },
        flip: true,
      });
    });

    it('the three defaults come out in pixels through the density of the container', () => {
      const file = findEntry(catalog, 'tooltip')!.component!;
      expect(componentAnchorDefaults(file, 3).offset).toEqual({ main: 12, cross: 0 });
    });
  });

  describe('the rtl screen: top-app-bar, list-item and icon arrow-back draw mirrored', () => {
    /** The horizontal `transform` of the first path of the `name` icon. */
    const iconScale = (drawn: ReturnType<typeof drawWith>, name: string): number => {
      const group = drawn.nodes.find((n) => n.type === 'group' && n.name === name) as
        { children: { transform: number[] }[] } | undefined;
      expect(group, `icon ${name}`).toBeDefined();
      return group!.children[0]!.transform[0]!;
    };

    it('the ArrowBack icon flips in rtl and not in ltr', () => {
      const values = { imageVector: 'arrow_back', contentDescription: 'Back' };
      expect(iconScale(drawWith('icon', values), 'arrow_back')).toBeGreaterThan(0);
      expect(
        iconScale(drawWith('icon', values, { direction: 'rtl' }), 'arrow_back'),
      ).toBeLessThan(0);
    });

    it('the rtl top-app-bar mirrors the back arrow and keeps it in ltr', () => {
      const values = {
        title: 'Profile',
        composable: 'CenterAlignedTopAppBar',
        navigationIcon: 'arrow_back',
      };
      expect(iconScale(drawWith('top-app-bar', values), 'arrow_back')).toBeGreaterThan(0);
      const rtl = drawWith('top-app-bar', values, { direction: 'rtl' });
      expect(iconScale(rtl, 'arrow_back')).toBeLessThan(0);
      expect(rtl.warnings).toEqual([]);
    });

    it('the rtl list-item flips the trailing chevron and puts the leading icon on the right', () => {
      const values = {
        headlineContent: 'Meeting',
        leadingContentIcon: 'date_range',
        trailingContentIcon: 'keyboard_arrow_right',
      };
      const ltr = drawWith('list-item', values);
      const rtl = drawWith('list-item', values, { direction: 'rtl' });
      expect(iconScale(ltr, 'keyboard_arrow_right')).toBeGreaterThan(0);
      expect(iconScale(rtl, 'keyboard_arrow_right')).toBeLessThan(0);
      const lead = (d: typeof ltr) =>
        d.boxes.get(d.nodes.find((n) => n.name === 'date_range')!.id)!.x;
      expect(lead(ltr)).toBeLessThan(ltr.box.width / 2);
      expect(lead(rtl)).toBeGreaterThan(rtl.box.width / 2);
      expect(rtl.warnings).toEqual([]);
    });

    it('the "Back" example of the icon and the top-app-bar one exist and cover the back arrow', () => {
      const icon = typeOf('icon').examples?.find((e) => e.name === 'Back');
      expect(icon?.values).toMatchObject({ imageVector: 'arrow_back' });
      const bar = typeOf('top-app-bar').examples?.some(
        (e) => (e.values as Record<string, unknown>)?.navigationIcon === 'arrow_back',
      );
      expect(bar).toBe(true);
    });
  });

  describe('every example draws without warnings in light and dark, in ltr and in rtl', () => {
    const cases = ALL_TYPES.flatMap((id) =>
      (findEntry(catalog, id)?.examples ?? []).map((example) => ({
        id,
        name: example.name,
        values: (example.values ?? {}) as Values,
      })),
    );

    it.each([
      ['light', 'ltr'],
      ['light', 'rtl'],
      ['dark', 'ltr'],
      ['dark', 'rtl'],
    ] as const)('mode %s, direction %s', (mode, direction) => {
      expect(cases.length).toBeGreaterThan(100);
      for (const { id, name, values } of cases) {
        const drawn = drawWith(id, values, { mode, direction });
        expect(drawn.warnings, `${id} / ${name}`).toEqual([]);
      }
    });
  });
});

describe('Material 3 (Compose) library: preview text of the text field', () => {
  it('draws the label in English, like the specialization (R9: "Name", not "Nome")', () => {
    const entry = files.find((f) => f.path.endsWith('components/text-field.json'));
    const component = JSON.parse(entry?.text ?? '{}') as { preview?: { label?: string } };
    expect(component.preview?.label).toBe('Name');
  });
});

describe('Material 3 (Compose) hand-written notices reviewed in CP4 (#3305)', () => {
  type Mode = 'light' | 'dark';
  const MODES: readonly Mode[] = ['light', 'dark'];
  type Vals = Parameters<typeof instantiate>[1];
  const vals = (v: Record<string, unknown>): Vals => v as unknown as Vals;

  /** A notice the review changed: rewritten (`neu` is the new text) or removed (no `neu`). */
  const CHANGED: { type: string; field?: string; old: string; neu?: string }[] = [
    {
      type: 'scaffold',
      old: 'compose: the drawing paints only the background and content area; mark `topBar`, `bottomBar`, `snackbarHost` and the FAB as child markings where they sit (the FAB position is not drawn).',
      neu: 'compose: the drawing paints only the background; mark `topBar`, `bottomBar`, `snackbarHost` and the FAB as child markings where they sit',
    },
    {
      type: 'surface',
      field: 'tonalElevation',
      old: 'compose: the tonal elevation overlay is tabled for whole dp values 1 to 12; any other value is drawn as 0.14, so use a whole dp to match Compose',
    },
    {
      type: 'column',
      old: 'compose: children taller than the Column are shrunk by its constraints, while the drawing cuts what goes past the box; mark children that fit inside the Column',
      neu: 'compose: children taller than the Column are shrunk in Compose but cut by the drawing; mark children that fit, or use Fit to materialization (`fit_marking`)',
    },
    {
      type: 'lazy-vertical-grid',
      old: 'compose: a child keeps its own size at the start of its cell, while Compose limits it to the cell width; resize each child marking to fill the column.',
      neu: "compose: Compose fixes each child to the cell width, the drawing keeps the child's own size at the cell start; resize each child marking to the column width",
    },
    {
      type: 'flow-row',
      old: 'compose: rows always stack from the top (`verticalArrangement` has no effect beyond `verticalSpacing`) and children beyond `maxLines` rows are not drawn; mark only what fits.',
      neu: 'compose: rows always stack from the top and children beyond `maxLines` stay drawn (Compose hides them); mark only what fits',
    },
    {
      type: 'top-app-bar',
      old: 'compose: the starting size is the large bar (152); after changing `style` use Fit to materialization (`fit_marking`) to resize the marking to 64, 112 or 152, otherwise the leftover shows only the background',
      neu: 'compose: changing `composable` does not resize the marking (64 small and center, 112 medium, 152 large); use Fit to materialization (`fit_marking`)',
    },
    {
      type: 'top-app-bar',
      old: 'compose: the drawing ignores expandedHeight and collapsedHeight and draws the subtitle only in style small; size the marking with Fit to materialization (`fit_marking`) instead',
      neu: 'compose: the subtitle draws only in `TopAppBar` and is internal API here',
    },
    {
      type: 'text-field',
      field: 'placeholder',
      old: 'compose: the drawing shows the placeholder with the minimized label; in Compose the placeholder only appears with focus, and unfocused and empty the label stays expanded',
      neu: 'compose: the placeholder is drawn with the minimized label even unfocused; Compose does it only focused, unless `Attached(alwaysMinimize = true)`',
    },
    {
      type: 'checkbox',
      old: 'compose: the error state (`SelectedError*` colors) and the custom color fields (`checkedColor`, `uncheckedColor`, `checkmarkColor`, disabled ones) are not drawn; check them on screen',
    },
    {
      type: 'list-item',
      old: 'compose: the type draws no divider between items; mark a divider separately (`HorizontalDivider`) where the screen has one.',
    },
    {
      type: 'bottom-sheet',
      old: 'compose: a `ListItem` without `colors` paints a `surface` strip, slightly lighter than the sheet; to hide it pass `ListItemDefaults.colors(containerColor = Color.Transparent)` (no field for it)',
    },
    {
      type: 'icon-button',
      field: 'shape',
      old: 'compose: the drawing ignores `shape` and `width` (they only go to the code); the button always draws the standard 40 dp round container, so mark that size.',
    },
    {
      type: 'icon-toggle-button',
      field: 'shape',
      old: 'compose: the drawing ignores `shape` and `width` (they only go to the code) and the checked shape of Material expressive; it always draws the standard 40 dp round container.',
    },
    {
      type: 'segmented-button',
      old: 'compose: a segment too narrow for "check + label" shows the label on one line cut with an ellipsis; Compose does not truncate, so mark the row wide enough or shorten the labels.',
    },
    {
      type: 'slider',
      field: 'steps',
      old: 'compose: with very many steps (under 1 px between ticks or over 1000) the drawing replaces the ticks by a 4 px strip per segment; use fewer steps to see the ticks',
      neu: 'compose: with many steps the ticks stop fitting (under 4 px apart they are packed 4 px apart past the box, under 1 px a strip); use fewer steps.',
    },
    {
      type: 'date-picker',
      old: "compose: the calendar always reserves 6 rows (512 high); the drawing hugs the month's 4, 5 or 6 rows, so a box of 512 shows empty space below; crop to the real month",
      neu: "compose: the calendar always reserves 6 rows (512 high in single); the drawing hugs the month's 4 to 6 rows (416, 464, 512 by `fit_marking`); mark 512 to match",
    },
    {
      type: 'time-picker',
      old: 'compose: the drawing reserves 72 at the bottom for the TimePickerDialog actions row (mode toggle, cancel, confirm), which is not drawn; the TimePicker alone has no such row',
    },
    {
      type: 'time-picker',
      old: 'compose: a number half covered by the selector handle is half on-primary and half on-surface, and a value with no number under it (10:37) shows pieces of 35 and 40, unlike Compose',
    },
    {
      type: 'badge',
      field: 'content',
      old: 'compose: the drawing applies no limit to the counter text; write the already truncated text (for example `99+`) in `content`',
    },
    {
      type: 'tooltip',
      old: 'compose: the caret is drawn only with an anchor, under its center and not clamped to the card, and the tip enters the anchor by 4; use a main offset of 8 to just touch it',
    },
    {
      type: 'tooltip',
      field: 'action',
      old: 'compose: the drawing assumes the default TextButton (40 high, 12 padding) for the action; an action of another size or content is not drawn, so pass it in code',
      neu: "compose: Compose lays the rich tooltip's action out 48 high (touch target), the drawing 40, so it is 8 taller there; other content is not drawn, pass it in code",
    },
    {
      type: 'progress-indicator',
      old: 'compose: `color`, `gapSize` and `strokeWidth` only go into the code; the drawing keeps the default color, gap and thickness, so check them on screen.',
    },
    {
      type: 'progress-indicator',
      field: 'strokeCap',
      old: 'compose: on the circular the drawing ignores the cap in the arc ends and the gap, so `Butt` shows a smaller gap than Compose; check the circular gap on screen.',
    },
    {
      type: 'secure-text-field',
      old: 'compose: the fitted height counts one line of `supportingText`, so a two-line one overflows the box; mark the field taller (and the hint shows with the minimized label).',
      neu: 'compose: a two-line `supportingText` overflows the box (mark it taller) and the hint is drawn minimized, which Compose does only when focused',
    },
    {
      type: 'alert-dialog',
      old: 'compose: `title`, `text` and `icon` accept any composable and the text scrolls when taller than the window; the drawing shows only text and an icon from the set, with no scroll',
      neu: 'compose: `title`, `text` and `icon` accept any composable and scroll only with `verticalScroll`; the drawing grows with the text and draws only text and an icon',
    },
    {
      type: 'navigation-rail',
      old: 'compose: the drawing has no scrim, header, rail button or modal elevation (`modal-wide` draws only the sheet); mark them as separate markings and pass `header` in the code.',
      neu: 'compose: the drawing has no scrim or `header`, and `ModalWideNavigationRail` draws only the sheet; mark them as separate markings and pass `header` in the code.',
    },
    {
      type: 'short-navigation-bar-item',
      field: 'iconPosition',
      old: 'compose: with `Start` and 5 or 6 items the pill is wider than its item and overflows it (the drawing neither clips nor abbreviates); use the icon on top or fewer items.',
      neu: 'compose: with `Start` the pill is the label plus 60 wide and overflows its item when the label exceeds item width minus 60; Compose wraps it; shorten labels',
    },
    {
      type: 'navigation-drawer',
      old: "compose: the sheet takes the marking's width, while Compose keeps it between 240 and 360; mark a width in that range, and the scrim is not drawn (mark it separately if needed).",
      neu: "compose: the sheet takes the marking's width, Compose's is 360 by default (`sizeIn` 240 to 360): mark 360 or pass `Modifier.width`; the scrim is not drawn",
    },
    {
      type: 'tabs',
      old: 'compose: the drawing paints unselected tabs on-surface-variant; Compose only does so if you pass selectedContentColor and unselectedContentColor, otherwise all tabs share one color',
    },
    {
      type: 'carousel',
      old: 'compose: with a width slightly above `preferredItemWidth` Compose may shrink to several large items plus medium and small ones, while the drawing keeps a single large item; check the layout on screen',
      neu: 'compose: just above `preferredItemWidth` (to ~1.15x) the first item can collapse to 0 wide; near 1.5x Compose shows two large, a medium, a small; check it',
    },
    {
      type: 'carousel',
      old: 'compose: the drawing is the unscrolled state: centered-hero shows the large item centered (Compose snaps it to the start at scroll 0) and uncontained shows the cut item at full width (Compose masks it)',
      neu: 'compose: the drawing is the unscrolled state: centered-hero centers the large item (Compose snaps it to the start), uncontained shows the remaining edge item',
    },
    {
      type: 'swipe-to-dismiss',
      old: 'compose: the content takes any composable (a Card, a ListItem with icons), but the type only draws a ListItem with title and supporting text; pass the real content in code',
      neu: 'compose: the content takes any composable, but the type draws only a ListItem (title, supporting text); mark the real content as a child in `content`.',
    },
  ];

  describe('notice text', () => {
    it.each(
      CHANGED.map(
        (row, i) =>
          [
            `${row.type}${row.field === undefined ? '' : `.${row.field}`} #${i + 1}: ${row.neu === undefined ? 'removed' : 'rewritten'}`,
            row,
          ] as const,
      ),
    )('%s', (_name, { type, field, old, neu }) => {
      const t = typeOf(type);
      const f = field === undefined ? undefined : t.fields.find((x) => x.key === field);
      if (field !== undefined)
        expect(f, `${type}.${field}: the field exists`).toBeDefined();
      const place = field === undefined ? type : `${type}.${field}`;
      const notices = (field === undefined ? t.notices : f?.notices) ?? [];
      if (neu === undefined) {
        expect(
          notices.filter((n) => n.message.startsWith(old.slice(0, 50))),
          `${place}: the removed notice is still there`,
        ).toEqual([]);
        return;
      }
      expect(
        notices.filter(
          (n) => n.kind === 'diverges' && n.ref === t.doc && n.message === neu,
        ),
        `${place}: the rewritten notice is missing or repeated`,
      ).toHaveLength(1);
      expect(
        notices.filter((n) => n.message === old),
        `${place}: the old notice text is still there`,
      ).toEqual([]);
    });
  });

  describe('what the drawing really does', () => {
    const kid = (width: number, height: number, x = 0, y = 0) => ({
      box: { x, y, width, height },
    });
    const entryOf = (id: string) => findEntry(sharedCatalog, id)!;
    const named = (root: SceneNode, name: string): SceneNode[] =>
      [...walk(root)].filter((n) => n.visible && n.name === name);
    const texts = (root: SceneNode, name: string): TextNode[] =>
      named(root, name).filter((n): n is TextNode => n.type === 'text');
    const first = (root: SceneNode, name: string): SceneNode => {
      const found = named(root, name)[0];
      if (found === undefined) throw new Error(`node ${name} missing`);
      return found;
    };
    /** Draws the type on a marking with the given box (not the component's own size). */
    const drawAtBox = (
      id: string,
      values: Record<string, unknown>,
      mode: Mode,
      box: { width: number; height: number },
    ) => {
      const entry = entryOf(id);
      return instantiate(
        entry.component!,
        { ...defaultValues(entry.type), ...vals(values) },
        { x: 0, y: 0, ...box },
        instantiateOptions(sharedCatalog, mode),
      );
    };
    const itemsOf = (labels: string[], extra: Record<string, unknown> = {}) =>
      labels.map((label, i) => ({
        label,
        icon: 'home',
        selected: i === 0 ? 'true' : 'false',
        ...extra,
      }));
    const rounded = (n: number) => Math.round(n * 10) / 10;

    it('scaffold: paints only the background; the FAB slot box follows floatingActionButtonPosition', () => {
      const entry = entryOf('scaffold');
      const fab = (pos: string, mode: Mode) => {
        const { root } = drawIn(
          sharedCatalog,
          entry,
          vals({ floatingActionButtonPosition: pos }),
          mode,
        );
        expect(root.children.every((c) => c.type === 'unknown')).toBe(true);
        expect(root.fills).toHaveLength(1);
        return slotBoxesOfScene(root).get('floatingActionButton');
      };
      for (const mode of MODES) {
        expect(fab('Start', mode)).toMatchObject({ x: 16, y: 648 });
        expect(fab('Center', mode)).toMatchObject({ x: 152, y: 648 });
        expect(fab('End', mode)).toMatchObject({ x: 288, y: 648 });
        expect(fab('EndOverlay', mode)).toMatchObject({ x: 288, y: 728 });
      }
    });

    it('surface: tonalElevation 0 and empty draw no overlay, any dp above 0 draws Compose’s formula', () => {
      const entry = entryOf('surface');
      const opacity = (v: Record<string, unknown>, mode: Mode) =>
        [
          ...walk(
            drawIn(sharedCatalog, entry, vals({ color: 'surface', ...v }), mode).root,
          ),
        ].find((n) => n.name === 'tonal elevation')?.opacity;
      for (const mode of MODES) {
        expect(opacity({}, mode)).toBe(0);
        expect(opacity({ tonalElevation: 0 }, mode)).toBe(0);
        for (const value of [1, 1.5, 12, 24]) {
          expect(
            opacity({ tonalElevation: value }, mode),
            `tonalElevation ${value}`,
          ).toBeCloseTo((4.5 * Math.log(value + 1) + 2) / 100, 4);
        }
      }
    });

    it('column: the slot cuts what goes past the box and the component hugs the content (Fit to materialization grows it)', () => {
      const entry = entryOf('column');
      const values = { ...defaultValues(entry.type), verticalArrangementSpacedBy: 8 };
      for (const mode of MODES) {
        const { root } = drawIn(sharedCatalog, entry, values, mode);
        const slot = slotsOfScene(root).get('')!;
        expect(slot.clip).toBe(true);
        const layout = resolveSlotLayout(findSlot(entry.component!)!, values);
        const extent = contentExtent(layout, [kid(100, 150), kid(100, 150)], null);
        expect(extent.height).toBe(308);
        expect(extent.height).toBeGreaterThan(slot.box.height);
      }
      // LA4: `wrap` (the default) is the `hug` content size; `fill` and `fixed` follow the option.
      expect(resolveSizing(entry.component!, { height: 'wrap' }).height.spec).toBe('hug');
    });

    it('lazy-vertical-grid: a child keeps its own size at the start of its cell', () => {
      const entry = entryOf('lazy-vertical-grid');
      const values = {
        ...defaultValues(entry.type),
        horizontalArrangementSpacedBy: 8,
        contentPaddingHorizontal: 16,
        contentPaddingVertical: 16,
      };
      for (const mode of MODES) {
        const { root } = drawIn(sharedCatalog, entry, values, mode);
        const layout = resolveSlotLayout(findSlot(entry.component!)!, values);
        const boxes = layoutChildren(slotsOfScene(root).get('')!.box, layout, [
          kid(80, 40),
          kid(250, 60),
          kid(100, 24),
        ]);
        // Two 160 wide cells (360 - 2 x 16 padding - 8 gap, over 2): the second one starts at x = 184.
        expect(boxes.map((b) => [b.x, b.width])).toEqual([
          [16, 80],
          [184, 250],
          [16, 100],
        ]);
      }
    });

    it('flow-row: children beyond maxLines are not clipped and verticalArrangement does not move the rows', () => {
      const entry = entryOf('flow-row');
      const lay = (extra: Record<string, unknown>, mode: Mode) => {
        const values = { ...defaultValues(entry.type), maxLines: 1, ...extra };
        const { root } = drawIn(sharedCatalog, entry, values, mode);
        const slot = slotsOfScene(root).get('')!;
        const kids = [
          kid(100, 30),
          kid(100, 30),
          kid(100, 30),
          kid(100, 30, 9, 90),
          kid(100, 30, 11, 95),
        ];
        const boxes = layoutChildren(
          slot.box,
          resolveSlotLayout(findSlot(entry.component!)!, values),
          kids,
        );
        return { slot, boxes };
      };
      for (const mode of MODES) {
        const top = lay({}, mode);
        expect(top.boxes.slice(0, 3).map((b) => b.y)).toEqual([0, 0, 0]);
        expect(top.boxes.slice(3)).toEqual([
          { x: 9, y: 90, width: 100, height: 30 },
          { x: 11, y: 95, width: 100, height: 30 },
        ]);
        expect(top.slot.clip).toBe(false);
        expect(lay({ verticalArrangement: 'Bottom' }, mode).boxes).toEqual(top.boxes);
      }
    });

    it('top-app-bar: the component size is 152 and the style changes the fitted height', () => {
      const entry = entryOf('top-app-bar');
      expect(entry.component!.size).toEqual({ width: 412, height: 152 });
      const expected = {
        TopAppBar: 64,
        CenterAlignedTopAppBar: 64,
        MediumTopAppBar: 112,
        LargeTopAppBar: 152,
      };
      for (const mode of MODES) {
        const d = drawIn(
          sharedCatalog,
          entry,
          vals({ title: 'Home', composable: 'TopAppBar' }),
          mode,
        );
        expect([d.root.width, d.root.height]).toEqual([412, 152]);
        expect(first(d.root, 'bar').height).toBe(64);
        for (const [composable, height] of Object.entries(expected)) {
          const fitted = drawFitted('top-app-bar', { title: 'Home', composable }, mode);
          expect(fitted.box.height, `${composable} ${mode}`).toBe(height);
        }
      }
    });

    it('top-app-bar: scrolledContainerColor changes nothing and the subtitle only shows in small', () => {
      const entry = entryOf('top-app-bar');
      const composables = [
        'TopAppBar',
        'CenterAlignedTopAppBar',
        'MediumTopAppBar',
        'LargeTopAppBar',
      ];
      for (const mode of MODES) {
        for (const composable of composables) {
          const plain = { title: 'Home', composable, subtitle: 'Inbox' };
          const scrolled = { ...plain, scrolledContainerColor: 'error' };
          expect(
            JSON.stringify(drawIn(sharedCatalog, entry, vals(scrolled), mode).root),
            `${composable} ${mode}`,
          ).toBe(JSON.stringify(drawIn(sharedCatalog, entry, vals(plain), mode).root));
          const subtitle = named(
            drawIn(sharedCatalog, entry, vals(plain), mode).root,
            'subtitle',
          );
          expect(subtitle.length > 0, `${composable} ${mode}: subtitle drawn`).toBe(
            composable === 'TopAppBar',
          );
        }
      }
    });

    it('text-field: the placeholder is drawn with the minimized label even unfocused', () => {
      const entry = entryOf('text-field');
      const label = (root: SceneNode) => texts(root, 'label')[0]!;
      for (const mode of MODES) {
        const bare = drawIn(sharedCatalog, entry, vals({ label: 'Name' }), mode);
        expect(label(bare.root).style.fontSize).toBe(16);
        const hinted = drawIn(
          sharedCatalog,
          entry,
          vals({ label: 'Name', placeholder: 'Your name' }),
          mode,
        );
        expect(label(hinted.root).style.fontSize).toBe(12);
        expect(texts(hinted.root, 'hint').map((n) => n.text)).toEqual(['Your name']);
        const focused = drawIn(
          sharedCatalog,
          entry,
          vals({ label: 'Name', placeholder: 'Your name', interaction: 'focused' }),
          mode,
        );
        expect(texts(focused.root, 'hint').map((n) => n.text)).toEqual(['Your name']);
        const filled = drawIn(
          sharedCatalog,
          entry,
          vals({ label: 'Name', placeholder: 'Your name', value: 'Ana' }),
          mode,
        );
        expect(named(filled.root, 'hint')).toEqual([]);
      }
    });

    it('list-item: draws no divider between items', () => {
      const entry = entryOf('list-item');
      for (const mode of MODES) {
        const d = drawIn(
          sharedCatalog,
          entry,
          vals({ headlineContent: 'Wi-Fi', leadingContentIcon: 'settings' }),
          mode,
        );
        expect([...walk(d.root)].filter((n) => /divider/i.test(n.name))).toEqual([]);
        expect(entry.type.fields.filter((f) => /divider/i.test(f.key))).toEqual([]);
        expect(first(d.root, 'body').height).toBe(56);
      }
    });

    it('bottom-sheet: an item paints the ListItem default container, lighter than the sheet in light and darker in dark', () => {
      const luma = (hex: string | undefined) => {
        const m = /^#?([0-9a-f]{6})/i.exec(hex ?? '');
        if (m === null) throw new Error(`not a hex color: ${hex}`);
        const n = parseInt(m[1]!, 16);
        return (
          0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
        );
      };
      for (const mode of MODES) {
        const sheet = drawWithItems(
          'bottom-sheet',
          { title: 'Share', items: [{ label: 'Edit', icon: 'edit' }] },
          mode,
          { width: 412, height: 320 },
        );
        const item = solid(first(sheet.root, 'item').fills);
        const listItem = drawIn(
          sharedCatalog,
          entryOf('list-item'),
          vals({ headlineContent: 'Edit' }),
          mode,
        );
        expect(item, mode).toBe(solid(listItem.root.fills));
        const sheetColor = solid(sheet.root.fills);
        expect(item, mode).not.toBe(sheetColor);
        if (mode === 'light') expect(luma(item)).toBeGreaterThan(luma(sheetColor));
        else expect(luma(item)).toBeLessThan(luma(sheetColor));
      }
    });

    it.each(['icon-button', 'icon-toggle-button'])(
      '%s: with shape, width and color empty the outline is 1 wide and the container round',
      (id) => {
        const base = {
          content: 'edit',
          composable:
            id === 'icon-button' ? 'OutlinedIconButton' : 'OutlinedIconToggleButton',
          checked: 'false',
        };
        for (const mode of MODES) {
          const outline = first(
            drawIn(sharedCatalog, entryOf(id), vals(base), mode).root,
            'outline',
          );
          expect(outline.stroke?.width).toBe(1);
        }
        if (id === 'icon-toggle-button') {
          for (const mode of MODES) {
            const container = (checked: string) => {
              const d = drawIn(
                sharedCatalog,
                entryOf(id),
                vals({ content: 'edit', composable: 'FilledIconToggleButton', checked }),
                mode,
              );
              const c = d.root.children[0] as FrameNode;
              return [c.width, c.height, c.cornerRadius];
            };
            expect(container('true')).toEqual(container('false'));
          }
        }
      },
    );

    // HC2 of #5611: Compose's SegmentedButton.kt:233-238,383-402 sets no maxLines or overflow (the label wraps and the
    // Surface clips); the ellipsis is the library's documented choice (segmented-button.md:109), not a Compose pin.
    it('segmented-button: a too narrow segment cuts its label on one line with an ellipsis', () => {
      const options = ['A', 'Whole week', 'Mon'].map((label, i) => ({
        label,
        icon: null,
        selected: i === 1 ? 'true' : 'false',
      }));
      for (const mode of MODES) {
        const labelOf = (width: number) =>
          texts(
            drawComposed('segmented-button', { options }, mode, { width, height: 400 })
              .root,
            'label',
          )[1]!;
        const cut = labelOf(209);
        expect(cut.style).toMatchObject({ wrap: 'none', ellipsis: true, maxLines: 1 });
        expect(cut.width, mode).toBeLessThan(labelOf(412).width);
      }
    });

    it('slider: with many steps the ticks pack 4 apart past the box end, then turn into strips', () => {
      const at = (steps: number, mode: Mode) =>
        drawFitted('slider', { composable: 'Slider', value: 0.5, steps }, mode, {
          width: 328,
          height: 48,
        }).drawing.root;
      for (const mode of MODES) {
        const dense = at(100, mode);
        const ticks = named(dense, 'tick');
        const boxes = absoluteBoxes(dense);
        const xs = ticks.map((n) => boxes.get(n.id)!.x);
        expect(ticks).toHaveLength(101);
        expect(xs[1]! - xs[0]!).toBe(4);
        expect(xs[xs.length - 1]! + 4).toBeGreaterThan(328);
        const fits = named(at(76, mode), 'tick');
        const fitBoxes = absoluteBoxes(at(76, mode));
        expect(fitBoxes.get(fits[fits.length - 1]!.id)!.x + 4).toBeLessThanOrEqual(328);
        const strips = at(308, mode);
        expect(named(strips, 'tick')).toHaveLength(0);
        expect(named(strips, 'step strip')).toHaveLength(2);
      }
    });

    it.each([
      [2, 2026, 4],
      [10, 2025, 5],
      [11, 2025, 6],
    ])(
      'date-picker: month %i/%i has %i rows and the fitted height follows them',
      (month, year, rows) => {
        for (const mode of MODES) {
          const values = {
            month,
            year,
            composable: 'SingleChoiceSegmentedButtonRow',
            selectedDay: 15,
          };
          expect(drawFitted('date-picker', values, mode).box.height).toBe(
            416 + (rows - 4) * 48,
          );
          const d = drawFitted('date-picker', values, mode, { width: 360, height: 512 });
          expect(first(d.drawing.root, 'grid').height).toBe(rows * 48);
          expect(d.drawing.root.height).toBe(512);
        }
      },
    );

    it('time-picker: the default size keeps 72 the drawing does not paint; the fitted height is the content', () => {
      expect(entryOf('time-picker').component!.size).toEqual({ width: 328, height: 528 });
      for (const mode of MODES) {
        const base = { title: 'Select time', initialHour: 14, initialMinute: 30 };
        expect(
          drawFitted('time-picker', { ...base, composable: 'TimePicker' }, mode).box,
        ).toEqual({
          x: 0,
          y: 0,
          width: 328,
          height: 456,
        });
        expect(
          drawFitted('time-picker', { ...base, composable: 'TimeInput' }, mode).box
            .height,
        ).toBe(179);
      }
    });

    it('time-picker: a number half covered by the handle is drawn in two halves, like Compose', () => {
      for (const mode of MODES) {
        const { drawing } = drawFitted(
          'time-picker',
          {
            composable: 'TimePicker',
            initialHour: 10,
            initialMinute: 37,
            is24Hour: 'true',
            selection: 'minute',
          },
          mode,
        );
        const boxes = absoluteBoxes(drawing.root);
        const handle = first(drawing.root, 'handle') as FrameNode;
        expect(handle.clip, mode).toBe(true);
        const handleBox = boxes.get(handle.id)!;
        const inside = [...walk(handle)].filter(
          (n): n is TextNode => n.type === 'text' && (n.text === '35' || n.text === '40'),
        );
        expect(inside.map((n) => n.text).sort(), mode).toEqual(['35', '40']);
        const dial = [...walk(drawing.root)].filter(
          (n): n is TextNode =>
            n.type === 'text' &&
            (n.text === '35' || n.text === '40') &&
            !inside.includes(n),
        );
        for (const n of inside) {
          const own = dial.find((d) => d.text === n.text)!;
          expect(solid(n.fills), `${n.text} ${mode}`).not.toBe(solid(own.fills));
          const b = boxes.get(n.id)!;
          expect(b.x < handleBox.x || b.x + b.width > handleBox.x + handleBox.width).toBe(
            true,
          );
        }
      }
    });

    it('badge: the count text has no limit', () => {
      for (const mode of MODES) {
        const wide = texts(
          drawFitted('badge', { content: '100000' }, mode).drawing.root,
          'number',
        )[0]!;
        const capped = texts(
          drawFitted('badge', { content: '99+' }, mode).drawing.root,
          'number',
        )[0]!;
        expect(wide.text).toBe('100000');
        expect(wide.width).toBeGreaterThan(capped.width);
      }
    });

    it('tooltip: the caret follows the anchor center, enters the anchor by 4 and is not clamped to the card', () => {
      const entry = entryOf('tooltip');
      const box = { x: 0, y: 0, width: 120, height: 24 };
      const anchor = {
        side: 'top',
        centerX: 150,
        centerY: 24 + 4 + 20,
        width: 40,
        height: 40,
      } as const;
      for (const mode of MODES) {
        const drawn = instantiate(
          entry.component!,
          { ...defaultValues(entry.type), text: 'Help' },
          box,
          {
            ...instantiateOptions(sharedCatalog, mode),
            anchor,
          },
        );
        const at = absoluteBoxes(drawn.root).get(first(drawn.root, 'caret').id)!;
        expect(at.y + at.height - (anchor.centerY - anchor.height / 2)).toBe(4);
        expect(at.x + at.width / 2).toBe(150);
        expect(at.x + at.width / 2).toBeGreaterThan(box.width);
      }
    });

    it('tooltip: the rich action button is drawn 40 high', () => {
      for (const mode of MODES) {
        const values = {
          composable: 'RichTooltip',
          text: 'Rich text',
          title: 'Title',
          action: 'Learn more',
        };
        const withTitle = drawFitted('tooltip', values, mode);
        expect(first(withTitle.drawing.root, 'action button').height).toBe(40);
        expect(withTitle.box.height).toBe(126);
        expect(drawFitted('tooltip', { ...values, title: '' }, mode).box.height).toBe(93);
      }
    });

    it('progress-indicator: color, strokeWidth and gapSize change the drawing (F2, decisions 45-48)', () => {
      const entry = entryOf('progress-indicator');
      for (const mode of MODES) {
        for (const shape of ['circular', 'linear']) {
          const base = drawIn(sharedCatalog, entry, vals({ shape, progress: 0.5 }), mode);
          const set = drawIn(
            sharedCatalog,
            entry,
            vals({ shape, progress: 0.5, color: 'error', strokeWidth: 8, gapSize: 8 }),
            mode,
          );
          expect(JSON.stringify(set.root), `${shape} ${mode}`).not.toBe(
            JSON.stringify(base.root),
          );
        }
      }
      const t = typeOf('progress-indicator');
      const params = (shape: string) =>
        Object.keys(resolveCode(t.code!.compose!, { shape }, t.fields).params ?? {});
      expect(params('circular')).toEqual(
        expect.arrayContaining(['color', 'strokeWidth', 'gapSize']),
      );
      expect(params('linear')).toEqual(expect.arrayContaining(['color', 'gapSize']));
    });

    it('progress-indicator: the cap does not change the gap between the circular arcs', () => {
      const entry = entryOf('progress-indicator');
      const gapSweep = ((4 + 4) / (Math.PI * 40)) * 360;
      for (const mode of MODES) {
        for (const [cap, drawn] of [
          ['Round', 'round'],
          ['Butt', 'butt'],
        ] as const) {
          const d = drawIn(
            sharedCatalog,
            entry,
            vals({
              composable: 'CircularProgressIndicator',
              progress: 0.5,
              strokeCap: cap,
            }),
            mode,
          );
          const track = first(d.root, 'arc track');
          expect(track.stroke?.cap, cap).toBe(drawn);
          expect(track.rotation, cap).toBeCloseTo(180 + gapSweep, 3);
        }
      }
    });

    it('secure-text-field: the fitted height counts one line of supportingText and the hint is drawn with the minimized label', () => {
      const long =
        'This password must have at least twelve characters, with one digit and one symbol, otherwise it is rejected';
      for (const mode of MODES) {
        const { box, drawing } = drawFitted(
          'secure-text-field',
          // LA4: the width is `fillMaxWidth` (the 280 of the size), where the long text wraps; `wrap` would hug it on one line.
          { label: 'Password', supportingText: long, width: 'fillMaxWidth' },
          mode,
        );
        expect(box.height).toBe(76);
        const at = absoluteBoxes(drawing.root).get(first(drawing.root, 'support').id)!;
        expect(at.y + at.height).toBeGreaterThan(box.height);
        const hinted = drawFitted(
          'secure-text-field',
          { label: 'Password', placeholder: 'Enter it' },
          mode,
        ).drawing;
        expect(named(hinted.root, 'hint')).toHaveLength(1);
        expect(texts(hinted.root, 'label')[0]!.style.fontSize).toBe(12);
      }
    });

    it('alert-dialog: the text is not capped by a window height, the dialog grows with it', () => {
      const long =
        'Resetting your phone back to factory settings will erase every account, photo, document and app. '.repeat(
          20,
        );
      for (const mode of MODES) {
        const { box, drawing } = drawFitted(
          'alert-dialog',
          { title: 'Reset', text: long, confirmButton: 'OK' },
          mode,
        );
        const body = first(drawing.root, 'text');
        const at = absoluteBoxes(drawing.root).get(body.id)!;
        expect(at.height).toBeGreaterThan(1000);
        expect(box.height).toBeGreaterThan(at.y + at.height);
      }
    });

    it('navigation-rail: modal-wide draws only the sheet, with no scrim, header or shadow', () => {
      for (const mode of MODES) {
        const d = drawAtBox(
          'navigation-rail',
          {
            composable: 'ModalWideNavigationRail',
            initialValue: 'Expanded',
          },
          mode,
          // the expanded sheet fills the marking, which the materialized layout hugs to its destinations (220 at least)
          { width: 220, height: 300 },
        );
        const all = [...walk(d.root)];
        expect(all.filter((n) => /scrim|header|menu/i.test(n.name))).toEqual([]);
        expect(all.filter((n) => n.effects.length > 0)).toEqual([]);
        expect(first(d.root, 'rail sheet').width).toBe(220);
      }
    });

    // HC2 of #5611: matches Compose, ShortNavigationBar.kt:406,419 (the item is fixed to width / itemsCount) and
    // NavigationItem.kt:685-697 (the pill is constrained to the item), so 412 / 4 = 103.
    it('short-navigation-bar-item: with Start the pill is the label plus 60 and overflows its item when the label is wide', () => {
      const labels = ['Home', 'Search', 'Profile', 'Saved', 'Settings'];
      for (const mode of MODES) {
        const overflow = (n: number) => {
          // A4 of #5493: each destination is its own marking; the bar spreads them to width / itemsCount, so each
          // item is drawn alone on a box of 412 / n.
          const item = 412 / n;
          const results = labels.slice(0, n).map((label) => {
            const d = drawAtBox(
              'short-navigation-bar-item',
              { label, icon: 'home', selected: 'true', iconPosition: 'Start' },
              mode,
              { width: item, height: 64 },
            );
            const pills = named(d.root, 'indicator');
            expect(pills, `${n} items`).toHaveLength(1);
            expect(d.root.width, `${n} items`).toBeCloseTo(item, 3);
            const text = texts(d.root, 'label')[0]!;
            expect(pills[0]!.width, `${n} items`).toBeCloseTo(
              Math.min(text.width + 60, item),
              3,
            );
            // The pill (a hug frame) is cut to the item's width (C1), so "overflows" is "reaches it".
            return pills[0]!.width >= item - 0.001;
          });
          return results.some(Boolean);
        };
        expect(overflow(3), `3 items ${mode}`).toBe(false);
        expect(overflow(4), `4 items ${mode}`).toBe(true);
        expect(overflow(5), `5 items ${mode}`).toBe(true);
      }
    });

    it('navigation-drawer: the sheet takes the marking width and an item fills its own marking', () => {
      for (const mode of MODES) {
        for (const width of [200, 300, 360, 500]) {
          const d = drawAtBox(
            'navigation-drawer',
            { composable: 'ModalNavigationDrawer' },
            mode,
            {
              width,
              height: 400,
            },
          );
          expect(d.root.width, `${width}`).toBe(width);
          // An item is its own marking (A4 of #5493): the one the bar spreads takes the width of its marking.
          const item = drawAtBox(
            'navigation-drawer-item',
            { label: 'Inbox', icon: 'email', selected: 'true' },
            mode,
            { width: width - 24, height: 56 },
          );
          expect(item.root.width, `${width}`).toBe(width - 24);
          expect([...walk(d.root)].filter((n) => /scrim/i.test(n.name))).toEqual([]);
        }
      }
    });

    it('tabs: every tab takes the row content color (primary)', () => {
      for (const mode of MODES) {
        const d = drawComposed(
          'tabs',
          {
            items: itemsOf(['Home', 'Search', 'Profile']),
            composable: 'PrimaryTabRow',
            iconPosition: 'top',
          },
          mode,
          { width: 360, height: 200 },
        );
        const colorOf = (token: string) => {
          const entry = (
            spec.tokens?.values as Record<string, { $value: Record<string, string> }>
          )[token];
          return entry?.$value[mode];
        };
        const fills = [...walk(d.root)]
          .filter((n): n is TextNode => n.type === 'text' && n.visible)
          .map((n) => solid(n.fills));
        expect(fills).toHaveLength(3);
        expect(fills).toEqual(Array(3).fill(colorOf('primary')));
      }
    });

    it('carousel: just above preferredItemWidth the first item collapses to 1 wide and 1.5x keeps one large', () => {
      const items = Array.from({ length: 8 }, (_, i) => ({
        image: `https://e.com/${i}.jpg`,
        label: `Item ${i}`,
      }));
      for (const mode of MODES) {
        const widths = (width: number) => {
          const d = drawWithItems(
            'carousel',
            {
              composable: 'HorizontalMultiBrowseCarousel',
              preferredItemWidth: 186,
              itemSpacing: 8,
              items,
            },
            mode,
            { width, height: 205 },
          );
          return named(d.root, 'item').map((n) => rounded(n.width));
        };
        // HC2 of #5611, checked against Compose material3 1.4.0 (5113b82a): carousel/Keylines.kt:46-150 and
        // Arrangement.kt:98-146 give [152, 40] here (one large item and one small, never a 0 first item): this pin keeps
        // the rule's value, and the library mismatch (carousel.json) goes to #5493.
        // A6 of #5493: the item is a child marking and a marking is at least 1 wide, so the collapsed first item is 1
        // (the table drew 0) and the edge item after it is 1 narrower (47, not 48).
        expect(widths(200), `200 ${mode}`).toEqual([1, 136, 47]);
        expect(widths(214)[0], `214 ${mode}`).toBe(1);
        expect(widths(215)[0], `215 ${mode}`).toBeGreaterThan(1);
        expect(widths(280), `280 ${mode}`).toEqual([216, 56]);
        // A marking's rect is whole pixels, so each item is within half a pixel of the keyline width.
        for (const [width, want] of [
          [291, [152.5, 82.5, 40]],
          [292, [153.2, 82.8, 40]],
        ] as const) {
          const got = widths(width);
          expect(got, `${width} ${mode}`).toHaveLength(want.length);
          want.forEach((w, i) =>
            expect(Math.abs(got[i]! - w), `${width} ${mode} ${i}`).toBeLessThanOrEqual(
              0.5,
            ),
          );
        }
      }
    });

    it('carousel: uncontained shows the crossing item as the part that remains and centered-hero centers the large one', () => {
      const items = Array.from({ length: 5 }, (_, i) => ({
        image: `https://e.com/${i}.jpg`,
        label: `Item ${i}`,
      }));
      for (const mode of MODES) {
        const unc = drawWithItems(
          'carousel',
          {
            composable: 'HorizontalUncontainedCarousel',
            itemWidth: 140,
            itemSpacing: 12,
            items,
          },
          mode,
          { width: 360, height: 205 },
        );
        expect(named(unc.root, 'item').map((n) => n.width)).toEqual([140, 140, 56]);
        const hero = drawWithItems(
          'carousel',
          { composable: 'HorizontalCenteredHeroCarousel', itemSpacing: 8, items },
          mode,
          { width: 360, height: 205 },
        );
        const heroItem = first(hero.root, 'item');
        expect(absoluteBoxes(hero.root).get(heroItem.id)!.x).toBe(48);
        expect(heroItem.width).toBe(264);
      }
    });

    it('swipe-to-dismiss: the content slot is open and the default content is the ListItem of the fields', () => {
      const slot = typeOf('swipe-to-dismiss').slots?.find((s) => s.id === 'content');
      expect(slot).toBeDefined();
      for (const mode of MODES) {
        const d = drawIn(
          sharedCatalog,
          entryOf('swipe-to-dismiss'),
          vals({ headlineContent: 'Team meeting', supportingContent: 'Today' }),
          mode,
        );
        expect(findText(d.root)?.text).toBe('Team meeting');
      }
    });
  });
});

// LA4 (#3177, decision 11 of #1905): the 22 types with the Width/Height option carry the `fixedWidth`/`fixedHeight`
// number fields right after their option, and the option text names the field.
describe('LA4: Fixed width (dp) and Fixed height (dp) fields', () => {
  const WITH_OPTION = types.filter((t) =>
    t.fields.some(
      (f) => f.key === 'width' && f.type === 'enum' && f.options?.includes('fixed'),
    ),
  );

  it('are 22 types and 43 axes', () => {
    expect(WITH_OPTION).toHaveLength(22);
    const axes = WITH_OPTION.flatMap((t) =>
      t.fields.filter(
        (f) =>
          (f.key === 'width' || f.key === 'height') &&
          f.type === 'enum' &&
          f.options?.includes('fixed'),
      ),
    );
    expect(axes).toHaveLength(43);
  });

  describe.each(['width', 'height'] as const)('%s', (axis) => {
    const fixedKey = axis === 'width' ? 'fixedWidth' : 'fixedHeight';
    const label = fixedKey;
    const owners = WITH_OPTION.filter((t) =>
      t.fields.some((f) => f.key === axis && f.type === 'enum'),
    );

    it.each(owners.map((t) => [t.id]))(
      '%s: the field follows its option with the visibleWhen of the option',
      (id) => {
        const fields = typeOf(id).fields;
        const at = fields.findIndex((f) => f.key === axis);
        const field = fields[at + 1];
        expect(field?.key).toBe(fixedKey);
        expect(field?.label).toBe(label);
        expect(field?.type).toBe('number');
        expect(field).not.toHaveProperty('default');
        expect(field?.visibleWhen).toEqual({ [axis]: 'fixed' });
        expect(field?.description).toBe(
          `${axis === 'width' ? 'Width' : 'Height'} in dp when ${axis === 'width' ? 'Width' : 'Height'} is fixed. Dragging the marking's edge writes it.`,
        );
        expect(fields.filter((f) => f.key === fixedKey)).toHaveLength(1);
        // Like the option, the field stays out of `params`.
        expect(JSON.stringify(typeOf(id).code?.compose?.params ?? {})).not.toContain(
          fixedKey,
        );
      },
    );

    it('no option description says "the marking\'s ' + axis + '"', () => {
      for (const t of owners) {
        const option = t.fields.find((f) => f.key === axis)!;
        expect(option.description, t.id).not.toContain(`the marking's ${axis}`);
        expect(option.description, t.id).toContain(`fixed uses ${label}`);
      }
    });
  });
});

describe('the checkbox notices (stage #5509, decision 8)', () => {
  const notices = () => (typeOf('checkbox').notices ?? []).map((n) => n.message);

  it('no notice says "48 x 40": the drawing is 48 tall', () => {
    for (const message of notices()) expect(message).not.toMatch(/48\s*(x|×|by)\s*40/);
  });

  it('the notice that stays names the 48 frame and `onClick = null`', () => {
    expect(
      notices().some((m) => m.includes('48 high') && m.includes('`onClick = null`')),
    ).toBe(true);
  });
});

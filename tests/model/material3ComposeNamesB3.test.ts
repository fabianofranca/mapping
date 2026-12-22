// B3 of the delivery #5493 (workstream B): the Compose names of the Material 3 components navigation-bar to
// top-app-bar, and the migration entries carry every old version to them.
import { describe, expect, it } from 'vitest';
import {
  accessibilityAudit,
  approximateMeasurer,
  layoutAfterOperation,
  runLibraryMigrations,
  type SpecAnnotationType,
} from '../../src/model';
import { catalog } from '../support/material3Adoption';
import { spec, text, typeOf } from '../support/material3Library';
import { libProject, libSpec, valuesOf } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const keys = (id: string): string[] => typeOf(id).fields.map((f) => f.key);
const optionsOf = (id: string, key: string): string[] =>
  ((typeOf(id).fields.find((f) => f.key === key) as { options?: string[] } | undefined)
    ?.options ?? []) as string[];

const GROUP = [
  'navigation-bar',
  'navigation-drawer',
  'navigation-rail',
  'progress-indicator',
  'pull-to-refresh',
  'radio-button',
  'search-bar',
  'secure-text-field',
  'segmented-button',
  'short-navigation-bar',
  'slider',
  'snackbar',
  'swipe-to-dismiss',
  'switch',
  'tabs',
  'text-field',
  'time-picker',
  'tooltip',
  'top-app-bar',
];

/** Component id → the `composable` options, the exact function names. */
const COMPOSABLES: Record<string, string[]> = {
  'navigation-drawer': [
    'ModalNavigationDrawer',
    'DismissibleNavigationDrawer',
    'PermanentNavigationDrawer',
  ],
  'navigation-rail': ['NavigationRail', 'WideNavigationRail', 'ModalWideNavigationRail'],
  'progress-indicator': ['CircularProgressIndicator', 'LinearProgressIndicator'],
  'search-bar': ['SearchBar', 'DockedSearchBar'],
  'secure-text-field': ['SecureTextField', 'OutlinedSecureTextField'],
  'segmented-button': ['SingleChoiceSegmentedButtonRow', 'MultiChoiceSegmentedButtonRow'],
  slider: ['Slider', 'RangeSlider'],
  tabs: [
    'PrimaryTabRow',
    'SecondaryTabRow',
    'PrimaryScrollableTabRow',
    'SecondaryScrollableTabRow',
  ],
  'text-field': ['TextField', 'OutlinedTextField'],
  'time-picker': ['TimePicker', 'TimeInput'],
  tooltip: ['PlainTooltip', 'RichTooltip'],
  'top-app-bar': [
    'TopAppBar',
    'CenterAlignedTopAppBar',
    'MediumTopAppBar',
    'LargeTopAppBar',
  ],
};

describe('Material 3 names (B3): the keys follow Compose', () => {
  it.each([
    ['navigation-drawer', ['composable'], ['style']],
    ['navigation-rail', ['composable', 'initialValue'], ['style']],
    ['progress-indicator', ['composable'], ['shape']],
    [
      'search-bar',
      ['composable', 'leadingIconContentDescription', 'trailingIconContentDescription'],
      ['style', 'leadingIconDescription', 'trailingIconDescription'],
    ],
    [
      'secure-text-field',
      [
        'composable',
        'leadingIconContentDescription',
        'trailingIconContentDescription',
        'contentPaddingHorizontal',
        'contentPaddingVertical',
      ],
      [
        'style',
        'leadingIconDescription',
        'trailingIconDescription',
        'horizontal',
        'vertical',
      ],
    ],
    ['segmented-button', ['composable'], ['selection']],
    ['slider', ['composable', 'valueStart', 'valueEndInclusive'], ['type', 'valueEnd']],
    [
      'swipe-to-dismiss',
      [
        'headlineContent',
        'supportingContent',
        'backgroundContent',
        'backgroundContentContentDescription',
        'initialValue',
      ],
      ['title', 'supportingText', 'icon', 'iconDescription', 'direction'],
    ],
    [
      'switch',
      ['label', 'thumbContent', 'thumbContentContentDescription'],
      ['thumbIcon', 'thumbIconDescription'],
    ],
    ['tabs', ['composable'], ['style']],
    [
      'text-field',
      ['composable', 'leadingIconContentDescription', 'trailingIconContentDescription'],
      ['style', 'leadingIconDescription', 'trailingIconDescription'],
    ],
    [
      'time-picker',
      ['composable', 'initialHour', 'initialMinute', 'is24Hour', 'selection'],
      ['mode', 'hour', 'minute'],
    ],
    ['tooltip', ['composable'], ['style']],
    [
      'top-app-bar',
      ['composable', 'navigationIconContentDescription'],
      [
        'subtitle',
        'style',
        'navigationIconDescription',
        'actionIcon1',
        'actionIcon1Description',
        'actionIcon2',
        'actionIcon2Description',
      ],
    ],
  ])('%s has %j and none of %j', (id, present, absent) => {
    for (const k of present) expect(keys(id), `${id}.${k}`).toContain(k);
    for (const k of absent) expect(keys(id), `${id}.${k}`).not.toContain(k);
  });

  it.each(Object.entries(COMPOSABLES))(
    '%s: the composable selector lists the exact function names',
    (id, options) => {
      expect(optionsOf(id, 'composable')).toEqual(options);
    },
  );

  it('no component of the group reads an old key', () => {
    const old: Record<string, string> = {
      'search-bar': 'style',
      'secure-text-field': 'style|horizontal|vertical',
      slider: 'type|valueEnd',
      'swipe-to-dismiss': 'title|supportingText|icon|direction',
      'text-field': 'style',
      'time-picker': 'mode|hour|minute',
      'top-app-bar': 'style|actionIcon1|actionIcon2',
    };
    for (const [id, names] of Object.entries(old)) {
      const component = text(`components/${id}.json`);
      expect(component, id).not.toMatch(
        new RegExp(`"\\$(field|has|switch)": "(${names})"`),
      );
    }
  });

  it('every field label is its key, in the types of the group', () => {
    for (const id of GROUP)
      for (const f of typeOf(id).fields)
        expect(f.label ?? f.key, `${id}.${f.key}`).toBe(f.key);
  });
});

describe('Material 3 names (B3): old projects update with their values', () => {
  const old = (types: SpecAnnotationType[]) => libSpec(24, { c: types }, { id: spec.id });
  const typ = (id: string, fieldKeys: string[]): SpecAnnotationType => ({
    id,
    name: id,
    fields: fieldKeys.map((key) => ({ key, type: 'string' })),
  });
  const migrate = (id: string, values: Record<string, string>, from = 24) => {
    const p = libProject(old([typ(id, Object.keys(values))]), [
      { id: 'A1', type: id, values },
    ]);
    return runLibraryMigrations(p, spec, from, { newId: idGen('N') });
  };

  it.each<[string, Record<string, string>, Record<string, string>]>([
    [
      'navigation-drawer',
      { style: 'permanent' },
      { composable: 'PermanentNavigationDrawer' },
    ],
    [
      'navigation-rail',
      { style: 'modal-wide' },
      { composable: 'ModalWideNavigationRail' },
    ],
    [
      'progress-indicator',
      { shape: 'linear' },
      { composable: 'LinearProgressIndicator' },
    ],
    [
      'search-bar',
      { style: 'docked', leadingIconDescription: 'L', trailingIconDescription: 'T' },
      {
        composable: 'DockedSearchBar',
        leadingIconContentDescription: 'L',
        trailingIconContentDescription: 'T',
      },
    ],
    [
      'secure-text-field',
      {
        style: 'outlined',
        leadingIconDescription: 'L',
        trailingIconDescription: 'T',
        horizontal: '8',
        vertical: '4',
      },
      {
        composable: 'OutlinedSecureTextField',
        leadingIconContentDescription: 'L',
        trailingIconContentDescription: 'T',
        contentPaddingHorizontal: '8',
        contentPaddingVertical: '4',
      },
    ],
    [
      'segmented-button',
      { selection: 'multi' },
      { composable: 'MultiChoiceSegmentedButtonRow' },
    ],
    [
      'slider',
      { type: 'range', valueStart: '0.2', valueEnd: '0.8' },
      { composable: 'RangeSlider', valueStart: '0.2', valueEndInclusive: '0.8' },
    ],
    [
      'swipe-to-dismiss',
      {
        title: 'Meeting',
        supportingText: 'Today',
        icon: 'delete',
        iconDescription: 'Delete',
        direction: 'EndToStart',
      },
      {
        headlineContent: 'Meeting',
        supportingContent: 'Today',
        backgroundContent: 'delete',
        backgroundContentContentDescription: 'Delete',
        initialValue: 'EndToStart',
      },
    ],
    [
      'switch',
      { thumbIcon: 'true', thumbIconDescription: 'On' },
      { thumbContent: 'true', thumbContentContentDescription: 'On' },
    ],
    [
      'tabs',
      { style: 'secondary-scrollable' },
      { composable: 'SecondaryScrollableTabRow' },
    ],
    [
      'text-field',
      { style: 'filled', leadingIconDescription: 'L', trailingIconDescription: 'T' },
      {
        composable: 'TextField',
        leadingIconContentDescription: 'L',
        trailingIconContentDescription: 'T',
      },
    ],
    [
      'time-picker',
      { mode: 'input', hour: '8', minute: '5' },
      { composable: 'TimeInput', initialHour: '8', initialMinute: '5' },
    ],
    ['tooltip', { style: 'rich' }, { composable: 'RichTooltip' }],
    [
      'top-app-bar',
      { style: 'center', navigationIconDescription: 'Back' },
      { composable: 'CenterAlignedTopAppBar', navigationIconContentDescription: 'Back' },
    ],
  ])('%s: %j becomes %j', (id, before, after) => {
    for (const from of [23, 24, 25, 26]) {
      const out = migrate(id, before, from);
      expect(valuesOf(out.project, 'A1'), `from ${from}`).toEqual(after);
      expect(out.losses, `from ${from}`).toEqual([]);
    }
  });

  it('turns the top bar action icons into icon-button children of `actions`, drawn where the icons were', () => {
    const o = old([
      typ('top-app-bar', [
        'title',
        'actionIcon1',
        'actionIcon1Description',
        'actionIcon2',
        'actionIcon2Description',
      ]),
      typ('icon-button', ['icon', 'contentDescription']),
    ]);
    const made = libProject(o, [
      {
        id: 'A1',
        type: 'top-app-bar',
        values: {
          title: 'Inbox',
          actionIcon1: 'search',
          actionIcon1Description: 'Search',
          actionIcon2: 'more_vert',
          actionIcon2Description: 'More options',
        },
      },
    ]);
    const before = {
      ...made,
      markings: made.markings.map((m) => ({
        ...m,
        rect: { x: 0, y: 0, width: 412, height: 64 },
      })),
    };
    const out = runLibraryMigrations(before, spec, 24, { newId: idGen('N') });
    const parent = valuesOf(out.project, 'A1');
    expect(parent).toEqual({ title: 'Inbox' });
    const children = out.project.markings.filter(
      (m) => m.parentId === 'M1' && m.slot === 'actions',
    );
    expect(children).toHaveLength(2);
    expect(out.losses).toEqual([]);
    const values = children.map(
      (m) => out.project.annotations.find((a) => a.markingId === m.id)?.values,
    );
    expect(values).toEqual([
      { content: 'search', contentDescription: 'Search' },
      { content: 'more_vert', contentDescription: 'More options' },
    ]);
    // What the update does next: the project carries the new library, then the tree is laid out.
    const renewed = {
      ...out.project,
      specializations: out.project.specializations.map((s) =>
        s.id === spec.id ? { ...s, version: spec.version, spec } : s,
      ),
    };
    const laid = layoutAfterOperation(
      before,
      renewed,
      catalog,
      approximateMeasurer,
    ).project;
    // The old drawing put the two 48 boxes against the end of the bar, after its padding of 4, centered in its 64.
    const bar = laid.markings.find((m) => m.id === 'M1')!.rect;
    const end = bar.x + bar.width;
    expect(children.map((c) => laid.markings.find((m) => m.id === c.id)?.rect)).toEqual([
      { x: end - 100, y: 8, width: 48, height: 48 },
      { x: end - 52, y: 8, width: 48, height: 48 },
    ]);
  });

  it('keeps the pending label on a migrated action that had no description', () => {
    const o = old([
      typ('top-app-bar', ['title', 'actionIcon1']),
      typ('icon-button', ['icon', 'contentDescription']),
    ]);
    const made = libProject(o, [
      {
        id: 'A1',
        type: 'top-app-bar',
        values: { title: 'Inbox', actionIcon1: 'search' },
      },
    ]);
    const out = runLibraryMigrations(made, spec, 24, { newId: idGen('N') });
    const child = out.project.markings.find((m) => m.parentId === 'M1')!;
    const annotation = out.project.annotations.find((a) => a.markingId === child.id)!;
    const renewed = {
      ...out.project,
      specializations: out.project.specializations.map((s) =>
        s.id === spec.id ? { ...s, version: spec.version, spec } : s,
      ),
    };
    const issues = accessibilityAudit(renewed).get(annotation.id)?.issues ?? [];
    expect(issues.map((x) => [x.code, x.key])).toEqual([
      ['accessible-label-missing', 'contentDescription'],
    ]);
  });
});

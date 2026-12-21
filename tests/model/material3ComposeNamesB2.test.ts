// B2 of the delivery #5493 (workstream B; #5512 decisions 1 to 9, 14, 15 and 19; #5493 decisions 21 and 23): the Compose
// names of the Material 3 components alert-dialog to list-item, and the same migration entry carries every old version
// to them.
import { describe, expect, it } from 'vitest';
import { runLibraryMigrations, type SpecAnnotationType } from '../../src/model';
import { spec, text, typeOf } from '../support/material3Library';
import { libProject, libSpec, valuesOf } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const keys = (id: string): string[] => typeOf(id).fields.map((f) => f.key);
const optionsOf = (id: string, key: string): string[] =>
  ((typeOf(id).fields.find((f) => f.key === key) as { options?: string[] } | undefined)
    ?.options ?? []) as string[];

describe('Material 3 names (B2): the keys follow Compose', () => {
  it.each([
    [
      'button',
      ['contentText', 'contentIcon', 'composable', 'borderWidth', 'borderColor'],
      ['label', 'icon', 'style', 'color'],
    ],
    [
      'button',
      ['contentPaddingHorizontal', 'contentPaddingVertical'],
      ['horizontal', 'vertical'],
    ],
    ['fab', ['content', 'composable'], ['icon', 'size']],
    [
      'chip',
      [
        'composable',
        'leadingIconContentDescription',
        'trailingIconContentDescription',
        'borderWidth',
        'borderColor',
      ],
      ['style', 'leadingIconDescription', 'trailingIconDescription', 'width', 'color'],
    ],
    ['card', ['composable', 'borderColor'], ['style', 'color']],
    [
      'list-item',
      [
        'leadingContentIcon',
        'leadingContentImage',
        'trailingContentText',
        'trailingContentIcon',
      ],
      ['leadingIcon', 'leadingImage', 'trailingContent', 'trailingIcon'],
    ],
    ['bottom-sheet', ['composable'], ['style']],
    [
      'icon-button',
      ['content', 'composable', 'borderWidth', 'borderColor', 'contentDescription'],
      ['icon', 'style', 'width', 'color'],
    ],
    [
      'icon-toggle-button',
      ['content', 'composable', 'borderWidth', 'borderColor', 'contentDescription'],
      ['icon', 'style', 'width', 'color'],
    ],
    ['date-picker', ['composable'], ['selection']],
    [
      'divider',
      ['composable', 'paddingHorizontal', 'paddingStart', 'paddingEnd'],
      ['orientation', 'inset', 'insetStart', 'insetEnd'],
    ],
    [
      'dropdown-menu',
      ['composable', 'borderWidth', 'borderColor'],
      ['style', 'width', 'color'],
    ],
    [
      'alert-dialog',
      ['composable', 'iconContentDescription'],
      ['style', 'contentDescription'],
    ],
    ['badge', ['content'], ['count', 'style']],
    [
      'bottom-app-bar',
      ['floatingActionButtonContentDescription', 'contentPaddingHorizontal'],
      [
        'actionIcon1',
        'actionIcon4Description',
        'floatingActionButtonDescription',
        'horizontal',
      ],
    ],
    ['carousel', ['composable', 'contentPaddingHorizontal'], ['style', 'horizontal']],
  ])('%s has %j and none of %j', (id, present, absent) => {
    for (const k of present) expect(keys(id), `${id}.${k}`).toContain(k);
    for (const k of absent) expect(keys(id), `${id}.${k}`).not.toContain(k);
  });

  it('the composable selectors list the exact function names', () => {
    expect(optionsOf('button', 'composable')).toEqual([
      'Button',
      'FilledTonalButton',
      'OutlinedButton',
      'TextButton',
      'ElevatedButton',
    ]);
    expect(optionsOf('fab', 'composable')).toEqual([
      'SmallFloatingActionButton',
      'FloatingActionButton',
      'LargeFloatingActionButton',
    ]);
    expect(optionsOf('divider', 'composable')).toEqual([
      'HorizontalDivider',
      'VerticalDivider',
    ]);
    expect(optionsOf('date-picker', 'composable')).toEqual([
      'DatePicker',
      'DateRangePicker',
    ]);
  });

  it('a Button writes its text in `content = { Text(<contentText>) }`', () => {
    const notes = typeOf('button').code?.['compose']?.notes ?? '';
    expect(notes).toContain('content = { Text(<contentText>) }');
    expect(notes).not.toContain('<label>');
  });

  it('no component of the group reads an old key', () => {
    expect(text('components/button.json')).not.toMatch(/"\$field": "label"/);
    expect(text('components/divider.json')).not.toMatch(/"\$(field|has)": "inset/);
    expect(text('components/badge.json')).not.toMatch(/"\$field": "count"/);
    expect(text('components/bottom-app-bar.json')).not.toContain('actionIcon');
  });

  it('every field label is its key, in the types of the group', () => {
    for (const id of ['button', 'badge', 'divider', 'list-item'])
      for (const f of typeOf(id).fields)
        expect(f.label ?? f.key, `${id}.${f.key}`).toBe(f.key);
  });
});

describe('Material 3 names (B2): old projects update with their values', () => {
  const old = (types: SpecAnnotationType[]) => libSpec(24, { c: types }, { id: spec.id });
  const typ = (id: string, fields: SpecAnnotationType['fields']): SpecAnnotationType => ({
    id,
    name: id,
    fields,
  });

  it('moves a Button’s values under the Compose keys and the composable name', () => {
    const o = old([
      typ('button', [
        { key: 'label', type: 'string' },
        { key: 'style', type: 'enum', options: ['filled', 'tonal'] },
        { key: 'color', type: 'enum', options: ['primary'] },
        { key: 'horizontal', type: 'number' },
      ]),
    ]);
    const p = libProject(o, [
      {
        id: 'A1',
        type: 'button',
        values: { label: 'Save', style: 'tonal', color: 'primary', horizontal: 8 },
      },
    ]);
    const v = valuesOf(
      runLibraryMigrations(p, spec, 24, { newId: idGen('N') }).project,
      'A1',
    );
    expect(v['contentText']).toBe('Save');
    expect(v['composable']).toBe('FilledTonalButton');
    expect(v['borderColor']).toBe('primary');
    expect(v['contentPaddingHorizontal']).toBe(8);
    expect(v).not.toHaveProperty('label');
  });

  it('turns a badge count into content; a large badge with no number has none', () => {
    const o = old([
      typ('badge', [
        { key: 'count', type: 'string' },
        { key: 'style', type: 'enum', options: ['small', 'large'] },
      ]),
    ]);
    const p = libProject(o, [
      { id: 'A1', type: 'badge', values: { count: '3', style: 'large' } },
      { id: 'A2', type: 'badge', values: { style: 'large' } },
    ]);
    const out = runLibraryMigrations(p, spec, 24, { newId: idGen('N') });
    expect(valuesOf(out.project, 'A1')['content']).toBe('3');
    expect(valuesOf(out.project, 'A1')).not.toHaveProperty('style');
    expect(valuesOf(out.project, 'A2')['content'] ?? null).toBeNull();
  });

  it('renames a divider inset and its orientation', () => {
    const o = old([
      typ('divider', [
        { key: 'orientation', type: 'enum', options: ['horizontal', 'vertical'] },
        { key: 'inset', type: 'number' },
        { key: 'insetStart', type: 'number' },
      ]),
    ]);
    const p = libProject(o, [
      {
        id: 'A1',
        type: 'divider',
        values: { orientation: 'vertical', inset: 16, insetStart: 4 },
      },
    ]);
    const v = valuesOf(
      runLibraryMigrations(p, spec, 24, { newId: idGen('N') }).project,
      'A1',
    );
    expect(v['composable']).toBe('VerticalDivider');
    expect(v['paddingHorizontal']).toBe(16);
    expect(v['paddingStart']).toBe(4);
  });

  it('turns the bottom bar action icons into icon-button children of `actions`', () => {
    const o = old([
      typ('bottom-app-bar', [
        { key: 'actionIcon1', type: 'icon' },
        { key: 'actionIcon1Description', type: 'string' },
        { key: 'actionIcon2', type: 'icon' },
        { key: 'actionIcon2Description', type: 'string' },
        { key: 'floatingActionButtonDescription', type: 'string' },
      ]),
      typ('icon-button', [
        { key: 'icon', type: 'icon' },
        { key: 'contentDescription', type: 'string' },
      ]),
    ]);
    const p = libProject(o, [
      {
        id: 'A1',
        type: 'bottom-app-bar',
        values: {
          actionIcon1: 'check',
          actionIcon1Description: 'Done',
          actionIcon2: 'edit',
          actionIcon2Description: 'Edit',
          floatingActionButtonDescription: 'Add',
        },
      },
    ]);
    const out = runLibraryMigrations(p, spec, 24, { newId: idGen('N') });
    const parent = valuesOf(out.project, 'A1');
    expect(parent).not.toHaveProperty('actionIcon1');
    expect(parent['floatingActionButtonContentDescription']).toBe('Add');
    const children = out.project.markings.filter(
      (m) => m.parentId === 'M1' && m.slot === 'actions',
    );
    expect(children).toHaveLength(2);
    expect(out.created).toHaveLength(2);
    expect(out.losses).toEqual([]);
  });
});

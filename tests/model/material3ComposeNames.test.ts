// B1 of the delivery #5493 (decisions 11, 22 and 23; #5512 decisions 1 to 9, 15, 18 and 19): the Material 3 library names its
// fields as Compose does, the `weight` lives on the marking, `fill` is `fillMaxWidth`/`fillMaxHeight`, and one migration
// entry takes every earlier version to the new one.
import { describe, expect, it } from 'vitest';
import {
  runLibraryMigrations,
  SPEC_CHILD_MARKINGS_FORMAT_VERSION,
  type SpecAnnotationType,
} from '../../src/model';
import { spec, text, typeOf, types } from '../support/material3Library';
import { libProject, libSpec, valuesOf } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const keys = (id: string): string[] => typeOf(id).fields.map((f) => f.key);

const WEIGHT_TYPES = [
  'surface',
  'box',
  'row',
  'column',
  'lazy-column',
  'lazy-row',
  'lazy-vertical-grid',
  'flow-row',
  'spacer',
  'horizontal-pager',
  'text',
  'image',
  'button',
  'text-field',
  'card',
  'slider',
  'search-bar',
  'secure-text-field',
  'carousel',
  'pull-to-refresh',
  'swipe-to-dismiss',
];

describe('Material 3 names (B1): version and format', () => {
  it('is written at the child markings format version, two versions after 25', () => {
    expect(spec.formatVersion).toBe(SPEC_CHILD_MARKINGS_FORMAT_VERSION);
    expect(spec.version).toBe(28);
  });

  it('has one migration entry from each of the versions 23 to 26 that ends at 28', () => {
    for (const from of [23, 24, 25, 26]) {
      const entry = spec.migrations?.find((m) => m.from === from && m.to === 28);
      expect(entry, `from ${from}`).toBeDefined();
    }
  });
});

describe('Material 3 names (B1): the weight is the marking’s', () => {
  it('no type has a `weight` field and no component declares a root `weight`', () => {
    for (const id of WEIGHT_TYPES) {
      expect(keys(id), id).not.toContain('weight');
      expect(text(`components/${id}.json`), id).not.toMatch(
        /^\s*"weight":\s*\{\s*"\$field"/m,
      );
    }
  });

  it('declares the Compose layout code of the weight', () => {
    const layout = spec.platforms?.find((p) => p.id === 'compose')?.layout;
    expect(layout?.['row']?.['weight']).toContain('Modifier.weight(');
    expect(layout?.['column']?.['weight']).toContain('Modifier.weight(');
  });
});

const optionsOf = (f: unknown): string[] =>
  ((f as { options?: string[] } | undefined)?.options ?? []) as string[];

describe('Material 3 names (B1): fill and scroll', () => {
  it('the width and height options are fillMaxWidth and fillMaxHeight', () => {
    for (const t of types) {
      for (const f of t.fields) {
        if (f.key === 'width') expect(optionsOf(f), t.id).not.toContain('fill');
        if (f.key === 'height') expect(optionsOf(f), t.id).not.toContain('fill');
      }
    }
    const width = typeOf('row').fields.find((f) => f.key === 'width');
    expect(optionsOf(width)).toContain('fillMaxWidth');
    expect(optionsOf(typeOf('row').fields.find((f) => f.key === 'height'))).toContain(
      'fillMaxHeight',
    );
  });

  it('scroll is verticalScroll in the column and horizontalScroll in the row', () => {
    expect(keys('column')).toContain('verticalScroll');
    expect(keys('row')).toContain('horizontalScroll');
    expect(keys('column')).not.toContain('scroll');
    expect(keys('row')).not.toContain('scroll');
  });
});

describe('Material 3 names (B1): the layout and content types take the Compose keys', () => {
  it.each([
    ['row', ['horizontalArrangementSpacedBy'], ['spacing']],
    ['column', ['verticalArrangementSpacedBy'], ['spacing']],
    [
      'lazy-column',
      [
        'verticalArrangementSpacedBy',
        'contentPaddingHorizontal',
        'contentPaddingVertical',
      ],
      ['spacing', 'horizontal', 'vertical'],
    ],
    [
      'lazy-row',
      [
        'horizontalArrangementSpacedBy',
        'contentPaddingHorizontal',
        'contentPaddingVertical',
      ],
      ['spacing', 'horizontal', 'vertical'],
    ],
    [
      'lazy-vertical-grid',
      [
        'minSize',
        'verticalArrangementSpacedBy',
        'horizontalArrangementSpacedBy',
        'contentPaddingHorizontal',
        'contentPaddingVertical',
      ],
      [
        'minColumnWidth',
        'verticalSpacing',
        'horizontalSpacing',
        'horizontal',
        'vertical',
      ],
    ],
    [
      'flow-row',
      ['horizontalArrangementSpacedBy', 'verticalArrangementSpacedBy'],
      ['spacing', 'verticalSpacing'],
    ],
    [
      'horizontal-pager',
      ['contentPaddingHorizontal', 'contentPaddingVertical'],
      ['horizontal', 'vertical'],
    ],
  ])('%s has %j and none of %j', (id, present, absent) => {
    for (const k of present) expect(keys(id), k).toContain(k);
    for (const k of absent) expect(keys(id), k).not.toContain(k);
  });

  it('every field label is its literal Compose name (the key), in every type', () => {
    for (const t of types)
      for (const f of t.fields) expect(f.label ?? f.key, `${t.id}.${f.key}`).toBe(f.key);
  });
});

describe('Material 3 names (B1): the version-24 project updates with no loss', () => {
  const oldRow: SpecAnnotationType = {
    id: 'row',
    name: 'Row',
    fields: [
      { key: 'spacing', type: 'number' },
      { key: 'scroll', type: 'enum', options: ['false', 'true'], default: 'false' },
      { key: 'width', type: 'enum', options: ['wrap', 'fill', 'fixed'], default: 'wrap' },
      { key: 'weight', type: 'number' },
    ],
  };

  it('moves weight to the marking, renames the keys and the fill option', () => {
    const old = libSpec(24, { c: [oldRow] }, { id: spec.id });
    const p = libProject(old, [
      {
        id: 'A1',
        type: 'row',
        values: { spacing: 12, scroll: 'true', width: 'fill', weight: 2 },
      },
    ]);
    const out = runLibraryMigrations(p, spec, 24, { newId: idGen('N') });
    const values = valuesOf(out.project, 'A1');
    expect(values['horizontalArrangementSpacedBy']).toBe(12);
    expect(values['horizontalScroll']).toBe('true');
    expect(values['width']).toBe('fillMaxWidth');
    expect(values).not.toHaveProperty('weight');
    expect(out.project.markings.find((m) => m.id === 'M1')?.weight).toBe(2);
    expect(out.losses).toEqual([]);
  });
});

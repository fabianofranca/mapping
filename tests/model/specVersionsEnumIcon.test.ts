// Stage #5128, B1 (decision 20): an `enum` of icon names that becomes an `icon` field (or column) is the additive change
// `enum-to-icon` from `SPEC_ROWS_ICONS_FORMAT_VERSION`: no step, no loss. Otherwise it stays the breaking `field-type`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SPEC_ROWS_ICONS_FORMAT_VERSION,
  diffSpecs,
  missingMigrations,
  parseSpec,
  runLibraryMigrations,
  type Spec,
  type SpecAnnotationType,
} from '../../src/model';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import {
  badgeType,
  buttonType,
  libProject,
  libSpec,
  valuesOf,
} from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const V = SPEC_ROWS_ICONS_FORMAT_VERSION;
const ICONS = ['add', 'close', 'brand:cog'];

/** The button with `glyph` (a field) and a `table` with a `mark` column, both of the given type. */
function glyphButton(
  kind: 'enum' | 'icon',
  options: string[] = ICONS,
): SpecAnnotationType {
  const field = (key: string) =>
    kind === 'enum'
      ? { key, type: 'enum' as const, options }
      : { key, type: 'icon' as const };
  return buttonType({
    fields: [
      { key: 'label', type: 'string', tags: ['x'] },
      field('glyph'),
      { key: 'rows', type: 'table', tags: ['x'], columns: [field('mark')] },
    ],
  });
}

const specOf = (
  version: number,
  kind: 'enum' | 'icon',
  formatVersion: number,
  options?: string[],
) =>
  libSpec(version, { c: [glyphButton(kind, options), badgeType()] }, {
    formatVersion,
  } as Partial<Spec>);

describe('enum to icon: the version contract', () => {
  const previous = specOf(1, 'enum', 4);
  const codes = (next: Spec) =>
    diffSpecs(previous, next)
      .filter((c) => c.fieldKey === 'glyph' || c.fieldKey === 'rows.mark')
      .map((c) => `${c.kind} ${c.code} ${c.fieldKey}`);

  it('is additive for a field and for a table column, from the new version', () => {
    const next = specOf(2, 'icon', V);
    expect(codes(next)).toEqual([
      'additive enum-to-icon glyph',
      'additive enum-to-icon rows.mark',
    ]);
    // No `fill-field` is required.
    expect(missingMigrations(previous, next)).toEqual([]);
  });

  it('stays a breaking field-type below the new version', () => {
    const next = specOf(2, 'icon', V - 1);
    expect(codes(next)).toEqual([
      'breaking field-type glyph',
      'breaking field-type rows.mark',
    ]);
    expect(missingMigrations(previous, next).length).toBe(2);
  });

  it('stays a breaking field-type when an option is not a valid icon name', () => {
    const odd = specOf(1, 'enum', 4, ['add', 'Not An Icon!']);
    const next = specOf(2, 'icon', V);
    const list = diffSpecs(odd, next)
      .filter((c) => c.fieldKey === 'glyph')
      .map((c) => `${c.kind} ${c.code}`);
    expect(list).toEqual(['breaking field-type']);
  });

  it('keeps a plain enum-to-something-else as field-type', () => {
    const next = libSpec(
      2,
      {
        c: [
          buttonType({
            fields: [
              { key: 'label', type: 'string', tags: ['x'] },
              { key: 'glyph', type: 'string' },
              {
                key: 'rows',
                type: 'table',
                tags: ['x'],
                columns: [{ key: 'mark', type: 'string' }],
              },
            ],
          }),
          badgeType(),
        ],
      },
      { formatVersion: V } as Partial<Spec>,
    );
    expect(codes(next).every((c) => c.startsWith('breaking field-type'))).toBe(true);
  });
});

describe('enum to icon: the update keeps every value', () => {
  it('keeps stored values, empty ones included', () => {
    const previous = specOf(1, 'enum', 4);
    const p = libProject(previous, [
      { id: 'B1', type: 'button', values: { glyph: 'add' } },
      { id: 'B2', type: 'button', values: { glyph: 'brand:cog' } },
      { id: 'B3', type: 'button', values: { glyph: null } },
    ]);
    const out = runLibraryMigrations(p, specOf(2, 'icon', V), 1, { newId: idGen('N') });
    expect(valuesOf(out.project, 'B1').glyph).toBe('add');
    expect(valuesOf(out.project, 'B2').glyph).toBe('brand:cog');
    expect(valuesOf(out.project, 'B3').glyph ?? null).toBeNull();
    expect(out.losses).toEqual([]);
  });
});

describe('enum to icon: level 2 of validateLibrary', () => {
  const DIR = 'tests/fixtures/icons';
  const read = (path: string) => readFileSync(join(DIR, path), 'utf8');

  function pack(
    oldOptions: string[],
    inObject = false,
  ): { files: LibraryFile[]; previous: Spec } {
    const json = JSON.parse(read('icons.spec.json')) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const oldJson = structuredClone(json);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fieldsOf = (j: Record<string, any>) =>
      j.layers[0].annotationTypes[0].fields as unknown[];
    const enumField = { key: 'icon', type: 'enum', options: oldOptions };
    if (inObject) {
      oldJson.formatVersion = 41;
      fieldsOf(oldJson).push({ key: 'wrap', type: 'object', fields: [enumField] });
    } else {
      fieldsOf(oldJson)[0] = enumField;
    }
    const old = parseSpec(oldJson);
    if (!old.ok) throw new Error(old.errors.join('\n'));
    json.formatVersion = V;
    json.version = 2;
    if (inObject) {
      fieldsOf(json).push({
        key: 'wrap',
        type: 'object',
        fields: [{ key: 'icon', type: 'icon' }],
      });
    } else {
      fieldsOf(json)[0] = { key: 'icon', type: 'icon' };
    }
    const files: LibraryFile[] = [
      { path: 'icons.spec.json', text: JSON.stringify(json) },
      { path: 'components/badge.json', text: read('components/badge.json') },
      { path: 'icons/set.json', text: read('icons/set.json') },
    ];
    return { files, previous: old.spec };
  }

  it('warns once per old option outside the new icon set', () => {
    const { files, previous } = pack(['check', 'gone', 'missing']);
    const report = validateLibrary({ files, previous });
    expect(report.errors).toEqual([]);
    const warns = report.issues.filter((i) => i.severity === 'warning');
    expect(warns).toHaveLength(2);
    expect(warns[0]?.message).toContain('gone');
    expect(warns[1]?.message).toContain('missing');
  });

  it('warns for an enum that became an icon inside an object field', () => {
    const { files, previous } = pack(['check', 'gone'], true);
    const report = validateLibrary({ files, previous });
    expect(report.errors).toEqual([]);
    const warns = report.issues.filter((i) => i.severity === 'warning');
    const missing = warns.filter((w) => w.code === 'library.iconEnumOptionMissing');
    expect(missing).toHaveLength(1);
    expect(missing[0]?.path).toBe(
      'layers[0].annotationTypes[0].fields[2].fields[0].type',
    );
    expect(missing[0]?.message).toContain('gone');
  });

  it('is quiet when every old option is in the set', () => {
    const { files, previous } = pack(['check', 'close']);
    const report = validateLibrary({ files, previous });
    expect(report.issues.filter((i) => i.severity === 'warning')).toEqual([]);
  });
});

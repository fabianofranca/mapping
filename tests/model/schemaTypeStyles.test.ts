// Schema v30 (type styles and icon packs, stage #4147, TS2): the v29 → v30 migration changes nothing; `styles`,
// `iconPacks` and an annotation's `style` round-trip byte-identically and are written only when not empty.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  deserialize,
  migrateFrom29To30,
  migrations,
  serialize,
  specFiles,
  type Project,
} from '../../src/model';
import { addChip, addStyle, chipProject } from './styleFixtures';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const NEW_KEYS = ['styles', 'iconPacks'];

function open(text: string, specs: ReadonlyMap<string, string>) {
  const result = deserialize(text, migrations, specs);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result;
}

/** A project with a style, an annotation that uses it and an icon pack. */
function styledProject(): Project {
  let p = addStyle(
    chipProject(),
    'S1',
    { size: 'm', tint: '#AABBCC', rows: [{ text: 'r' }] },
    'Primary',
  );
  p = addChip(p, 'A1', { style: 'S1' });
  p = addChip(p, 'A2');
  return {
    ...p,
    iconPacks: [{ id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null }],
  };
}

describe('schema v31', () => {
  it('the current version is 31 and the registry has the v29 → v30 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(31);
    expect(migrations.get(29)).toBe(migrateFrom29To30);
  });

  it('the v29 → v30 migration does not change the data', () => {
    const data = { project: { id: 'fixed' }, extra: 1 };
    expect(migrateFrom29To30(data)).toEqual(data);
  });

  it('a schema 29 file opens migrated and nothing new is written back', () => {
    const p = addChip(chipProject(), 'A1');
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = 29;
    const result = open(JSON.stringify(raw), specFiles(p));
    expect(result.migratedFrom).toBe(29);
    expect(result.readOnly).toBe(false);
    expect(result.project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(result.project.styles).toBeUndefined();
    expect(result.project.iconPacks).toBeUndefined();
    const text = serialize(result.project);
    const saved = JSON.parse(text) as Raw;
    expect(saved.schemaVersion).toBe(SCHEMA_VERSION);
    for (const key of NEW_KEYS) expect(key in saved).toBe(false);
    expect(saved.annotations.every((a: Raw) => !('style' in a))).toBe(true);
    expect(text).not.toMatch(/"(style|styles|iconPacks)": /);
  });

  it('a v30 file round-trips styles, iconPacks and the annotation style byte-identically', () => {
    const p = styledProject();
    const text = serialize(p);
    const raw = JSON.parse(text) as Raw;
    expect(raw.styles).toHaveLength(1);
    expect(raw.iconPacks).toEqual([
      { id: 'brand', name: 'Brand', file: 'icons/brand.json' },
    ]);
    expect(raw.annotations.find((a: Raw) => a.id === 'A1').style).toBe('S1');
    expect('style' in raw.annotations.find((a: Raw) => a.id === 'A2')).toBe(false);

    const result = open(text, specFiles(p));
    expect(result.migratedFrom).toBeNull();
    expect(result.project.styles).toEqual(p.styles);
    expect(result.project.iconPacks).toEqual([
      { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null },
    ]);
    expect(result.project.annotations.find((a) => a.id === 'A1')?.style).toBe('S1');
    expect(serialize(result.project)).toBe(text);
  });

  it('the icons of a pack never go into the mapping.json', () => {
    const p = styledProject();
    const withIcons: Project = {
      ...p,
      iconPacks: [{ ...p.iconPacks![0]!, icons: { icons: { bolt: 'M0 0' } } as never }],
    };
    expect(serialize(withIcons)).toBe(serialize(p));
  });

  it('empty styles and iconPacks read as absent and are never written', () => {
    const p = addChip(chipProject(), 'A1');
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.styles = [];
    raw.iconPacks = [];
    const result = open(JSON.stringify(raw), specFiles(p));
    expect(result.project.styles).toBeUndefined();
    expect(result.project.iconPacks).toBeUndefined();
    const saved = JSON.parse(serialize(result.project)) as Raw;
    for (const key of NEW_KEYS) expect(key in saved).toBe(false);
    // The same for a project in memory that holds empty lists.
    const memory = JSON.parse(serialize({ ...p, styles: [], iconPacks: [] })) as Raw;
    for (const key of NEW_KEYS) expect(key in memory).toBe(false);
  });

  it('a stored `style: null` reads as absent and is never written', () => {
    const p = addChip(chipProject(), 'A1');
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.annotations[0].style = null;
    const result = open(JSON.stringify(raw), specFiles(p));
    expect(result.project.annotations[0]!.style).toBeUndefined();
    const saved = JSON.parse(serialize(result.project)) as Raw;
    expect('style' in saved.annotations[0]).toBe(false);
  });

  it('a style with an invalid shape fails to open', () => {
    const p = styledProject();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.styles[0].values = 'nope';
    expect(deserialize(JSON.stringify(raw), migrations, specFiles(p)).ok).toBe(false);
    const pack = JSON.parse(serialize(p)) as Raw;
    pack.iconPacks[0].id = 'Bad Id';
    expect(deserialize(JSON.stringify(pack), migrations, specFiles(p)).ok).toBe(false);
  });

  it('a newer version opens read-only', () => {
    const p = styledProject();
    const raw = {
      ...(JSON.parse(serialize(p)) as Raw),
      schemaVersion: SCHEMA_VERSION + 1,
    };
    const result = open(JSON.stringify(raw), specFiles(p));
    expect(result.readOnly).toBe(true);
  });
});

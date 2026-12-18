// Stage #5127, LM1 (decision 18): `icon` on a specialization layer (`formatVersion` 44). Level 1: the version gate
// and the name; level 2 (`validateLibrary`): the name is in the specialization's own set, and a specialization with
// no `icons` cannot be checked. The key is drawing only, outside the version contract.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  SPEC_LAYER_ICON_FORMAT_VERSION,
  diffSpecs,
  parseSpec,
} from '../../src/model';
import { validateLibrary, type LibraryFile } from '../../src/model/library';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DIR = 'tests/fixtures/layer-markers';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
const fixture = (): Json => JSON.parse(read('layer-markers.spec.json')) as Json;

const files = (
  spec: Json,
  icons: string | null = read('icons/icons.json'),
): LibraryFile[] => [
  { path: 'layer-markers.spec.json', text: JSON.stringify(spec) },
  ...(icons === null ? [] : [{ path: 'icons/icons.json', text: icons }]),
];

const errorsAt = (data: unknown): { path: string; message: string }[] => {
  const result = parseSpec(data);
  return result.ok
    ? []
    : result.issues.map((i) => ({ path: i.path, message: i.message }));
};

describe('formatVersion 44', () => {
  it('the version is current and listed', () => {
    expect(SPEC_LAYER_ICON_FORMAT_VERSION).toBe(44);
    expect(SPEC_FORMAT_VERSION).toBeGreaterThanOrEqual(44);
    expect(SPEC_FORMAT_VERSIONS).toContain(44);
  });

  it('a layer with an icon is accepted', () => {
    expect(errorsAt(fixture())).toEqual([]);
    const result = parseSpec(fixture());
    expect(result.ok && result.spec.layers[1]?.icon).toBe('bolt');
  });

  it('in 43 the key is refused at layers[i].icon', () => {
    expect(errorsAt({ ...fixture(), formatVersion: 43 })).toContainEqual({
      path: 'layers[1].icon',
      message: 'only allowed with formatVersion 44',
    });
  });

  it('a bad name is the name error at layers[i].icon', () => {
    const spec = fixture();
    spec.layers[1].icon = 'Bolt';
    const found = errorsAt(spec).find((e) => e.path === 'layers[1].icon');
    expect(found?.message).toContain('icon name');
    spec.layers[1].icon = 'brand:bolt';
    expect(errorsAt(spec).some((e) => e.path === 'layers[1].icon')).toBe(true);
  });

  it('changing a layer icon between two versions is not a break', () => {
    const a = parseSpec(fixture());
    const edited = fixture();
    edited.layers[1].icon = 'star';
    delete edited.layers[2].icon;
    const b = parseSpec(edited);
    if (!a.ok || !b.ok) throw new Error('fixture');
    expect(diffSpecs(a.spec, b.spec)).toEqual([]);
  });
});

describe('level 2: the layer icon in the set', () => {
  it('the fixture library passes the three levels', () => {
    const report = validateLibrary({ files: files(fixture()) });
    expect(report.issues.map((i) => `${i.severity} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('a name missing from the set is an error at layers[i].icon', () => {
    const spec = fixture();
    spec.layers[1].icon = 'nowhere';
    const report = validateLibrary({ files: files(spec) });
    expect(report.errors.map((e) => `${e.path}: ${e.message}`)).toContain(
      'layers[1].icon: the icon "nowhere" does not exist in the icon set (icons/icons.json)',
    );
  });

  it('a specialization with no icons cannot be checked', () => {
    const spec = fixture();
    delete spec.icons;
    const report = validateLibrary({ files: files(spec, null) });
    expect(report.errors.map((e) => `${e.path}: ${e.message}`)).toContain(
      'layers[1].icon: the icon "bolt" cannot be checked: the specialization does not declare icons',
    );
  });
});

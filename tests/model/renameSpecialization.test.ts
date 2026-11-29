// `renameSpecialization` (stage #3136, MZ5, decision 28): the id of an applied specialization
// changes everywhere the project cites it, in one pure step.
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  getSpecialization,
  parseSpecText,
  renameSpecialization,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

function spec(id: string): string {
  return JSON.stringify({
    format: 'mapping-spec',
    formatVersion: 4,
    id,
    name: id,
    version: 1,
    layers: [
      {
        id: 'main',
        name: 'Main',
        color: '#112233',
        annotationTypes: [{ id: 'thing', name: 'Thing', fields: [] }],
      },
    ],
  });
}

function apply(p: Project, id: string, dir = id): Project {
  const parsed = parseSpecText(spec(id));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return applySpecialization(p, parsed.spec, {
    newId: () => `LAYER-${id}`,
    packageSpecName: `${dir}.spec.json`,
  });
}

function sample(): Project {
  let p = apply(apply(emptyProject(), 'old'), 'other');
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  p = addTypedAnnotation(p, {
    id: 'A-OLD',
    markingId: 'M1',
    layerId: 'LAYER-old',
    type: { specId: 'old', typeId: 'thing' },
  });
  p = addTypedAnnotation(p, {
    id: 'A-OTHER',
    markingId: 'M1',
    layerId: 'LAYER-other',
    type: { specId: 'other', typeId: 'thing' },
  });
  return addAnnotation(p, { id: 'A-FREE', markingId: 'M1', layerId: 'L1' });
}

describe('renameSpecialization', () => {
  it('moves every citation of the id: copy id and path, layers and annotation types', () => {
    const before = sample();
    const after = renameSpecialization(before, 'old', 'new');
    expect(getSpecialization(after, 'old')).toBeNull();
    const entry = getSpecialization(after, 'new');
    expect(entry?.file).toBe('specs/new/new.spec.json');
    expect(entry?.spec?.id).toBe('new');
    expect(after.layers.find((l) => l.id === 'LAYER-old')?.spec).toEqual({
      specId: 'new',
      layerId: 'main',
    });
    expect(after.annotations.find((a) => a.id === 'A-OLD')?.type).toEqual({
      specId: 'new',
      typeId: 'thing',
    });
  });

  it('a layer named like the library follows the new id; another layer id stays', () => {
    const parsed = parseSpecText(spec('same').replace('"id":"main"', '"id":"same"'));
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const p = applySpecialization(emptyProject(), parsed.spec, {
      newId: () => 'LS',
      packageSpecName: 'same.spec.json',
    });
    expect(
      renameSpecialization(p, 'same', 'next').layers.find((l) => l.id === 'LS')?.spec,
    ).toEqual({
      specId: 'next',
      layerId: 'next',
    });
    const other = renameSpecialization(sample(), 'old', 'new');
    expect(other.layers.find((l) => l.id === 'LAYER-old')?.spec?.layerId).toBe('main');
  });

  it('leaves the annotations of other specializations and the free ones alone', () => {
    const before = sample();
    const after = renameSpecialization(before, 'old', 'new');
    for (const id of ['A-OTHER', 'A-FREE']) {
      expect(after.annotations.find((a) => a.id === id)).toBe(
        before.annotations.find((a) => a.id === id),
      );
    }
    expect(getSpecialization(after, 'other')).toBe(getSpecialization(before, 'other'));
    expect(after.layers.find((l) => l.id === 'LAYER-other')).toBe(
      before.layers.find((l) => l.id === 'LAYER-other'),
    );
  });

  it('refuses an id that is already applied, and an id that is not applied', () => {
    const before = sample();
    expect(() => renameSpecialization(before, 'old', 'other')).toThrow(
      'spec-already-applied',
    );
    expect(() => renameSpecialization(before, 'missing', 'new')).toThrow('not-found');
  });

  it('keeps no citation of the old id anywhere in the project data', () => {
    const after = renameSpecialization(sample(), 'old', 'new');
    const text = JSON.stringify({
      s: after.specializations.map((s) => [s.id, s.file]),
      l: after.layers.map((l) => l.spec),
      a: after.annotations.map((a) => a.type),
    });
    expect(text).not.toContain('"old"');
    expect(text).not.toContain('specs/old');
  });
});

// The `specId` of every place the project schema carries one. A new `specId` in the schema fails
// here so that `renameSpecialization` is extended with it.
describe('renameSpecialization: the schema citations', () => {
  it('src/model/schema.ts has exactly two `specId` places (layers and annotation types)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const text = readFileSync(join(__dirname, '../../src/model/schema.ts'), 'utf8');
    expect(text.match(/specId/g)).toHaveLength(2);
  });
});

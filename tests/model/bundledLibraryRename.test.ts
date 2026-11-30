// A bundled package that changed its id (stage #3136, MZ5, decision 28): `bundledLibraryUpdate`
// recognizes the copy under a former id and `updateSpecialization` moves it, with `renameFrom`.
import { describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  applyBundledLibrary,
  bundledLibraryUpdate,
  createMarking,
  getSpecialization,
  hasBundledLibrary,
  setFieldValue,
  updateSpecialization,
  type BundledLibrary,
} from '../../src/model';
import { emptyProject } from './fixtures';

function library(id: string, version: number, formerIds?: string[]): BundledLibrary {
  const spec = {
    format: 'mapping-spec',
    formatVersion: 4,
    id,
    name: 'Lib',
    version,
    layers: [
      {
        id: 'main',
        name: 'Main',
        color: '#112233',
        annotationTypes: [
          {
            id: 'thing',
            name: 'Thing',
            fields: [
              { key: version === 1 ? 'nome' : 'name', label: 'Name', type: 'string' },
            ],
          },
        ],
      },
    ],
    ...(version === 1
      ? {}
      : {
          migrations: [
            {
              from: 1,
              to: version,
              steps: [{ op: 'rename-field', type: 'thing', from: 'nome', to: 'name' }],
            },
          ],
        }),
  };
  return {
    id,
    specFile: `${id}.spec.json`,
    files: new Map([[`${id}.spec.json`, JSON.stringify(spec)]]),
    ...(formerIds ? { formerIds } : {}),
  };
}

const OLD = library('old', 1);
const NEW = library('new', 2, ['old']);

function oldProject() {
  let p = applyBundledLibrary(emptyProject(), OLD, { newId: () => 'LY' }).project;
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 50, height: 50 },
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LY',
    type: { specId: 'old', typeId: 'thing' },
  });
  return setFieldValue(p, 'A1', 'nome', 'Kept');
}

describe('a bundled package with a former id', () => {
  it('sees the copy under the former id as applied, and as an update', () => {
    const p = oldProject();
    expect(hasBundledLibrary(p, NEW)).toBe(true);
    const result = bundledLibraryUpdate(p, NEW);
    if (result.decision !== 'update') throw new Error(result.decision);
    expect(result).toMatchObject({ from: 1, to: 2, renameFrom: 'old' });
  });

  it('a copy under the current id has no renameFrom, and no copy is not-applied', () => {
    const { project } = applyBundledLibrary(emptyProject(), NEW);
    expect(bundledLibraryUpdate(project, NEW)).toEqual({
      decision: 'not-newer',
      from: 2,
    });
    expect(bundledLibraryUpdate(emptyProject(), NEW)).toEqual({
      decision: 'not-applied',
    });
  });

  it('updating with renameFrom renames, runs the chain and keeps every value', () => {
    const p = oldProject();
    const result = bundledLibraryUpdate(p, NEW);
    if (result.decision !== 'update') throw new Error(result.decision);
    const updated = updateSpecialization(p, result.spec, {
      renameFrom: result.renameFrom,
      packageSpecName: NEW.specFile,
    });
    expect(getSpecialization(updated, 'old')).toBeNull();
    expect(getSpecialization(updated, 'new')?.version).toBe(2);
    expect(getSpecialization(updated, 'new')?.file).toBe('specs/new/new.spec.json');
    const a = updated.annotations.find((x) => x.id === 'A1');
    expect(a?.type).toEqual({ specId: 'new', typeId: 'thing' });
    expect(a?.values).toEqual({ name: 'Kept' });
    expect(updated.layers.find((l) => l.id === 'LY')?.spec?.specId).toBe('new');
    expect(updated.layers).toHaveLength(p.layers.length);
  });
});

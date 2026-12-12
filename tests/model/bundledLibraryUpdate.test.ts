// `bundledLibraryUpdate` (stage #2081, TX2): can a project with an older copy of the notes
// library move to the built-in version? The v4 copy is the spec of the `mcp-v0.43.0` tag, under
// its former id `notas`: updating it also renames it to `notes`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_ID, NOTES_LIBRARY, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addTypedAnnotation,
  applyBundledLibrary,
  applySpecialization,
  bundledLibraryUpdate,
  createMarking,
  getSpecialization,
  parseSpecText,
  setFieldValue,
  updateBundledLibrary,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

const v4Text = readFileSync(join(__dirname, 'fixtures', 'notas-v4.spec.json'), 'utf8');

function v4Project(): Project {
  const parsed = parseSpecText(v4Text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LN' });
}

describe('bundledLibraryUpdate', () => {
  it('update: notes at version 4 move to 13 with the spec and the package files', () => {
    const result = bundledLibraryUpdate(v4Project(), NOTES_LIBRARY);
    if (result.decision !== 'update') throw new Error(result.decision);
    expect(result.from).toBe(4);
    expect(result.to).toBe(13);
    expect(result.renameFrom).toBe('notas');
    expect(result.spec.version).toBe(13);
    expect(result.packageFiles.has(NOTES_SPEC_FILE)).toBe(false);
    expect(result.packageFiles.has('components/text.json')).toBe(true);
  });

  it('not-newer: the library applied at version 13 changes nothing', () => {
    const { project } = applyBundledLibrary(emptyProject(), NOTES_LIBRARY);
    expect(bundledLibraryUpdate(project, NOTES_LIBRARY)).toEqual({
      decision: 'not-newer',
      from: 13,
    });
  });

  it('not-applied: a project without the library', () => {
    expect(bundledLibraryUpdate(emptyProject(), NOTES_LIBRARY)).toEqual({
      decision: 'not-applied',
    });
  });

  it('the result: updating brings the text type and loses no annotation', () => {
    let p = v4Project();
    const layer = p.layers.find((l) => l.spec?.specId === 'notas')!.id;
    p = createMarking(p, {
      id: 'N1',
      containerId: null,
      rect: { x: 0, y: 0, width: 240, height: 120 },
      floating: true,
    });
    p = addTypedAnnotation(p, {
      id: 'AN1',
      markingId: 'N1',
      layerId: layer,
      type: { specId: 'notas', typeId: 'nota' },
    });
    p = setFieldValue(p, 'AN1', 'texto', 'Kept');
    const result = updateBundledLibrary(p, NOTES_LIBRARY);
    if (result === null) throw new Error('no update');
    const updated = result.project;
    expect(getSpecialization(updated, 'notas')).toBeNull();
    const entry = getSpecialization(updated, NOTES_ID);
    expect(entry?.version).toBe(13);
    const types = entry?.spec?.layers.flatMap((l) => l.annotationTypes.map((t) => t.id));
    expect(types).toContain('text');
    expect(updated.annotations).toHaveLength(p.annotations.length);
    const kept = updated.annotations.find((a) => a.id === 'AN1');
    expect(kept?.type).toEqual({ specId: NOTES_ID, typeId: 'note' });
    expect(kept?.values).toMatchObject({ text: 'Kept' });
  });
});

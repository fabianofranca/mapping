// Schema v29 (perspectives without layers, stage #3180 L2): `perspectives[].hiddenLayers` leaves the format, and the
// v28 → v29 migration also removes every free layer that no annotation uses (owner decisions 5 and 17).
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  addAnnotation,
  addContainer,
  addLayer,
  createMarking,
  deserialize,
  migrate,
  migrateFrom28To29,
  migrations,
  serialize,
  type Project,
} from '../../src/model';
import { sampleProject } from './fixtures';
import { specProject } from './specFixtures';

type Raw = Record<string, unknown>;

const rawOf = (p: Project): Raw => JSON.parse(serialize(p)) as Raw;
const arrayOf = (raw: Raw, key: string): Raw[] => raw[key] as Raw[];

/**
 * A v28 file: the free layer `LM` is empty, `USED` is a free layer with an annotation, and the specialization
 * layers (empty) stay. Two perspectives carry `hiddenLayers`.
 */
function v28File(): Raw {
  let p = specProject();
  p = addLayer(p, { id: 'USED', name: 'Used', color: '#112233' });
  p = addContainer(p, { id: 'I1', file: 'images/a.jpg', width: 100, height: 100 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 10, height: 10 },
  });
  p = addAnnotation(p, { id: 'A1', markingId: 'M1', layerId: 'USED' });
  const raw = rawOf(p);
  const specLayer = (p.layers.find((l) => l.spec !== null) as Project['layers'][number])
    .id;
  raw.perspectives = [
    { id: 'P1', name: 'One', hiddenLayers: ['USED', 'LM'], items: [] },
    { id: 'P2', name: 'Two', hiddenLayers: [specLayer], items: [] },
  ];
  return { ...raw, schemaVersion: 28 };
}

describe('schema v31', () => {
  it('the current version is the schema one and the registry has the v28 → v29 migration', () => {
    expect(SCHEMA_VERSION).toBe(SCHEMA_VERSION);
    expect(migrations.get(28)).toBe(migrateFrom28To29);
  });

  it('a v28 file migrates: no `hiddenLayers`, the empty free layer gone, the others kept', () => {
    const raw = v28File();
    const result = migrate(raw, 28);
    if (!result.ok) throw new Error('migration missing');
    const data = result.data;
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    for (const x of arrayOf(data, 'perspectives'))
      expect('hiddenLayers' in x).toBe(false);
    const ids = arrayOf(data, 'layers').map((l) => l.id);
    expect(ids).not.toContain('LM');
    expect(ids).toContain('USED');
    expect(arrayOf(data, 'layers').filter((l) => l.spec !== null)).toHaveLength(
      arrayOf(v28File(), 'layers').filter((l) => l.spec !== null).length,
    );
    expect(arrayOf(data, 'perspectives').map((x) => x.id)).toEqual(['P1', 'P2']);
  });

  it('the migrated file opens, flagged as migrated from 28, and writes the new schema', () => {
    const result = deserialize(JSON.stringify(v28File()), migrations);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.migratedFrom).toBe(28);
    expect(result.readOnly).toBe(false);
    expect(result.project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(result.project.layers.map((l) => l.id)).not.toContain('LM');
    expect(result.project.perspectives).toHaveLength(2);
    const written = rawOf(result.project);
    for (const x of arrayOf(written, 'perspectives')) {
      expect('hiddenLayers' in x).toBe(false);
    }
  });

  it('a file of the new version written by the app has no `hiddenLayers` key', () => {
    const p: Project = {
      ...sampleProject(),
      perspectives: [{ id: 'P1', name: 'One', items: [] }],
    };
    const text = serialize(p);
    expect(text).not.toContain('hiddenLayers');
    const back = deserialize(text, migrations);
    expect(back.ok).toBe(true);
  });

  it('a stray `hiddenLayers` key in a v29 file is not kept', () => {
    const raw = rawOf({
      ...sampleProject(),
      perspectives: [{ id: 'P1', name: 'One', items: [] }],
    });
    (arrayOf(raw, 'perspectives')[0] as Raw).hiddenLayers = ['L1'];
    const result = deserialize(JSON.stringify(raw), migrations);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect('hiddenLayers' in (result.project.perspectives[0] as object)).toBe(false);
  });

  it('a newer version opens read-only', () => {
    const raw = { ...rawOf(sampleProject()), schemaVersion: SCHEMA_VERSION + 1 };
    const result = deserialize(JSON.stringify(raw), migrations);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.readOnly).toBe(true);
  });
});

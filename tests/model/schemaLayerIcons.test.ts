// Schema v33 (stage #5127, LM1): a free layer's `icon`, the writing order, the inconsistency on a specialization layer,
// an older version migrating and a newer one opening read-only. The v32 → v33 migration only changes the number.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  addLayer,
  deserialize,
  migrateFrom32To33,
  migrations,
  repairProject,
  serialize,
  setLayerIcon,
  specFiles,
  validateProject,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function open(text: string, p: Project) {
  const result = deserialize(text, migrations, specFiles(p));
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result;
}

function withIcons(): Project {
  let p = addLayer(emptyProject(), { id: 'F1', name: 'Spec', color: '#1E88E5' });
  p = addLayer(p, { id: 'F2', name: 'Pack', color: '#FB8C00' });
  p = setLayerIcon(p, 'F1', { spec: 'marks', name: 'bolt' });
  return setLayerIcon(p, 'F2', { pack: 'brand', name: 'star' });
}

describe('schema v33', () => {
  it('the version is at least 33 and the registry has the v32 → v33 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(33);
    expect(migrations.get(32)).toBe(migrateFrom32To33);
  });

  it('the v32 → v33 migration does not change the data', () => {
    const data = { project: { id: 'fixed' }, extra: 1 };
    expect(migrateFrom32To33(data)).toEqual(data);
  });

  it('a free layer with { spec, name } and { pack, name } round-trips, after color', () => {
    const p = withIcons();
    const text = serialize(p);
    const raw = JSON.parse(text) as Raw;
    expect(Object.keys(raw.layers[1])).toEqual(['id', 'name', 'color', 'icon', 'spec']);
    expect(raw.layers[1].icon).toEqual({ spec: 'marks', name: 'bolt' });
    expect(raw.layers[2].icon).toEqual({ pack: 'brand', name: 'star' });
    const result = open(text, p);
    expect(result.migratedFrom).toBeNull();
    expect(serialize(result.project)).toBe(text);
  });

  it('no icon stays absent and null is never written', () => {
    const p = addLayer(emptyProject(), { id: 'F1', name: 'Free', color: '#1E88E5' });
    const text = serialize(p);
    expect(text).not.toContain('"icon"');
    const raw = JSON.parse(text) as Raw;
    raw.layers[1].icon = null;
    const read = open(JSON.stringify(raw), p);
    expect(serialize(read.project)).not.toContain('"icon"');
  });

  it('a bad shape is an error at layers[i].icon', () => {
    const p = withIcons();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.layers[1].icon = { spec: 'marks', pack: 'brand', name: 'bolt' };
    const result = deserialize(JSON.stringify(raw), migrations, specFiles(p));
    expect(result.ok).toBe(false);
    const error = result.ok ? null : result.error;
    expect(error?.code).toBe('invalid-schema');
    const details = JSON.parse(
      error?.code === 'invalid-schema' ? error.details : '[]',
    ) as Raw[];
    expect(details.map((d) => d.path)).toEqual([['layers', 1, 'icon']]);
    raw.layers[1].icon = { name: 'bolt' };
    expect(deserialize(JSON.stringify(raw), migrations, specFiles(p)).ok).toBe(false);
    raw.layers[1].icon = { spec: 'marks', name: 'Bolt' };
    expect(deserialize(JSON.stringify(raw), migrations, specFiles(p)).ok).toBe(false);
  });

  it('an icon on a specialization layer is an inconsistent file and the repair drops it', () => {
    const base = withIcons();
    const p: Project = {
      ...base,
      layers: base.layers.map((l) =>
        l.id === 'F1' ? { ...l, spec: { specId: 'marks', layerId: 'events' } } : l,
      ),
    };
    const issues = validateProject(p);
    expect(issues.map((i) => `${i.entity}:${i.code}`)).toContain(
      'layer:layer-icon-on-spec',
    );
    const fixed = repairProject(p, issues);
    expect(fixed.unrepaired).toEqual([]);
    const layer = fixed.project.layers.find((l) => l.id === 'F1');
    expect(Object.hasOwn(layer ?? {}, 'icon')).toBe(false);
    expect(fixed.repaired).toContainEqual(
      expect.objectContaining({ code: 'layer-icon-on-spec', entity: 'layer', id: 'F1' }),
    );
  });

  it('a schema 32 file opens migrated, with only the number changed', () => {
    const p = addLayer(emptyProject(), { id: 'F1', name: 'Free', color: '#1E88E5' });
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = 32;
    const result = open(JSON.stringify(raw), p);
    expect(result.migratedFrom).toBe(32);
    expect(result.readOnly).toBe(false);
    expect(result.project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(result.project.layers).toEqual(p.layers);
  });

  it('a newer version (v34) opens read-only', () => {
    const p = withIcons();
    const raw = {
      ...(JSON.parse(serialize(p)) as Raw),
      schemaVersion: SCHEMA_VERSION + 1,
    };
    expect(open(JSON.stringify(raw), p).readOnly).toBe(true);
  });
});

// Schema v32 (stage #5100, A1; owner P1): `columns` on an annotation and a style, section rows, the writing order, an
// older version migrating and a newer one opening read-only. The v31 → v32 migration only changes the number.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  addColumn,
  createStyle,
  deserialize,
  migrateFrom31To32,
  migrations,
  serialize,
  specFiles,
  validateProject,
  type Project,
} from '../../src/model';
import {
  ann,
  colsProject,
  counter,
  FIELD,
  SPEC_ID,
  withItems,
} from './tableColumnsFixture';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function open(text: string, p: Project) {
  const result = deserialize(text, migrations, specFiles(p));
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result;
}

/** A project with own columns on A1, a style with columns and a section row. */
function full(): Project {
  let p = createStyle(colsProject(), {
    id: 'S1',
    type: { specId: SPEC_ID, typeId: 'chip' },
    name: 'S',
    values: {},
  });
  p = addColumn(p, { styleId: 'S1' }, FIELD, { newId: counter('s') });
  p = addColumn(p, { annotationId: 'A1' }, FIELD, { newId: counter('a') });
  return withItems(p, [
    { _id: 'r1', name: 'a', qty: 2, cxa1: 'z' },
    { _id: 's1', _section: 'Group' },
  ]);
}

describe('schema v32', () => {
  it('the version is at least 32 and the registry has the v31 → v32 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(32);
    expect(migrations.get(31)).toBe(migrateFrom31To32);
  });

  it('the v31 → v32 migration does not change the data', () => {
    const data = { project: { id: 'fixed' }, extra: 1 };
    expect(migrateFrom31To32(data)).toEqual(data);
  });

  it('columns on an annotation and a style, and section rows, round-trip byte for byte', () => {
    const p = full();
    const text = serialize(p);
    const raw = JSON.parse(text) as Raw;
    const a = raw.annotations.find((x: Raw) => x.id === 'A1');
    expect(a.columns[FIELD].map((c: Raw) => Object.keys(c))).toEqual([
      ['id', 'name', 'type'],
      ['id', 'name', 'type'],
      ['id', 'name', 'type'],
    ]);
    expect(raw.styles[0].columns[FIELD]).toHaveLength(3);
    expect(a.values[FIELD][1]).toEqual({ _id: 's1', _section: 'Group' });
    const result = open(text, p);
    expect(result.migratedFrom).toBeNull();
    expect(serialize(result.project)).toBe(text);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('writes columns last on the annotation and after the values on the style', () => {
    const raw = JSON.parse(serialize(full())) as Raw;
    expect(Object.keys(raw.annotations.find((x: Raw) => x.id === 'A1')).at(-1)).toBe(
      'columns',
    );
    expect(Object.keys(raw.styles[0]).slice(-2)).toEqual(['values', 'columns']);
  });

  it('never writes an empty object or an empty list, and reads them as absent', () => {
    const p = colsProject();
    const raw = JSON.parse(serialize(p)) as Raw;
    expect(JSON.stringify(raw)).not.toContain('"columns"');
    raw.annotations[0].columns = {};
    const empty = open(JSON.stringify(raw), p);
    expect(ann(empty.project).columns).toBeUndefined();
    raw.annotations[0].columns = { [FIELD]: [] };
    const none = open(JSON.stringify(raw), p);
    expect(ann(none.project).columns).toBeUndefined();
    expect(serialize(none.project)).not.toContain('"columns"');
  });

  it('a schema 31 file opens migrated and nothing new is written back', () => {
    const p = colsProject();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = 31;
    const result = open(JSON.stringify(raw), p);
    expect(result.migratedFrom).toBe(31);
    expect(result.readOnly).toBe(false);
    expect(result.project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(serialize(result.project)).not.toContain('"columns"');
  });

  it('a newer version (v33) opens read-only', () => {
    const p = full();
    const raw = {
      ...(JSON.parse(serialize(p)) as Raw),
      schemaVersion: SCHEMA_VERSION + 1,
    };
    expect(open(JSON.stringify(raw), p).readOnly).toBe(true);
  });

  it('a column with an invalid type fails to open', () => {
    const p = full();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.annotations[0].columns[FIELD][0].type = 'date';
    expect(deserialize(JSON.stringify(raw), migrations, specFiles(p)).ok).toBe(false);
  });
});

describe('the invariants of a list of columns', () => {
  const codes = (p: Project) => validateProject(p).map((i) => `${i.entity}:${i.code}`);
  const withList = (list: unknown[]): Project => {
    const p = colsProject();
    return {
      ...p,
      annotations: p.annotations.map((a) => ({
        ...a,
        columns: { [FIELD]: list as never },
      })),
    };
  };
  const name = { id: 'name', name: 'Name', type: 'string' };
  const qty = { id: 'qty', name: 'Qty', type: 'number' };

  it('accepts a valid list', () => {
    expect(codes(withList([name, qty]))).toEqual([]);
  });

  it('rejects a repeated, empty or reserved id', () => {
    expect(codes(withList([name, { ...qty, id: 'name' }]))).toContain(
      'annotation:columns-id',
    );
    expect(codes(withList([name, { ...qty, id: '' }]))).toContain(
      'annotation:columns-id',
    );
    expect(codes(withList([name, { ...qty, id: '_id' }]))).toContain(
      'annotation:columns-id',
    );
    expect(codes(withList([name, { ...qty, id: '_section' }]))).toContain(
      'annotation:columns-id',
    );
  });

  it('rejects an empty, untrimmed or repeated name (without case)', () => {
    expect(codes(withList([name, { ...qty, name: ' ' }]))).toContain(
      'annotation:columns-name',
    );
    expect(codes(withList([name, { ...qty, name: ' Qty' }]))).toContain(
      'annotation:columns-name',
    );
    expect(codes(withList([name, { ...qty, name: 'NAME' }]))).toContain(
      'annotation:columns-name',
    );
  });

  it('rejects a list that lacks a fixed declared column', () => {
    expect(codes(withList([qty]))).toContain('annotation:columns-fixed-missing');
  });
});

// Schema v35 (stage #5622, WF1): the marking's `weightFill`: round trip, the writing order, the 34 → 35 migration
// (identity), a non-boolean, `setChildLayout` (set, clear, invalid) and a newer file opening read-only.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  createMarking,
  deserialize,
  migrateFrom34To35,
  migrations,
  serialize,
  setChildLayout,
  specFiles,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function plain(): Project {
  return createMarking(
    { ...emptyProject(), containers: [] },
    {
      id: 'M1',
      containerId: null,
      pageId: 'PG1',
      rect: { x: 0, y: 0, width: 10, height: 10 },
    },
  );
}

const open = (text: string, p: Project) => deserialize(text, migrations, specFiles(p));
const marking = (p: Project) => p.markings.find((m) => m.id === 'M1')!;

describe('schema v35: weightFill', () => {
  it('the version is at least 35 and the registry has the 34 → 35 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(35);
    expect(migrations.get(34)).toBe(migrateFrom34To35);
    const data = { project: { id: 'fixed' }, extra: 1 };
    expect(migrateFrom34To35(data)).toEqual(data);
  });

  it('a marking with weight 1 and weightFill false round-trips, right after weight', () => {
    const p = setChildLayout(plain(), 'M1', { weight: 1, weightFill: false });
    const text = serialize(p);
    const keys = Object.keys((JSON.parse(text) as Raw).markings[0]);
    expect(keys.indexOf('weightFill')).toBe(keys.indexOf('weight') + 1);
    const result = open(text, p);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(marking(result.project).weightFill).toBe(false);
    expect(serialize(result.project)).toBe(text);
  });

  it('all five own-layout keys survive a save, in order', () => {
    const p = setChildLayout(plain(), 'M1', {
      align: 'center',
      justify: 'end',
      weight: 2,
      weightFill: false,
      span: 3,
    });
    const keys = Object.keys((JSON.parse(serialize(p)) as Raw).markings[0]);
    const from = keys.indexOf('align');
    expect(keys.slice(from, from + 5)).toEqual([
      'align',
      'justify',
      'weight',
      'weightFill',
      'span',
    ]);
  });

  it('a marking without it writes no key', () => {
    expect(serialize(plain())).not.toContain('"weightFill"');
  });

  it('a 34 project migrates to 35 with no key written', () => {
    const p = plain();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = 34;
    const result = open(JSON.stringify(raw), p);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.migratedFrom).toBe(34);
    expect(serialize(result.project)).not.toContain('"weightFill"');
  });

  it.each(['no', 0, 1, null])('a weightFill of %j is an error at the key', (value) => {
    const p = setChildLayout(plain(), 'M1', { weightFill: false });
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.markings[0].weightFill = value;
    const result = open(JSON.stringify(raw), p);
    expect(result.ok).toBe(false);
    const error = result.ok ? null : result.error;
    expect(error?.code).toBe('invalid-schema');
    const details = JSON.parse(
      error?.code === 'invalid-schema' ? error.details : '[]',
    ) as Raw[];
    expect(details.map((d) => d.path)).toEqual([['markings', 0, 'weightFill']]);
  });

  it('setChildLayout sets, clears with null and refuses a text', () => {
    const set = setChildLayout(plain(), 'M1', { weightFill: false });
    expect(marking(set).weightFill).toBe(false);
    const cleared = setChildLayout(set, 'M1', { weightFill: null });
    expect('weightFill' in marking(cleared)).toBe(false);
    expect(() =>
      setChildLayout(plain(), 'M1', { weightFill: 'no' as unknown as boolean }),
    ).toThrow(/weightFill/);
  });

  it('clearing weight leaves a stored weightFill alone', () => {
    const p = setChildLayout(plain(), 'M1', { weight: 2, weightFill: false });
    const next = setChildLayout(p, 'M1', { weight: null });
    expect(marking(next).weightFill).toBe(false);
  });

  it('a file newer than the app opens read-only', () => {
    const p = setChildLayout(plain(), 'M1', { weightFill: false });
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = SCHEMA_VERSION + 1;
    const result = open(JSON.stringify(raw), p);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.readOnly).toBe(true);
  });
});

// Schema v34 (stage #5491, A1): the marking's `align`, `justify`, `weight` and `span`: round trip, the writing order,
// the 33 → 34 migration (identity), a value outside the set, and a newer file opening read-only.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  createMarking,
  deserialize,
  migrateFrom33To34,
  migrations,
  serialize,
  setChildLayout,
  specFiles,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function withChild(): Project {
  const p = createMarking(
    { ...emptyProject(), containers: [] },
    {
      id: 'M1',
      containerId: null,
      pageId: 'PG1',
      rect: { x: 0, y: 0, width: 10, height: 10 },
    },
  );
  return setChildLayout(p, 'M1', { weight: 2, align: 'center', justify: 'end', span: 2 });
}

function open(text: string, p: Project) {
  return deserialize(text, migrations, specFiles(p));
}

describe('schema v34', () => {
  it('the version is 34 and the registry has the 33 → 34 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(34);
    expect(migrations.get(33)).toBe(migrateFrom33To34);
  });

  it('the 33 → 34 migration does not change the data', () => {
    const data = { project: { id: 'fixed' }, extra: 1 };
    expect(migrateFrom33To34(data)).toEqual(data);
  });

  it('a marking with the four keys round-trips, after `floating`/`decorative`', () => {
    const p = withChild();
    const text = serialize(p);
    const raw = JSON.parse(text) as Raw;
    const keys = Object.keys(raw.markings[0]);
    expect(keys.slice(keys.indexOf('floating') + 1, keys.indexOf('source'))).toEqual([
      'align',
      'justify',
      'weight',
      'span',
    ]);
    const result = open(text, p);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.migratedFrom).toBeNull();
    expect(serialize(result.project)).toBe(text);
  });

  it('a marking without the keys writes none', () => {
    const p = createMarking(
      { ...emptyProject(), containers: [] },
      {
        id: 'M1',
        containerId: null,
        pageId: 'PG1',
        rect: { x: 0, y: 0, width: 10, height: 10 },
      },
    );
    const text = serialize(p);
    for (const key of ['"align"', '"justify"', '"weight"', '"span"']) {
      expect(text).not.toContain(key);
    }
  });

  it('a 33 project migrates to 34 with no key written', () => {
    const p = createMarking(
      { ...emptyProject(), containers: [] },
      {
        id: 'M1',
        containerId: null,
        pageId: 'PG1',
        rect: { x: 0, y: 0, width: 10, height: 10 },
      },
    );
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = 33;
    const result = open(JSON.stringify(raw), p);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.migratedFrom).toBe(33);
    expect(serialize(result.project)).not.toContain('"weight"');
  });

  it.each([
    ['align', 'middle'],
    ['justify', 'left'],
    ['weight', 0],
    ['weight', -1],
    ['span', 0],
    ['span', 1.5],
  ])('a %s of %j is an error at markings[0].%s', (key, value) => {
    const p = withChild();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.markings[0][key] = value;
    const result = open(JSON.stringify(raw), p);
    expect(result.ok).toBe(false);
    const error = result.ok ? null : result.error;
    expect(error?.code).toBe('invalid-schema');
    const details = JSON.parse(
      error?.code === 'invalid-schema' ? error.details : '[]',
    ) as Raw[];
    expect(details.map((d) => d.path)).toEqual([['markings', 0, key]]);
  });

  it('a file newer than the app opens read-only', () => {
    const p = withChild();
    const raw = JSON.parse(serialize(p)) as Raw;
    raw.schemaVersion = SCHEMA_VERSION + 1;
    const result = open(JSON.stringify(raw), p);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.readOnly).toBe(true);
  });
});

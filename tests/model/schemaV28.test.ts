// Schema v28 (arrow layout per perspective, stage #2798 AP1): `perspectives[].arrows`, an optional list of whole
// entries `{ arrow, fromSide, toSide, points, style }`, written only when not empty and right after `items`. The
// v27 → v28 migration only changes the number and settles nothing.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  deserialize,
  migrate,
  migrateFrom27To28,
  migrations,
  serialize,
  type Perspective,
  type Project,
} from '../../src/model';
import { sampleProject } from './fixtures';
import { arrowBase, withArrow } from './arrowFixtures';

type Raw = Record<string, unknown>;

const rawOf = (p: Project): Raw => JSON.parse(serialize(p)) as Raw;
const perspectivesOf = (raw: Raw): Raw[] => raw.perspectives as Raw[];

function read(raw: Raw) {
  return deserialize(JSON.stringify(raw), migrations);
}

function opened(raw: Raw): Project {
  const result = read(raw);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.project;
}

/** `arrowBase` with the arrow `r1` (a1 → a3) and a perspective `P` showing the root G. */
function withPerspective(arrows?: Perspective['arrows']): Project {
  const p = withArrow(arrowBase(), 'r1', 'a1', 'a3');
  const perspective: Perspective = {
    id: 'P',
    name: 'View',
    items: [{ root: 'G', x: -100, y: -100 }],
    ...(arrows ? { arrows } : {}),
  };
  return { ...p, perspectives: [perspective] };
}

const entry = {
  arrow: 'r1',
  fromSide: 'left',
  toSide: null,
  points: [{ x: 5, y: 6 }],
  style: 'elbow',
} as const;

describe('schema v28', () => {
  it('the version is at least 28 and the registry has the v27 → v28 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(28);
    expect(migrations.get(27)).toBe(migrateFrom27To28);
  });

  it('the migration changes nothing but the number', () => {
    const data = { containers: [{ id: 'a' }], markings: [] };
    expect(migrateFrom27To28(data, { newId: () => 'x' } as never)).toEqual(data);
  });

  it('a v27 file migrates with only the number changed (no `arrows` key appears)', () => {
    const raw = { ...rawOf(withPerspective()), schemaVersion: 27 };
    expect(migrate(raw, 27, migrations, 28)).toEqual({
      ok: true,
      data: { ...raw, schemaVersion: 28 },
    });
    const migrated = opened(raw);
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.perspectives[0]?.arrows).toBeUndefined();
    for (const x of perspectivesOf(rawOf(migrated))) expect('arrows' in x).toBe(false);
  });

  it('a project without perspectives round-trips unchanged', () => {
    const p = sampleProject();
    expect(opened(rawOf(p))).toEqual(p);
  });

  it('a perspective with entries round-trips, with the key right after `items`', () => {
    const p = opened(rawOf(withPerspective([entry])));
    expect(p.perspectives[0]?.arrows).toEqual([entry]);
    const written = perspectivesOf(rawOf(p))[0] as Raw;
    const keys = Object.keys(written);
    expect(keys[keys.indexOf('items') + 1]).toBe('arrows');
    expect(written.arrows).toEqual([entry]);
  });

  it('an empty list is not written and reads as absent', () => {
    const written = perspectivesOf(rawOf(withPerspective([])))[0] as Raw;
    expect('arrows' in written).toBe(false);
    const raw = rawOf(withPerspective([entry]));
    (perspectivesOf(raw)[0] as Raw).arrows = [];
    const p = opened(raw);
    expect('arrows' in (perspectivesOf(rawOf(p))[0] as Raw)).toBe(false);
    // The read perspective has no `arrows` key at all (not an own key set to `undefined`).
    expect('arrows' in (p.perspectives[0] as Perspective)).toBe(false);
  });

  it.each([
    ['a bad side', { fromSide: 'middle' }],
    ['a bad style', { style: 'wavy' }],
    ['a point that is not finite', { points: [{ x: null, y: 1 }] }],
    ['a missing field', { style: undefined }],
    ['a missing side', { toSide: undefined }],
    ['a missing arrow', { arrow: undefined }],
  ])('an entry with %s is refused', (_name, patch) => {
    const raw = rawOf(withPerspective([entry]));
    const list = (perspectivesOf(raw)[0] as Raw).arrows as Raw[];
    list[0] = { ...entry, ...patch };
    expect(read(raw).ok).toBe(false);
  });
});

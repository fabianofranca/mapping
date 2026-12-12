// Schema v31 (authorship, stage #4196 AU1): optional `created` and `edited` on a marking and on an arrow, each
// `{ by?: { name, email }, at }`, written last and only when present. The v30 → v31 migration only changes the number.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  deserialize,
  migrate,
  migrateFrom30To31,
  migrations,
  serialize,
  type Project,
} from '../../src/model';
import { sampleProject } from './fixtures';
import { arrowBase, withArrow } from './arrowFixtures';

type Raw = Record<string, unknown>;

const rawOf = (p: Project): Raw => JSON.parse(serialize(p)) as Raw;
const markingsOf = (raw: Raw): Raw[] => raw.markings as Raw[];
const arrowsOf = (raw: Raw): Raw[] => raw.arrows as Raw[];

function read(raw: Raw) {
  return deserialize(JSON.stringify(raw), migrations);
}

function opened(raw: Raw): Project {
  const result = read(raw);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.project;
}

const ana = { name: 'Ana Costa', email: 'ana@example.com' };
const bruno = { name: 'Bruno Lima', email: 'bruno@example.com' };
const T1 = '2026-12-10T10:00:00.000Z';
const T2 = '2026-12-11T09:30:00.000Z';

/** The sample project with authorship on the marking M1, and on the arrow `r1` of an arrow project. */
function withStamps(): Project {
  const p = withArrow(arrowBase(), 'r1', 'a1', 'a3');
  return {
    ...p,
    markings: p.markings.map((m) =>
      m.id === 'a1'
        ? { ...m, created: { by: ana, at: T1 }, edited: { by: bruno, at: T2 } }
        : m,
    ),
    arrows: p.arrows.map((a) =>
      a.id === 'r1' ? { ...a, created: { at: T1 }, edited: { by: bruno, at: T2 } } : a,
    ),
  };
}

describe('schema v31', () => {
  it('the version is at least 31 and the registry has the v30 → v31 migration', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(31);
    expect(migrations.get(30)).toBe(migrateFrom30To31);
  });

  it('a v31 file with created and edited on a marking and an arrow round-trips byte for byte', () => {
    const text = serialize(withStamps());
    const raw = JSON.parse(text) as Raw;
    const marking = markingsOf(raw).find((m) => m.id === 'a1');
    const arrow = arrowsOf(raw)[0];
    expect(marking?.created).toEqual({ by: ana, at: T1 });
    expect(marking?.edited).toEqual({ by: bruno, at: T2 });
    expect(arrow?.created).toEqual({ at: T1 });
    expect(arrow?.edited).toEqual({ by: bruno, at: T2 });
    const result = deserialize(text, migrations);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(serialize(result.project)).toBe(text);
  });

  it('writes created then edited last on the marking and on the arrow, and by then at in the stamp', () => {
    const raw = rawOf(withStamps());
    const markingKeys = Object.keys(markingsOf(raw).find((m) => m.id === 'a1') ?? {});
    expect(markingKeys.slice(-2)).toEqual(['created', 'edited']);
    const arrowKeys = Object.keys(arrowsOf(raw)[0] ?? {});
    expect(arrowKeys.slice(-2)).toEqual(['created', 'edited']);
    const marking = markingsOf(raw).find((m) => m.id === 'a1');
    expect(Object.keys((marking?.created ?? {}) as Raw)).toEqual(['by', 'at']);
    expect(Object.keys(((marking?.created as Raw).by ?? {}) as Raw)).toEqual([
      'name',
      'email',
    ]);
  });

  it('writes the keys in this order even when the in-memory object has them in another', () => {
    const p = withStamps();
    const scrambled: Project = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'a1'
          ? {
              ...m,
              created: { at: T1, by: { email: ana.email, name: ana.name } },
              edited: { at: T2, by: { email: bruno.email, name: bruno.name } },
            }
          : m,
      ),
    };
    expect(serialize(scrambled)).toBe(serialize(p));
  });

  it('a stamp without by is valid', () => {
    const raw = rawOf(withStamps());
    const marking = markingsOf(raw).find((m) => m.id === 'a1');
    if (!marking) throw new Error('fixture');
    marking.created = { at: T1 };
    marking.edited = { at: T2 };
    const project = opened(raw);
    const m = project.markings.find((x) => x.id === 'a1');
    expect(m?.created).toEqual({ at: T1 });
    expect(m?.edited).toEqual({ at: T2 });
    expect(m?.created).not.toHaveProperty('by');
  });

  it('writes no key for an absent created or edited, and never null', () => {
    const raw = rawOf(sampleProject());
    for (const m of markingsOf(raw)) {
      expect(m).not.toHaveProperty('created');
      expect(m).not.toHaveProperty('edited');
    }
    expect(JSON.stringify(raw)).not.toContain('"created": null');
    expect(JSON.stringify(raw)).not.toContain('"edited": null');
    const withOnlyCreated = {
      ...sampleProject(),
    };
    const first = withOnlyCreated.markings[0];
    if (!first) throw new Error('fixture');
    const text = serialize({
      ...withOnlyCreated,
      markings: [
        { ...first, created: { at: T1 }, edited: undefined },
        ...withOnlyCreated.markings.slice(1),
      ],
    });
    expect(text).not.toContain('"edited"');
    expect(text).not.toMatch(/"(created|edited)": null/);
  });

  it('refuses a stamp that is an empty object, with the path', () => {
    const raw = rawOf(withStamps());
    const marking = markingsOf(raw).find((m) => m.id === 'a1');
    if (!marking) throw new Error('fixture');
    marking.created = {};
    const result = read(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(JSON.stringify(result.error)).toContain('created');
  });

  it('refuses an empty by.name and an empty by.email, with the path', () => {
    for (const bad of [
      { name: '', email: 'a@example.com' },
      { name: '   ', email: 'a@example.com' },
      { name: 'Ana', email: '' },
      { name: 'Ana', email: '  ' },
    ]) {
      const raw = rawOf(withStamps());
      const marking = markingsOf(raw).find((m) => m.id === 'a1');
      if (!marking) throw new Error('fixture');
      marking.edited = { by: bad, at: T2 };
      const result = read(raw);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(JSON.stringify(result.error)).toContain('edited');
    }
  });

  it('refuses a bad at, on a marking and on an arrow', () => {
    for (const at of ['yesterday', '2026-12-10', '', 7]) {
      const raw = rawOf(withStamps());
      const marking = markingsOf(raw).find((m) => m.id === 'a1');
      if (!marking) throw new Error('fixture');
      marking.created = { by: ana, at };
      expect(read(raw).ok).toBe(false);
      const raw2 = rawOf(withStamps());
      const arrow = arrowsOf(raw2)[0];
      if (!arrow) throw new Error('fixture');
      arrow.edited = { by: ana, at };
      expect(read(raw2).ok).toBe(false);
    }
  });

  it('reads at with a time zone in UTC, like every other date', () => {
    const raw = rawOf(withStamps());
    const marking = markingsOf(raw).find((m) => m.id === 'a1');
    if (!marking) throw new Error('fixture');
    marking.created = { by: ana, at: '2026-12-10T07:00:00.000-03:00' };
    const m = opened(raw).markings.find((x) => x.id === 'a1');
    expect(m?.created?.at).toBe('2026-12-10T10:00:00.000Z');
  });

  it('trims the name and the email of by', () => {
    const raw = rawOf(withStamps());
    const marking = markingsOf(raw).find((m) => m.id === 'a1');
    if (!marking) throw new Error('fixture');
    marking.created = {
      by: { name: '  Ana Costa ', email: ' ana@example.com ' },
      at: T1,
    };
    expect(opened(raw).markings.find((x) => x.id === 'a1')?.created?.by).toEqual(ana);
  });

  it('the migration changes nothing but the number: a v30 file migrates to 31 with no key added', () => {
    const data = {
      containers: [{ id: 'a' }],
      markings: [{ id: 'm' }],
      arrows: [{ id: 'r' }],
    };
    expect(migrateFrom30To31(data)).toEqual(data);

    const v31 = rawOf(sampleProject());
    const v30: Raw = { ...v31, schemaVersion: 30 };
    const migrated = migrate(v30, 30, migrations);
    expect(migrated.ok).toBe(true);
    const project = opened(v30);
    expect(project.schemaVersion).toBe(SCHEMA_VERSION);
    for (const m of project.markings) {
      expect(m).not.toHaveProperty('created');
      expect(m).not.toHaveProperty('edited');
    }
    const text = serialize(project);
    for (const key of ['"created"', '"edited"']) expect(text).not.toContain(key);
  });
});

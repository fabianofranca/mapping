import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  diffSpecs,
  migrationChain,
  migrationRoute,
  missingMigrations,
  parseSpecText,
  runLibraryMigrations,
  specializationUpdateImpact,
  updateSpecialization,
  type Spec,
  type SpecMigration,
  type SpecMigrationStep,
} from '../../src/model';
import { annotationOf, libProject, valuesOf } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

// Migrations across versions without entries (stage #4555, MG1; decisions 15 to 19): the route
// skips each run of versions with no `migrations` entry, and the proof that nothing breaks in
// the skipped range is `missingMigrations` against the applied copy. The fixture is
// `tests/fixtures/migration-gap/`: v1 and v5, with entries only for 3 → 4 and 4 → 5.

function load(version: 'v1' | 'v5'): Spec {
  const text = readFileSync(
    join(
      process.cwd(),
      'tests',
      'fixtures',
      'migration-gap',
      version,
      'migration-gap.spec.json',
    ),
    'utf8',
  );
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const v1 = load('v1');
const v5 = load('v5');

const step: SpecMigrationStep = { op: 'remove-type', type: 'x', mode: 'delete' };
const entry = (from: number, to: number): SpecMigration => ({ from, to, steps: [step] });

/** A spec at `version` with only the given entries (the types do not matter for the route). */
function shell(version: number, ...migrations: SpecMigration[]): Spec {
  return { ...v5, version, migrations };
}

describe('migrationRoute', () => {
  it('a gap at the start: skips up to the first entry', () => {
    const route = migrationRoute(shell(5, entry(3, 4), entry(4, 5)), 1);
    expect(route).toEqual({
      chain: [entry(3, 4), entry(4, 5)],
      skipped: [{ from: 1, to: 3 }],
    });
  });

  it('a gap in the middle: skips between two entries', () => {
    const route = migrationRoute(shell(5, entry(1, 2), entry(4, 5)), 1);
    expect(route).toEqual({
      chain: [entry(1, 2), entry(4, 5)],
      skipped: [{ from: 2, to: 4 }],
    });
  });

  it('a gap at the end: skips from the last entry to the new version', () => {
    const route = migrationRoute(shell(5, entry(1, 2), entry(2, 3)), 1);
    expect(route).toEqual({
      chain: [entry(1, 2), entry(2, 3)],
      skipped: [{ from: 3, to: 5 }],
    });
  });

  it('two gaps: lists each run of versions without entries', () => {
    const route = migrationRoute(shell(8, entry(2, 3), entry(5, 6)), 1);
    expect(route?.skipped).toEqual([
      { from: 1, to: 2 },
      { from: 3, to: 5 },
      { from: 6, to: 8 },
    ]);
  });

  it('with no migrations: the whole range is skipped, with an empty chain', () => {
    expect(migrationRoute(shell(3), 1)).toEqual({
      chain: [],
      skipped: [{ from: 1, to: 3 }],
    });
  });

  it('no gap: nothing skipped', () => {
    expect(migrationRoute(shell(3, entry(1, 2), entry(2, 3)), 1)).toEqual({
      chain: [entry(1, 2), entry(2, 3)],
      skipped: [],
    });
  });

  it('already at the new version: an empty route', () => {
    expect(migrationRoute(shell(3, entry(1, 2)), 3)).toEqual({ chain: [], skipped: [] });
  });

  it('an entry that straddles the applied version is never taken', () => {
    // applied at 2: the 1 → 3 entry starts before it, so 2 → 3 is a gap
    const route = migrationRoute(shell(3, entry(1, 3)), 2);
    expect(route).toEqual({ chain: [], skipped: [{ from: 2, to: 3 }] });
  });

  it('a repeated `from`: the first entry wins', () => {
    const first = entry(1, 2);
    const second: SpecMigration = { from: 1, to: 2, steps: [{ ...step, type: 'y' }] };
    expect(migrationRoute(shell(2, first, second), 1)?.chain).toEqual([first]);
  });

  it('is still undefined when `from` is past the version', () => {
    expect(migrationRoute(shell(3, entry(1, 2)), 4)).toBeUndefined();
  });

  it('is still undefined for an entry that does not advance or passes the version', () => {
    expect(migrationRoute(shell(3, entry(1, 1)), 1)).toBeUndefined();
    expect(migrationRoute(shell(3, entry(1, 2), entry(2, 1)), 1)).toBeUndefined();
    expect(migrationRoute(shell(3, entry(1, 4)), 1)).toBeUndefined();
    // the entry found after a gap is checked the same way
    expect(migrationRoute(shell(3, entry(2, 2)), 1)).toBeUndefined();
  });

  it('migrationChain is the route chain', () => {
    const next = shell(5, entry(3, 4), entry(4, 5));
    expect(migrationChain(next, 1)).toEqual([entry(3, 4), entry(4, 5)]);
    expect(migrationChain(shell(3), 1)).toEqual([]);
    expect(migrationChain(shell(3, entry(1, 2)), 4)).toBeUndefined();
  });
});

describe('the proof against the applied copy', () => {
  it('v1 → v5 of the fixture: every break is covered by a later step', () => {
    expect(
      diffSpecs(v1, v5)
        .filter((c) => c.kind === 'breaking')
        .map((c) => `${c.code}:${c.typeId ?? ''}:${c.fieldKey ?? ''}`),
    ).toEqual(['removed-field:card:legacy', 'removed-type:badge:']);
    expect(missingMigrations(v1, v5)).toEqual([]);
  });

  it('without the rename-field step, `removed-field legacy` is missing', () => {
    const next: Spec = {
      ...v5,
      migrations: [{ from: 4, to: 5, steps: [v5.migrations![1]!.steps[0]!] }],
    };
    const missing = missingMigrations(v1, next);
    expect(missing.map((c) => `${c.code}:${c.fieldKey}`)).toEqual([
      'removed-field:legacy',
    ]);
  });

  it('a break of the skipped range that no later step covers is still missing', () => {
    // v5 also drops `subtitle`'s sibling `title`, in the range with no entry
    const card = v5.layers[0]!.annotationTypes[0]!;
    const next: Spec = {
      ...v5,
      layers: [
        {
          ...v5.layers[0]!,
          annotationTypes: [
            { ...card, fields: card.fields.filter((f) => f.key !== 'title') },
            ...v5.layers[0]!.annotationTypes.slice(1),
          ],
        },
      ],
    };
    expect(missingMigrations(v1, next).map((c) => `${c.code}:${c.fieldKey}`)).toEqual([
      'removed-field:title',
    ]);
  });

  it('applied at v3: only the entries from 3 onward count, with nothing skipped', () => {
    expect(migrationRoute(v5, 3)?.skipped).toEqual([]);
    expect(missingMigrations({ ...v1, version: 3 }, v5)).toEqual([]);
  });
});

describe('the update across the gap', () => {
  const project = () =>
    libProject(v1, [
      { id: 'C1', type: 'card', values: { title: 'Home', legacy: 'old text' } },
      { id: 'B1', type: 'badge', values: { text: 'new' } },
    ]);

  it('moves `legacy` to `note` and turns `badge` into a free annotation', () => {
    const updated = updateSpecialization(project(), v5, { newId: idGen('U') });
    expect(valuesOf(updated, 'C1')).toMatchObject({ title: 'Home', note: 'old text' });
    expect(valuesOf(updated, 'C1')).not.toHaveProperty('legacy');
    const free = annotationOf(updated, 'B1');
    expect(free.type).toBeNull();
    expect(free.entries.map((e) => [e.key, e.value])).toEqual([['text', 'new']]);
  });

  it('is refused when the later steps do not cover a break', () => {
    const next: Spec = {
      ...v5,
      migrations: [{ from: 4, to: 5, steps: [v5.migrations![1]!.steps[0]!] }],
    };
    expect(() => updateSpecialization(project(), next, { newId: idGen('U') })).toThrow(
      /spec-missing-migrations|missing/i,
    );
  });

  it('the impact reports the skipped range and the steps of the route', () => {
    const impact = specializationUpdateImpact(project(), v5);
    expect(impact.skipped).toEqual([{ from: 1, to: 3 }]);
    expect(impact.migrations.map((s) => s.op)).toEqual(['rename-field', 'remove-type']);
    expect(impact.refused).toBe(false);
    expect(impact.missingMigrations).toEqual([]);
  });

  it('the impact of an update with no gap skips nothing', () => {
    const next: Spec = { ...v1, version: 2, migrations: [entry(1, 2)] };
    expect(specializationUpdateImpact(project(), next).skipped).toEqual([]);
  });

  it('without the applied copy, the steps after the gap still run', () => {
    // `runLibraryMigrations` reads the route, with no comparison (decision 17)
    const run = runLibraryMigrations(project(), v5, 1, { newId: idGen('U') });
    expect(run.steps.map((s) => [s.from, s.to, s.step.op])).toEqual([
      [3, 4, 'rename-field'],
      [4, 5, 'remove-type'],
    ]);
    expect(valuesOf(run.project, 'C1')).toMatchObject({ note: 'old text' });
  });
});

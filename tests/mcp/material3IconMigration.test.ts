import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  applySpecialization,
  runLibraryMigrations,
  serialize,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { annotationOf, libProject, row } from '../model/libraryMigrationFixtures';
import { idGen } from '../model/specFixtures';
import { LIB, asVersion22, migration, spec23 } from '../support/material3V22';
import { ok } from './proposalSupport';
import {
  PNG_1X1,
  allIds,
  codeOf,
  connect,
  uuidFor,
  withUuids,
  type Connection,
} from './workspace';

// A3 of #5319 (decision 14): the 35 icon fields of the Material 3 (Compose) library became `icon` (snake_case
// names of the full set) and version 23 migrates a v22 project (Compose names) with a `map-values` step per field.

/** The key of each field that became `icon`, per type (a table column is `<table>.<column>`). */
function iconFields(spec: Spec): { type: string; path: string[] }[] {
  const found: { type: string; path: string[] }[] = [];
  for (const layer of spec.layers)
    for (const t of layer.annotationTypes)
      for (const f of t.fields ?? []) {
        if (f.type === 'icon') found.push({ type: t.id, path: [f.key] });
        if (f.type === 'table')
          for (const c of f.columns ?? [])
            if (c.type === 'icon') found.push({ type: t.id, path: [f.key, c.key] });
      }
  return found;
}

describe('the 31 icon fields (decision 14 of #5319; 35 before B2 and B3 of #5493 turned the bar actions into children)', () => {
  it('are all `icon`, with no suggestions and a snake_case default', () => {
    // A4 (#5493): the four `items.icon` columns became the `icon` field of the five item types (32 after B2 and A4).
    // A5: the four columns of tabs, segments and menu are five fields of the item types (two tab types).
    // B3 (#5565): the two action icons of the top app bar are `icon-button` children now.
    // A6: the sheet's `items.icon` column left too (its rows are list items, which already have their icon fields).
    expect(iconFields(spec23)).toHaveLength(30);
    const text = readFileSync(join(LIB, 'material3-compose.spec.json'), 'utf8');
    expect(text).not.toContain('"suggestions"');
    expect(spec23.version).toBe(29);
  });

  it('the 22 → 23 entry has one map-values step per field, each with the 164 Compose names', () => {
    const steps = migration?.steps ?? [];
    expect(steps).toHaveLength(35);
    for (const s of steps) {
      expect(s.op).toBe('map-values');
      if (s.op === 'map-values') expect(Object.keys(s.values)).toHaveLength(164);
    }
    expect(spec23.migrations?.some((m) => m.from === 1 && m.to === 22)).toBe(true);
  });
});

describe('a v22 project updated to v23', () => {
  const v22 = asVersion22(spec23);
  const base = (): Project => {
    const p = libProject(v22, [
      {
        id: 'T1',
        type: 'text-field',
        values: { leadingIcon: 'Email', trailingIcon: 'ShoppingCart' },
      },
      {
        id: 'T2',
        type: 'text-field',
        values: { leadingIcon: 'rocket', trailingIcon: 'Rocket' },
      },
      { id: 'T3', type: 'text-field', values: { leadingIcon: null } },
      {
        id: 'N1',
        type: 'navigation-bar',
        values: {
          items: [
            row('R1', { label: 'Mail', icon: 'Email', selected: 'true' }),
            row('R2', { label: 'Empty', icon: null, selected: 'false' }),
          ],
        },
      },
    ]);
    return p;
  };

  it('maps the Compose names, keeps the other valid names and reports no loss', () => {
    const out = runLibraryMigrations(base(), spec23, 22, { newId: idGen('N') });
    const v = (id: string) => annotationOf(out.project, id).values ?? {};
    expect(v('T1')).toMatchObject({
      leadingIcon: 'email',
      trailingIcon: 'shopping_cart',
    });
    // `rocket` is a name of the set: kept. `Rocket` is not a name and not a Compose one: kept as it is.
    expect(v('T2')).toMatchObject({ leadingIcon: 'rocket', trailingIcon: 'Rocket' });
    expect(v('T3').leadingIcon ?? null).toBeNull();
    // A4 (#5493): the rows of `items` became `navigation-bar-item` children (24 → 27), the icon already mapped.
    const kids = out.project.markings.filter(
      (m) => m.parentId === annotationOf(out.project, 'N1').markingId,
    );
    expect(kids).toHaveLength(2);
    const icons = kids.map(
      (m) => out.project.annotations.find((a) => a.markingId === m.id)?.values?.['icon'],
    );
    expect(icons[0]).toBe('email');
    expect(icons[1] ?? null).toBeNull();
    expect(out.losses).toEqual([]);
  });

  it('the v22 package against itself needs no further migration: validate_library level 2 has no missing one', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mapping-mcp-a3-'));
    const prev = join(root, 'projetos', 'p', 'specs', 'v22');
    mkdirSync(prev, { recursive: true });
    cpSync(LIB, join(root, 'projetos', 'p', 'specs', 'material3-compose'), {
      recursive: true,
    });
    writeFileSync(join(prev, 'material3-compose.spec.json'), JSON.stringify(v22));
    const mcp = await connect([root]);
    try {
      const result = ok(
        await mcp.call<{ valid: boolean; errors: { message?: string }[] }>(
          'validate_library',
          {
            path: 'projetos/p/specs/material3-compose',
            previous: 'projetos/p/specs/v22/material3-compose.spec.json',
            level: 2,
          },
        ),
      );
      expect(result.errors.filter((e) => /migration/i.test(e.message ?? ''))).toEqual([]);
    } finally {
      await mcp.close();
    }
  });
});

describe('plan_changes with a name that is not in the set', () => {
  let root: string;
  let mcp: Connection;
  let screenRef = '';
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'mapping-mcp-a3b-'));
    let p = applySpecialization(emptyProject(), spec23, {
      newId: idGen('LM'),
      packageSpecName: 'material3-compose.spec.json',
    });
    p = addContainer(p, { id: 'SCREEN', file: 'images/a.png', width: 360, height: 800 });
    const dir = join(root, 'projetos', 'p');
    mkdirSync(join(dir, 'images'), { recursive: true });
    writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
    const uuids = Object.fromEntries([...allIds(p)].map((id) => [id, uuidFor(id)]));
    screenRef = `mapping://p/i/${codeOf(uuids['SCREEN']!)}`;
    writeFileSync(join(dir, 'mapping.json'), withUuids(serialize(p), Object.keys(uuids)));
    cpSync(LIB, join(dir, 'specs', 'material3-compose'), { recursive: true });
    mcp = await connect([root]);
  });
  afterAll(async () => {
    await mcp?.close();
  });

  it('answers an invalid-value issue for `leadingIcon: "Mail"` and none for `mail`', async () => {
    const plan = (icon: string) =>
      mcp.call<{ errors?: { code?: string; message?: string }[] }>('plan_changes', {
        project: 'p',
        operations: [
          {
            op: 'create_marking',
            container: screenRef,
            rect: { x: 0, y: 0, width: 300, height: 56 },
            annotation: {
              type: 'material3-compose/text-field',
              values: { leadingIcon: icon },
            },
          },
        ],
      });
    const bad = JSON.stringify(await plan('Mail'));
    expect(bad).toContain('invalid-value');
    const good = JSON.stringify(await plan('mail'));
    expect(good).not.toContain('invalid-value');
  });
});

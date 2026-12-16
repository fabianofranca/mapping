import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  applySpecialization,
  parseSpecText,
  runLibraryMigrations,
  serialize,
  type Project,
  type Spec,
  type SpecAnnotationType,
  type SpecField,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { annotationOf, libProject, row } from '../model/libraryMigrationFixtures';
import { idGen } from '../model/specFixtures';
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

const LIB = join(__dirname, '../../libraries/material3-compose');
const spec23 = (() => {
  const parsed = parseSpecText(
    readFileSync(join(LIB, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!parsed.ok)
    throw new Error(
      'unreadable library: ' +
        JSON.stringify(parsed).slice(0, 200) +
        JSON.stringify(
          (parsed as any).issues
            .map((i: any) => i.path + ' ' + i.message)
            .filter((v: string, i: number) => i < 40),
        ),
    );
  return parsed.spec;
})();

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

const migration = spec23.migrations?.find((m) => m.from === 22 && m.to === 23);

/** Version 22 had no `imageVector` code and labeled the icon types by their icon field. */
function oldIconType(t: SpecAnnotationType): SpecAnnotationType {
  const labels: Record<string, string> = {
    icon: 'imageVector',
    'icon-button': 'icon',
    'icon-toggle-button': 'icon',
  };
  const out = { ...t } as SpecAnnotationType & {
    code?: Record<string, Record<string, unknown>>;
  };
  if (labels[t.id] !== undefined) out.labelField = labels[t.id]!;
  const compose = out.code?.compose;
  if (t.id === 'icon' && compose !== undefined) {
    const { imageVector: _p, ...params } = (compose.params ?? {}) as Record<
      string,
      unknown
    >;
    const { imageVector: _v, ...values } = (compose.values ?? {}) as Record<
      string,
      unknown
    >;
    out.code = { ...out.code, compose: { ...compose, params, values } };
  }
  return out;
}

/** The package as it was at version 22: the 35 fields are `string` with the Compose names as suggestions. */
function asVersion22(spec: Spec): Spec {
  const steps = migration?.steps ?? [];
  const compose = (type: string, field: string): Record<string, string> => {
    const s = steps.find(
      (x) => x.op === 'map-values' && x.type === type && x.field === field,
    );
    return s?.op === 'map-values' ? s.values : {};
  };
  const revert = (type: string, f: SpecField, path: string): SpecField => {
    if (f.type !== 'icon') return f;
    const values = compose(type, path);
    const back = Object.fromEntries(Object.entries(values).map(([k, v]) => [v, k]));
    const { default: def, ...rest } = f as SpecField & { default?: string };
    return {
      ...rest,
      type: 'string',
      suggestions: Object.keys(values),
      ...(def === undefined ? {} : { default: back[def] ?? def }),
    } as SpecField;
  };
  const layers = spec.layers.map((l) => ({
    ...l,
    annotationTypes: l.annotationTypes.map((t): SpecAnnotationType => ({
      ...t,
      fields: (t.fields ?? []).map((f) =>
        f.type === 'table'
          ? {
              ...f,
              columns: (f.columns ?? []).map((c) =>
                revert(t.id, c as SpecField, `${f.key}.${c.key}`),
              ),
            }
          : revert(t.id, f, f.key),
      ),
    })),
  }));
  return {
    ...spec,
    version: 22,
    layers: layers.map((l) => ({
      ...l,
      annotationTypes: l.annotationTypes.map((t) => oldIconType(t)),
    })),
    migrations: (spec.migrations ?? []).filter((m) => !(m.from === 22 && m.to === 23)),
  } as Spec;
}

describe('the 35 icon fields (decision 14 of #5319)', () => {
  it('are all `icon`, with no suggestions and a snake_case default', () => {
    expect(iconFields(spec23)).toHaveLength(35);
    const text = readFileSync(join(LIB, 'material3-compose.spec.json'), 'utf8');
    expect(text).not.toContain('"suggestions"');
    expect(spec23.version).toBe(23);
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
    const items = v('N1').items as { cells?: Record<string, unknown> }[] | undefined;
    const cells = (items ?? []).map((r) => JSON.stringify(r));
    expect(cells[0]).toContain('"email"');
    expect(cells[1]).not.toContain('"email"');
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

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptAllAndApply, ok, propose, type Proposed } from './proposalSupport';
import { connect, type Connection } from './workspace';

// `import_format` of a format with scope `marking`, with and without `marking` (stage #3609, B1, decisions 21 to 24)
// on `tests/fixtures/marking-import`: a card with two rows, a second card with the same name and an arrow.

const FIXTURE = 'tests/fixtures/marking-import';
const FORMAT = 'marking-import/card-json';
const PROJECT = 'mi';

interface Planned {
  valid: boolean;
  errors?: { index: number; code: string; message: string; candidates?: string[] }[];
  warnings?: { code: string; op?: number; message: string }[];
  imports?: {
    op: number;
    format: string;
    marking?: string;
    created: string[];
    updated: string[];
    warnings: string[];
  }[];
  summary: string[];
  created: { op: number; alias?: string; kind: string; ref?: string }[];
}

let base: string;
let root: string;
let dir: string;
let mcp: Connection;
let refs: Record<string, string>;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-b1-'));
  root = join(base, 'root');
  mkdirSync(root, { recursive: true });
  mcp = await connect([root]);
  refs = await makeProject();
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

const profile = (rows: { label: string; value: string }[], title = 'Profile') =>
  JSON.stringify({ title, rows });

const BASE_ROWS = [
  { label: 'Name', value: 'Ada' },
  { label: 'Role', value: 'Engineer' },
];

async function makeProject(): Promise<Record<string, string>> {
  ok(await mcp.call('create_project', { path: PROJECT, name: 'MI', notes: false }));
  dir = join(root, PROJECT);
  cpSync(FIXTURE, join(root, 'lib'), { recursive: true });
  const applied = await propose(mcp, PROJECT, [
    { op: 'apply_specialization', file: 'lib' },
  ]);
  acceptAllAndApply(dir, applied.proposal.id);
  cpSync(join(dir, 'proposals', applied.proposal.id, 'specs'), join(dir, 'specs'), {
    recursive: true,
    force: false,
  });
  const seeded = await propose(mcp, PROJECT, [
    { op: 'import_format', format: FORMAT, text: profile(BASE_ROWS) },
    {
      op: 'add_container',
      as: '$c2',
      name: 'Other',
      width: 600,
      height: 600,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      as: '$twin',
      container: '$c2',
      rect: { x: 20, y: 20, width: 300, height: 200 },
      name: 'Profile',
      annotation: { type: 'marking-import/card', values: { title: 'Twin' } },
    },
    {
      op: 'create_marking',
      as: '$loose',
      container: '$c2',
      rect: { x: 340, y: 20, width: 100, height: 60 },
      name: 'Loose',
      annotation: { type: 'marking-import/row', values: { label: 'X', value: 'y' } },
    },
    {
      op: 'create_marking',
      as: '$solo',
      container: '$c2',
      rect: { x: 340, y: 120, width: 300, height: 200 },
      name: 'Solo',
      annotation: { type: 'marking-import/card', values: { title: 'Solo' } },
    },
    { op: 'create_arrow', as: '$arrow', from: '$twin', to: '$loose' },
  ]);
  acceptAllAndApply(dir, seeded.proposal.id);
  const list = ok(
    await mcp.call<{ markings: { ref: string; name: string | null }[] }>(
      'list_markings',
      { project: PROJECT },
    ),
  );
  const card = list.markings.find(
    (m) =>
      m.name === 'Profile' &&
      !seeded.created.some((c) => c.ref === m.ref && c.alias === '$twin'),
  );
  const twin = seeded.created.find((c) => c.alias === '$twin')!.ref!;
  return {
    card: card?.ref ?? '',
    twin,
    solo: seeded.created.find((c) => c.alias === '$solo')!.ref!,
    arrow: seeded.created.find((c) => c.alias === '$arrow')!.ref!,
  };
}

const importInto = (marking: string | undefined, text: string, extra = {}) =>
  mcp.call<Planned>('plan_changes', {
    project: PROJECT,
    operations: [
      {
        op: 'import_format',
        format: FORMAT,
        text,
        ...(marking === undefined ? {} : { marking }),
        ...extra,
      },
    ],
  });

describe('the marking-import fixture', () => {
  it('passes validate_library with no error and no warning', async () => {
    const result = ok(
      await mcp.call<{ valid: boolean; errors: unknown[]; warnings?: unknown[] }>(
        'validate_library',
        { path: 'lib' },
      ),
    );
    expect(result.errors, JSON.stringify(result.errors)).toEqual([]);
    expect(result.warnings ?? [], JSON.stringify(result.warnings)).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('generate reproduces the example', async () => {
    const out = ok(
      await mcp.call<{ text: string }>('export_format', {
        project: PROJECT,
        format: FORMAT,
        marking: refs.card!,
      }),
    );
    expect(JSON.parse(out.text)).toEqual({ title: 'Profile', rows: BASE_ROWS });
    expect(JSON.parse(readFileSync(`${FIXTURE}/examples/profile.json`, 'utf8'))).toEqual(
      JSON.parse(out.text),
    );
  });
});

describe('import_format with `marking`', () => {
  it('parse gets the target and only its subtree; the plugin updates in place', async () => {
    const code = refs.card!.split('/').pop()!;
    for (const marking of [refs.card!, `m/${code}`, code]) {
      const planned = ok(
        await importInto(
          marking,
          profile(
            [
              { label: 'Name', value: 'Grace' },
              { label: 'Role', value: 'Engineer' },
            ],
            'Profile 2',
          ),
        ),
      );
      expect(planned.valid, JSON.stringify(planned)).toBe(true);
      const view = planned.imports![0]!;
      expect(view.marking, marking).toBe(refs.card);
      expect(view.created, marking).toEqual([]);
      // The card's title and the changed row value are updates of the existing annotations.
      expect(view.updated.length, marking).toBe(2);
      expect(view.warnings, marking).toEqual([]);
    }
  });

  it('a new label is a row created inside the target; a missing label stays, with the plugin warning', async () => {
    const planned = ok(
      await importInto(
        refs.card!,
        profile([
          { label: 'Name', value: 'Ada' },
          { label: 'Email', value: 'ada@example.com' },
        ]),
      ),
    );
    expect(planned.valid, JSON.stringify(planned)).toBe(true);
    const view = planned.imports![0]!;
    expect(view.created).toHaveLength(2); // the new row's marking and annotation
    expect(view.updated).toEqual([]);
    expect(view.warnings).toEqual(['row Role is not in the file: kept']);
    expect(planned.summary.join('\n')).toMatch(/Import marking-import\/card-json/);
  });

  it('the step description names the target', async () => {
    const planned = ok(await importInto(refs.card!, profile(BASE_ROWS)));
    expect(planned.summary.join('\n')).toContain(
      'Import marking-import/card-json (Card JSON) into "Profile › Profile"',
    );
  });

  it('the proposal shows the matched items as updates, never a create or a remove on their ids', async () => {
    const proposed = await propose(mcp, PROJECT, [
      {
        op: 'import_format',
        format: FORMAT,
        marking: refs.card!,
        text: profile([
          { label: 'Name', value: 'Grace' },
          { label: 'Role', value: 'Engineer' },
        ]),
      },
    ]);
    expect(proposed.reviewChanges.create).toBe(0);
    expect(proposed.reviewChanges.remove).toBe(0);
    expect(proposed.reviewChanges.update).toBeGreaterThan(0);
    const total: Proposed['changes'] = proposed.changes;
    for (const counts of Object.values(total)) expect(counts.deleted).toBe(0);
  });

  it('without `marking` a marking format creates as before (target: null)', async () => {
    const planned = ok(await importInto(undefined, profile(BASE_ROWS, 'Fresh')));
    expect(planned.valid, JSON.stringify(planned)).toBe(true);
    const view = planned.imports![0]!;
    expect(view.marking).toBeUndefined();
    expect(view.created.length).toBeGreaterThan(0);
    expect(planned.summary.join('\n')).toContain(
      'Import marking-import/card-json (Card JSON): 1 container(s)',
    );
  });

  it('a `container` given to a marking format is still ignored with the note', async () => {
    const planned = ok(
      await importInto(refs.card!, profile(BASE_ROWS), { container: 'Other' }),
    );
    expect(planned.valid).toBe(true);
    expect(planned.warnings).toContainEqual(
      expect.objectContaining({
        code: 'ignored-argument',
        message: expect.stringContaining(
          `\`container\` was ignored: ${FORMAT} has scope marking`,
        ),
      }),
    );
  });

  it('ambiguous-ref lists the candidates, not-found and wrong-kind (an arrow) are errors', async () => {
    const ambiguous = ok(await importInto('Profile', profile(BASE_ROWS)));
    expect(ambiguous.valid).toBe(false);
    expect(ambiguous.errors![0]!.code).toBe('ambiguous-ref');
    expect(ambiguous.errors![0]!.candidates).toHaveLength(2);
    const missing = ok(await importInto('zzzz-nothing', profile(BASE_ROWS)));
    expect(missing.errors![0]!.code).toBe('not-found');
    const arrow = ok(await importInto(refs.arrow!, profile(BASE_ROWS)));
    expect(arrow.errors![0]!.code).toBe('wrong-kind');
  });

  it('a unique name and an $alias of an earlier operation resolve', async () => {
    const byName = ok(await importInto('Solo', profile(BASE_ROWS, 'Solo')));
    expect(byName.valid, JSON.stringify(byName)).toBe(true);
    expect(byName.imports![0]!.marking).toBe(refs.solo);
    const aliased = ok(
      await mcp.call<Planned>('plan_changes', {
        project: PROJECT,
        operations: [
          {
            op: 'add_container',
            as: '$c',
            name: 'New',
            width: 600,
            height: 600,
            background: '#FFFFFF',
          },
          {
            op: 'create_marking',
            as: '$m',
            container: '$c',
            rect: { x: 10, y: 10, width: 300, height: 200 },
            name: 'Fresh',
            annotation: { type: 'marking-import/card', values: { title: 'Fresh' } },
          },
          {
            op: 'import_format',
            format: FORMAT,
            marking: '$m',
            text: profile(BASE_ROWS),
          },
        ],
      }),
    );
    expect(aliased.valid, JSON.stringify(aliased)).toBe(true);
    expect(aliased.imports![0]!.op).toBe(2);
    expect(aliased.imports![0]!.created).toHaveLength(4);
  });

  it('a `marking` on a container or project format is ignored with the note', async () => {
    const dir2 = join(root, 'lib-container');
    cpSync(FIXTURE, dir2, { recursive: true });
    const specPath = join(dir2, 'marking-import.spec.json');
    const spec = JSON.parse(readFileSync(specPath, 'utf8'));
    spec.fileFormats[0].scope = 'project';
    writeFileSync(specPath, JSON.stringify(spec));
    ok(await mcp.call('create_project', { path: 'mi-c', name: 'MI C', notes: false }));
    const applied = await propose(mcp, 'mi-c', [
      { op: 'apply_specialization', file: 'lib-container' },
    ]);
    acceptAllAndApply(join(root, 'mi-c'), applied.proposal.id);
    cpSync(
      join(root, 'mi-c', 'proposals', applied.proposal.id, 'specs'),
      join(root, 'mi-c', 'specs'),
      { recursive: true, force: false },
    );
    const planned = ok(
      await mcp.call<Planned>('plan_changes', {
        project: 'mi-c',
        operations: [
          {
            op: 'import_format',
            format: 'marking-import/card-json',
            marking: 'anything',
            text: profile(BASE_ROWS),
          },
        ],
      }),
    );
    expect(planned.warnings, JSON.stringify(planned)).toContainEqual(
      expect.objectContaining({
        code: 'ignored-argument',
        message: expect.stringContaining(
          `\`marking\` was ignored: marking-import/card-json has scope project`,
        ),
      }),
    );
  });

  it('a targeted result that creates an add_container is applied', async () => {
    const dir3 = join(root, 'lib-add');
    cpSync(FIXTURE, dir3, { recursive: true });
    const pluginPath = join(dir3, 'plugins/card.js');
    const text = readFileSync(pluginPath, 'utf8');
    writeFileSync(
      pluginPath,
      `${text}\nconst innerParse = parse;\nparse = function (t, input) {\n  const r = innerParse(t, input);\n  if (input.target) r.operations.push({ op: 'add_container', name: 'Detail', width: 100, height: 100, background: '#FFFFFF' });\n  return r;\n};\n`,
    );
    ok(await mcp.call('create_project', { path: 'mi-a', name: 'MI A', notes: false }));
    const applied = await propose(mcp, 'mi-a', [
      { op: 'apply_specialization', file: 'lib-add' },
    ]);
    acceptAllAndApply(join(root, 'mi-a'), applied.proposal.id);
    cpSync(
      join(root, 'mi-a', 'proposals', applied.proposal.id, 'specs'),
      join(root, 'mi-a', 'specs'),
      { recursive: true, force: false },
    );
    const seeded = await propose(mcp, 'mi-a', [
      { op: 'import_format', format: FORMAT, text: profile(BASE_ROWS) },
    ]);
    acceptAllAndApply(join(root, 'mi-a'), seeded.proposal.id);
    const list = ok(
      await mcp.call<{ markings: { ref: string; name: string | null }[] }>(
        'list_markings',
        { project: 'mi-a' },
      ),
    );
    const card = list.markings.find((m) => m.name === 'Profile')!;
    const planned = ok(
      await mcp.call<Planned>('plan_changes', {
        project: 'mi-a',
        operations: [
          {
            op: 'import_format',
            format: FORMAT,
            marking: card.ref,
            text: profile(BASE_ROWS),
          },
        ],
      }),
    );
    expect(planned.valid, JSON.stringify(planned)).toBe(true);
    expect(planned.imports![0]!.created.some((c) => c.includes('/i/'))).toBe(true);
  });
});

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
import { acceptAllAndApply, errorOf, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// `export_format` and `import_format` of a format with scope `marking` (stage #4555, MX2, decisions 9 to 11) on
// `tests/fixtures/marking-export`: a group `Card` with two items, an item outside it and two items with the same name.

const FIXTURE = 'tests/fixtures/marking-export';
const NODE = 'marking-export/tree-node';
const SCREEN = 'marking-export/tree-screen';
const PROJECT = 'mx';

interface Exported {
  text: string;
  fileName: string;
  warnings: string[];
}

interface Planned {
  valid: boolean;
  warnings?: { code: string; op?: number; message: string }[];
  imports?: { op: number; format: string; warnings: string[] }[];
}

let base: string;
let root: string;
let mcp: Connection;
let refs: Record<string, string>;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-mx2-'));
  root = join(base, 'root');
  mkdirSync(root, { recursive: true });
  mcp = await connect([root]);
  refs = await makeProject();
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

const item = (label: string) => ({
  type: 'marking-export/item',
  values: { label },
});

/** The project with the fixture's library applied and the markings seeded; returns the references by alias. */
async function makeProject(): Promise<Record<string, string>> {
  ok(await mcp.call('create_project', { path: PROJECT, name: 'MX', notes: false }));
  const dir = join(root, PROJECT);
  cpSync(FIXTURE, join(root, 'lib'), { recursive: true });
  const applied = await propose(mcp, PROJECT, [
    { op: 'apply_specialization', file: 'lib' },
  ]);
  acceptAllAndApply(dir, applied.proposal.id);
  cpSync(join(dir, 'proposals', applied.proposal.id, 'specs'), join(dir, 'specs'), {
    recursive: true,
    force: false,
  });
  const rect = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
  });
  const seeded = await propose(mcp, PROJECT, [
    {
      op: 'add_container',
      as: '$c',
      name: 'Screen',
      width: 600,
      height: 600,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      as: '$card',
      container: '$c',
      rect: rect(40, 120, 300, 200),
      name: 'Card',
      annotation: { type: 'marking-export/group', values: { title: 'Profile' } },
    },
    {
      op: 'create_marking',
      container: '$c',
      rect: rect(60, 140, 200, 40),
      name: 'Name',
      annotation: item('Name'),
    },
    {
      op: 'create_marking',
      container: '$c',
      rect: rect(60, 200, 200, 40),
      name: 'Role',
      annotation: item('Role'),
    },
    {
      op: 'create_marking',
      as: '$outside',
      container: '$c',
      rect: rect(400, 20, 100, 40),
      name: 'Outside',
      annotation: item('Outside'),
    },
    {
      op: 'create_marking',
      as: '$twin1',
      container: '$c',
      rect: rect(400, 100, 100, 40),
      name: 'Twin',
      annotation: item('One'),
    },
    {
      op: 'create_marking',
      container: '$c',
      rect: rect(400, 160, 100, 40),
      name: 'Twin',
      annotation: item('Two'),
    },
    { op: 'create_arrow', as: '$arrow', from: '$outside', to: '$twin1' },
  ]);
  acceptAllAndApply(dir, seeded.proposal.id);
  const byAlias = (alias: string): string =>
    seeded.created.find((c) => c.alias === alias)!.ref!;
  return {
    card: byAlias('$card'),
    arrow: byAlias('$arrow'),
    container: seeded.created.find((c) => c.kind === 'container')!.ref!,
  };
}

const exportNode = (args: Record<string, unknown>) =>
  mcp.call<Exported>('export_format', { project: PROJECT, format: NODE, ...args });

const expected = readFileSync(`${FIXTURE}/examples/card.tree.json`, 'utf8');

describe('export_format with scope marking', () => {
  it('exports the marking and its descendants by full reference, short code and name', async () => {
    const code = refs.card!.split('/').pop()!;
    for (const marking of [refs.card!, `m/${code}`, code, 'Card']) {
      const result = ok(await exportNode({ marking }));
      expect(result.text, marking).toBe(expected);
      expect(result.fileName, marking).toBe('Card.json');
      expect(result.warnings, marking).toEqual([]);
    }
  });

  it('without `marking` is invalid-arguments', async () => {
    const error = errorOf(await exportNode({}));
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toMatch(/has scope marking: pass `marking`/);
  });

  it('a name that two markings share is ambiguous-ref, with their references', async () => {
    const error = errorOf(await exportNode({ marking: 'Twin' }));
    expect(error.code).toBe('ambiguous-ref');
    expect(error.candidates).toHaveLength(2);
  });

  it('an arrow is wrong-kind and an unknown code is not-found', async () => {
    expect(errorOf(await exportNode({ marking: refs.arrow! })).code).toBe('wrong-kind');
    expect(errorOf(await exportNode({ marking: 'zzzz-nothing' })).code).toBe('not-found');
  });

  it('scope container ignores `marking` with a warning and exports the whole container', async () => {
    const result = ok(
      await mcp.call<Exported>('export_format', {
        project: PROJECT,
        format: SCREEN,
        container: refs.container!,
        marking: refs.card!,
      }),
    );
    expect(result.fileName).toBe('Screen.json');
    expect(result.text).toContain('"screen": "Screen"');
    expect(result.warnings).toEqual([
      `\`marking\` was ignored: ${SCREEN} has scope container`,
    ]);
  });

  it('scope marking ignores `container` with a warning', async () => {
    const result = ok(
      await exportNode({ marking: refs.card!, container: refs.container! }),
    );
    expect(result.text).toBe(expected);
    expect(result.warnings).toEqual([
      `\`container\` was ignored: ${NODE} has scope marking`,
    ]);
  });
});

describe('import_format with scope marking', () => {
  it('runs with no target: a `container` is ignored with a note and `parse` sees `target: null`', async () => {
    const dir = join(root, 'lib-parse');
    cpSync(FIXTURE, dir, { recursive: true });
    const plugin = readFileSync(join(dir, 'plugins/tree.js'), 'utf8');
    writeFileSync(
      join(dir, 'plugins/tree.js'),
      `${plugin}\nfunction parse(text, input) {\n  return { operations: [], warnings: ['target=' + JSON.stringify(input.target)] };\n}\n`,
    );
    ok(
      await mcp.call('create_project', {
        path: 'mx-parse',
        name: 'MX parse',
        notes: false,
      }),
    );
    const applied = await propose(mcp, 'mx-parse', [
      { op: 'apply_specialization', file: 'lib-parse' },
    ]);
    acceptAllAndApply(join(root, 'mx-parse'), applied.proposal.id);
    cpSync(
      join(root, 'mx-parse', 'proposals', applied.proposal.id, 'specs'),
      join(root, 'mx-parse', 'specs'),
      { recursive: true, force: false },
    );
    const planned = ok(
      await mcp.call<Planned>('plan_changes', {
        project: 'mx-parse',
        operations: [
          {
            op: 'import_format',
            format: NODE,
            text: '{}',
            container: 'whatever',
          },
        ],
      }),
    );
    expect(planned.valid, JSON.stringify(planned)).toBe(true);
    expect(planned.imports![0]!.warnings).toEqual(['target=null']);
    expect(planned.warnings).toContainEqual(
      expect.objectContaining({
        code: 'ignored-argument',
        message: expect.stringContaining(
          `\`container\` was ignored: ${NODE} has scope marking`,
        ),
      }),
    );
  });
});

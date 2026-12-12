import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize, type Project } from '../../src/model';
import {
  acceptAllAndApply,
  ok,
  propose,
  readProject,
  seedFreeLayer,
} from './proposalSupport';
import { connect, type Connection } from './workspace';
import { SCHEMA_VERSION } from '../../src/model/types';

// Authorship in the MCP reads (AU3, stage #4196, decision 17): `get_marking` of a marking and of an arrow carries
// `created` and `edited` as stored, only when present; the compact rows do not change; the MCP never writes them.

interface Stamp {
  by?: { name: string; email: string };
  at: string;
}

interface MarkingData {
  ref: string;
  kind?: string;
  created?: Stamp;
  edited?: Stamp;
}

interface ListRow {
  ref: string;
  name: string | null;
  created?: Stamp;
  edited?: Stamp;
}

let root: string;
let mcp: Connection;
let dir: string;
const project = 'autoria';
const ids: Record<'both' | 'dateOnly' | 'bare' | 'arrow', string> = {
  both: '',
  dateOnly: '',
  bare: '',
  arrow: '',
};

const ANA = { name: 'Ana Costa', email: 'ana@example.com' };
const BRUNO = { name: 'Bruno Lima', email: 'bruno@example.com' };
const CREATED = '2026-12-01T12:00:00.000Z';
const EDITED = '2026-12-02T15:30:00.000Z';

const rect = (y: number) => ({ x: 10, y, width: 100, height: 60 });
const batch = [
  {
    op: 'add_container',
    as: '$tela',
    name: 'Screen',
    width: 400,
    height: 400,
    background: '#FFFFFF',
  },
  { op: 'create_marking', as: '$a', container: '$tela', rect: rect(10), name: 'Both' },
  {
    op: 'create_marking',
    as: '$b',
    container: '$tela',
    rect: rect(100),
    name: 'Date only',
  },
  { op: 'create_marking', as: '$c', container: '$tela', rect: rect(200), name: 'Bare' },
  { op: 'create_arrow', as: '$seta', from: '$a', to: '$b', style: 'elbow' },
];

const writeProject = (mutate: (p: Project) => Project): void =>
  writeFileSync(join(dir, 'mapping.json'), serialize(mutate(readProject(dir))));

const get = async (ref: string) =>
  ok(await mcp.call<MarkingData>('get_marking', { project, ref }));

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-authorship-'));
  mcp = await connect([root]);
  ok(await mcp.call('create_project', { path: `projetos/${project}`, name: project }));
  dir = join(root, 'projetos', project);
  seedFreeLayer(dir);
  const proposed = await propose(mcp, project, batch);
  const saved = acceptAllAndApply(dir, proposed.proposal.id);
  const idOf = (n: string) => saved.markings.find((m) => m.name === n)!.id;
  ids.both = idOf('Both');
  ids.dateOnly = idOf('Date only');
  ids.bare = idOf('Bare');
  ids.arrow = saved.arrows[0]!.id;
  // The fixture writes the stamps as the app's store would: the MCP itself never writes them.
  writeProject((p) => ({
    ...p,
    markings: p.markings.map((m) => {
      if (m.id === ids.both)
        return {
          ...m,
          created: { by: ANA, at: CREATED },
          edited: { by: BRUNO, at: EDITED },
        };
      if (m.id === ids.dateOnly)
        return { ...m, created: { at: CREATED }, edited: { at: EDITED } };
      return m;
    }),
    arrows: p.arrows.map((a) => ({
      ...a,
      created: { by: ANA, at: CREATED },
      edited: { at: EDITED },
    })),
  }));
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

describe('authorship in get_marking', () => {
  it('a marking with both stamps returns created and edited as stored', async () => {
    const data = await get(ids.both);
    expect(data.created).toEqual({ by: ANA, at: CREATED });
    expect(data.edited).toEqual({ by: BRUNO, at: EDITED });
  });

  it('a stamp without by returns only at', async () => {
    const data = await get(ids.dateOnly);
    expect(data.created).toEqual({ at: CREATED });
    expect(data.edited).toEqual({ at: EDITED });
    expect(data.created).not.toHaveProperty('by');
  });

  it('a marking without stamps returns neither key', async () => {
    const data = await get(ids.bare);
    expect(data).not.toHaveProperty('created');
    expect(data).not.toHaveProperty('edited');
  });

  it("an arrow's view returns the same", async () => {
    const data = await get(ids.arrow);
    expect(data.kind).toBe('arrow');
    expect(data.created).toEqual({ by: ANA, at: CREATED });
    expect(data.edited).toEqual({ at: EDITED });
  });
});

describe('what does not change', () => {
  it('list_markings rows carry no authorship', async () => {
    const list = ok(
      await mcp.call<{ markings: ListRow[] }>('list_markings', { project }),
    );
    expect(JSON.stringify(list)).not.toContain(CREATED);
    expect(JSON.stringify(list)).not.toContain(ANA.email);
  });

  it('the MCP writes no stamp: a proposal that creates a marking leaves it unstamped', async () => {
    const proposed = await propose(mcp, project, [
      {
        op: 'create_marking',
        container: readProject(dir).containers[0]!.id,
        rect: rect(300),
        name: 'Proposed',
      },
    ]);
    expect(proposed.valid).toBe(true);
    const saved = acceptAllAndApply(dir, proposed.proposal.id);
    const made = saved.markings.find((m) => m.name === 'Proposed')!;
    expect(made).not.toHaveProperty('created');
    expect(made).not.toHaveProperty('edited');
  });

  it('get_project of a v30 project still reads with migratedFrom 30', async () => {
    const file = join(dir, 'mapping.json');
    const text = readFileSync(file, 'utf8');
    const old = JSON.parse(text) as Record<string, unknown>;
    old.schemaVersion = 30;
    for (const m of old.markings as Record<string, unknown>[]) {
      delete m.created;
      delete m.edited;
    }
    for (const a of old.arrows as Record<string, unknown>[]) {
      delete a.created;
      delete a.edited;
    }
    writeFileSync(file, JSON.stringify(old, null, 2));
    const data = ok(
      await mcp.call<{ schemaVersion: number; migratedFrom: number }>('get_project', {
        project,
      }),
    );
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(data.migratedFrom).toBe(30);
  });
});

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProjectFolder } from '../../mcp/createProject';
import { Roots } from '../../mcp/paths';

async function create(extra: { notes?: boolean; firstLayerName?: string }) {
  const root = mkdtempSync(join(tmpdir(), 'mapping-layer-'));
  await createProjectFolder(new Roots([root], root), { path: 'p', name: 'P', ...extra });
  return JSON.parse(readFileSync(join(root, 'p', 'mapping.json'), 'utf8')) as {
    layers: { name: string; spec: string | null }[];
  };
}

describe('create_project: layers of a new project', () => {
  it('with the notes library, has only the Notes layer (no free layer)', async () => {
    const saved = await create({});
    expect(saved.layers.map((l) => l.name)).toEqual(['Notes']);
    expect(saved.layers[0]?.spec).not.toBeNull();
  });

  it('with notes: false, has no layer', async () => {
    const saved = await create({ notes: false });
    expect(saved.layers).toEqual([]);
  });

  it('firstLayerName is ignored: a project is born without a free layer', async () => {
    const saved = await create({ firstLayerName: 'Screens' });
    expect(saved.layers.map((l) => l.name)).toEqual(['Notes']);
  });
});

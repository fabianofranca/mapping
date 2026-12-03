import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type Rect,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// CL1 F15 (stage #1905): the `ignored-argument` note of `create_marking` on a leaf whose height the component fixes
// (the Divider of libraries/material3-compose) quotes the size the layout gives, the one the marking ends with.

const LIBRARY = resolve('libraries/material3-compose');
let base: string;
let loaded: LoadedProject;

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};
const idOf = (result: BatchResult, alias: string) =>
  (result.aliases.get(alias) as { id: string }).id;
const rectOf = (result: BatchResult, alias: string): Rect =>
  result.project.markings.find((m) => m.id === idOf(result, alias))!.rect;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-divider-'));
  const dir = join(base, 'tela');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  const specs = join(dir, 'specs', 'material3-compose');
  cpSync(LIBRARY, specs, { recursive: true });
  // The `m3-tela` library of R25.43: the Divider with `screen` (docs/TESTING.md).
  const file = join(specs, 'components', 'divider.json');
  const divider = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  divider.screen = { anchor: 'top-left' };
  writeFileSync(file, JSON.stringify(divider, null, 2));
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid material3-compose');
  const p = applySpecialization(
    projectWithLayer({
      name: 'Tela',
      now: NOW,
      firstLayer: {
        id: 'cccccccc-0000-4000-8000-000000000001',
        name: 'L',
        color: '#D32F2F',
      },
    }),
    parsed.spec,
    { packageSpecName: 'material3-compose.spec.json' },
  );
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'tela'));
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('create_marking: the ignored size note of a Divider', () => {
  it('quotes the size the marking ends with, not the one it was born at', async () => {
    const result = await runBatch(
      loaded,
      [
        {
          op: 'add_container',
          as: '$s',
          name: 'Screens',
          width: 200,
          height: 120,
          background: '#DDEEFF',
        },
        {
          op: 'create_marking',
          as: '$d',
          container: '$s',
          annotation: { type: 'material3-compose/divider' },
          rect: { x: 10, y: 10, width: 3, height: 3 },
        },
      ] as Operation[],
      io,
    );
    expect(result.errors).toEqual([]);
    const final = rectOf(result, '$d');
    const [warning] = result.deprecations.filter(
      (d) => d.index === 1 && d.code === 'ignored-argument',
    );
    expect(final).toMatchObject({ x: 10, y: 10, width: 190, height: 1 });
    expect(result.steps.find((s) => s.index === 1)?.description).toContain('190×1)');
    expect(warning?.message).toContain('(3×3)');
    expect(warning?.message).toContain(`(${final.width}×${final.height})`);
  });
});

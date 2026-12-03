import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES, readOperations } from '../support/screenLibraries';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// Stage #3584, phase SB3: the five references of the screen-quality benchmark
// (`scripts/testing/screen-bench/references/`), the images the builder is shown. Each one plans without
// an error or an overflow on the library it is drawn with, and `render_container` draws it, as `prepare` does.

const BENCH = resolve('scripts/testing/screen-bench');
const cases: Array<{
  id: string;
  kind: string;
  reference?: { name: string; drawnWith: string; operations: string };
}> = JSON.parse(readFileSync(join(BENCH, 'cases.json'), 'utf8'));
const references = cases.filter((c) => c.kind === 'reference');

let root: string;
let mcp: Connection;
let counter = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-screen-bench-refs-'));
  mkdirSync(join(root, 'specializations'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

interface Plan {
  valid: boolean;
  errors?: unknown[];
  warnings?: unknown[];
  issues: { new: { issues: { code: string }[] }[] };
}

describe.each(references)('reference $id', (c) => {
  const ref = c.reference!;
  const operations = readOperations(join(BENCH, ref.operations));
  // `notes` is applied by `create_project`; the shared libraries come in with `apply_specialization`.
  const batch =
    ref.drawnWith === 'notes'
      ? operations
      : [
          { op: 'apply_specialization', file: `specializations/${ref.drawnWith}` },
          ...operations,
        ];

  async function project(): Promise<string> {
    const name = `ref-${++counter}`;
    ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
    return name;
  }

  it(`${ref.name}: plans without an error or an overflow, and with no warning but the wireframe's sizes`, async () => {
    const name = await project();
    const planned = ok(
      await mcp.call<Plan>('plan_changes', { project: name, operations: batch }),
    );
    expect(planned.errors ?? []).toEqual([]);
    expect(planned.valid).toBe(true);
    // The wireframe's text and lines give a size that their materialization overrides: that is the only warning allowed.
    const codes =
      (planned.warnings as { code: string }[] | undefined)?.map((w) => w.code) ?? [];
    expect(
      codes.filter((code) => code !== 'ignored-argument' || ref.drawnWith !== 'notes'),
    ).toEqual([]);
    expect(planned.issues.new).toEqual([]);
  });

  it('is drawn by render_container', async () => {
    const name = await project();
    const result = await mcp.client.callTool({
      name: 'render_container',
      arguments: { project: name, ref: '$ref', operations: batch },
    });
    const content = result.content as { type: string }[];
    expect(result.isError, JSON.stringify(content)).not.toBe(true);
    expect(content.some((x) => x.type === 'image')).toBe(true);
  });

  it('names no other library and repeats neither Team nor a written request', () => {
    const text = JSON.stringify(operations).toLowerCase();
    const types = new Set(
      operations.flatMap((o) => {
        const type = (o.annotation as { type?: string } | undefined)?.type;
        return type ? [type.split('/')[0]] : [];
      }),
    );
    expect(types).toEqual(new Set([ref.drawnWith]));
    expect(text).not.toContain('team');
    for (const written of cases.filter((x) => x.kind === 'request'))
      expect(text).not.toContain(
        String((written as { request?: string }).request).toLowerCase(),
      );
  });
});

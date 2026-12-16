import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../mcp/errors';
import { resolveOperations } from '../../mcp/operationsFile';
import { Roots } from '../../mcp/paths';

// Decision 26 of stage #4002 (phase D1): a schema error names the accepted shape of each failing property, the
// same for an inline batch and for an `operationsFile`.

let base: string;
let roots: Roots;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'mapping-schema-hints-'));
  mkdirSync(join(base, 'p'), { recursive: true });
  roots = new Roots([base]);
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const BAD_BACKGROUND = [{ op: 'add_container', width: 100, height: 100, background: 5 }];

async function messageOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return (error as ToolError).message;
  }
  throw new Error('expected an error');
}

describe('schema error hints', () => {
  it('a wrong background names its accepted shapes, inline', async () => {
    const message = await messageOf(() =>
      resolveOperations(roots, { operations: BAD_BACKGROUND }),
    );
    expect(message).toContain('0.background');
    expect(message).toMatch(/accepts/);
    expect(message).toContain('string');
    expect(message).toContain('$token');
  });

  it('the same message comes from an operationsFile', async () => {
    writeFileSync(join(base, 'p', 'ops.json'), JSON.stringify(BAD_BACKGROUND));
    const inline = await messageOf(() =>
      resolveOperations(roots, { operations: BAD_BACKGROUND }),
    );
    const file = await messageOf(() =>
      resolveOperations(roots, { operationsFile: 'p/ops.json' }),
    );
    expect(file).toContain('accepts');
    expect(file).toContain('$token');
    expect(file.replace(/^operationsFile ops\.json/, 'operations')).toBe(inline);
  });

  it('an enum names its values, an object its keys', async () => {
    const message = await messageOf(() =>
      resolveOperations(roots, {
        operations: [{ op: 'update_project', direction: 'sideways' }],
      }),
    );
    expect(message).toContain('direction');
    expect(message).toContain('"ltr"');
    expect(message).toContain('"rtl"');
    const rect = await messageOf(() =>
      resolveOperations(roots, {
        operations: [{ op: 'create_marking', container: 'x', rect: { x: 1 } }],
      }),
    );
    expect(rect).toContain('0.rect.width');
    expect(rect).toMatch(/number/);
  });

  it('at most 5 properties are explained', async () => {
    const message = await messageOf(() =>
      resolveOperations(roots, {
        operations: Array.from({ length: 8 }, () => ({
          op: 'add_container',
          width: 'a',
          height: 'b',
          background: 5,
        })),
      }),
    );
    expect(message.match(/accepts/g)?.length ?? 0).toBeLessThanOrEqual(5);
  });
});

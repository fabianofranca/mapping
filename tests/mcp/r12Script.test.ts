import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptAllAndApply, errorOf, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// The NODE steps of the manual script R12 (docs/TESTING.md, "Canvas marking and containment by
// geometry"; stage #4525, phase AT8): the ones that need only the MCP tools (called in process
// through a real server) and the files, with no app. One `it` per step, titled with its code.

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-r12-'));
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

interface Listed {
  projects: { path?: string; name?: string; error?: { code: string; message: string } }[];
}

describe('R12.34 to R12.40 — anchor between markings', () => {
  it('R12.40 — a hand-edited anchor.to is invalid-project in the file and not-found in the batch', async () => {
    // The `ancora` project: a `Screen`, a `Target` and a `Tip` anchored to it (R12.34 to R12.37).
    ok(await mcp.call('create_project', { path: 'projetos/ancora', name: 'Anchor' }));
    const dir = join(root, 'projetos', 'ancora');
    const base = await propose(mcp, 'ancora', [
      {
        op: 'add_container',
        name: 'Screen',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        container: 'Screen',
        name: 'Target',
        rect: { x: 150, y: 140, width: 100, height: 40 },
        as: '$target',
      },
      {
        op: 'create_marking',
        container: 'Screen',
        name: 'Tip',
        rect: { x: 150, y: 60, width: 100, height: 40 },
        anchor: { to: '$target' },
      },
    ]);
    expect(base.valid, JSON.stringify(base.errors)).toBe(true);
    acceptAllAndApply(dir, base.proposal.id);
    const original = readFileSync(join(dir, 'mapping.json'), 'utf8');

    // `cp -r ROOT/ancora ROOT/ancora-quebrada` and the `node -e` that changes only the Tip's `anchor.to`.
    const broken = join(root, 'projetos', 'ancora-quebrada');
    cpSync(dir, broken, { recursive: true });
    const doc = JSON.parse(readFileSync(join(broken, 'mapping.json'), 'utf8')) as {
      markings: { name: string; anchor?: { to: string } }[];
    };
    const tip = doc.markings.find((m) => m.name === 'Tip');
    expect(tip?.anchor).toBeDefined();
    tip!.anchor!.to = 'does-not-exist';
    writeFileSync(join(broken, 'mapping.json'), JSON.stringify(doc, null, 2));

    const listed = ok(await mcp.call<Listed>('list_projects', {}));
    const entry = listed.projects.find((p) => p.path?.endsWith('ancora-quebrada'));
    expect(entry?.error?.code).toBe('invalid-project');
    expect(entry?.error?.message).toMatch(
      /the mapping\.json violates 1 model rule\(s\): anchor-missing \(marking [^ ]+ "Tip"\)/,
    );
    const failure = errorOf(
      await mcp.call('get_project', { project: 'ancora-quebrada' }),
    );
    expect(failure.code).toBe('invalid-project');
    expect(failure.message).toContain('anchor-missing');

    // In the batch the missing `to` is `not-found`, not `anchor-missing` (which only applies to the file).
    const tipId = JSON.parse(original).markings.find(
      (m: { name: string }) => m.name === 'Tip',
    ).id as string;
    const planned = await mcp.call<{
      valid: boolean;
      errors?: { code: string; message: string }[];
    }>('plan_changes', {
      project: 'ancora',
      operations: [
        {
          op: 'update_marking',
          marking: tipId,
          anchor: { to: 'ffffffff-0000-4000-8000-000000000009' },
        },
      ],
    });
    const result = planned.data;
    expect(result.valid).toBe(false);
    expect(result.errors?.[0]?.code).toBe('not-found');
    expect(result.errors?.[0]?.message).toMatch(/^marking not found: /);
    // The original `ancora` stays valid and unchanged.
    expect(readFileSync(join(dir, 'mapping.json'), 'utf8')).toBe(original);
    ok(await mcp.call('get_project', { project: 'ancora' }));
  });
});

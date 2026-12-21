import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { serveRoots } from './createTreeSupport';
import type { Connection } from './workspace';

// Phase B1 of #5393 (decision 11, WCAG 1.4.11 by the control's role): a labeled button is identified by its text, so
// the pale boundary of a tonal or an outlined button is no `contrast-parts-low` finding, on the bundled package, on a
// container painted with the `background` token and on a white one.

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let root: string;
let mcp: Connection;

const call = async (name: string, args: Record<string, unknown>): Promise<Doc> =>
  (await mcp.call<Doc>(name, args)).data;

const screen = (alias: string, name: string, background: unknown) => [
  { op: 'add_container', as: alias, name, width: 360, height: 640, background },
  {
    op: 'create_tree',
    container: alias,
    at: { x: 16, y: 16 },
    tree: {
      type: 'material3-compose/column',
      children: [
        {
          type: 'material3-compose/button',
          values: { contentText: 'Send', composable: 'FilledTonalButton' },
        },
        {
          type: 'material3-compose/button',
          values: { contentText: 'Report a problem', composable: 'OutlinedButton' },
        },
      ],
    },
  },
];

const operations = [
  {
    op: 'apply_specialization',
    file: join(__dirname, '../../libraries/material3-compose'),
  },
  ...screen('$token', 'Token', { $token: 'background' }),
  ...screen('$white', 'White', '#FFFFFF'),
];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-labeled-'));
  const dir = join(root, 'flow');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(LIBRARY, join(root, 'material3-compose'), { recursive: true });
  const blank = projectWithLayer({
    name: 'Flow',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(blank));
  mcp = await serveRoots([root], [], false);
}, 60_000);

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

describe('a labeled button has no contrast-parts-low finding', () => {
  it('audit_container reads none on the token container nor on the white one', async () => {
    const proposed = await call('propose_changes', {
      project: 'flow',
      title: 'B1',
      operations: operations.map((o) =>
        o.op === 'apply_specialization'
          ? { ...o, file: join(root, 'material3-compose') }
          : o,
      ),
    });
    expect(proposed.proposal).toBeDefined();
    for (const alias of ['$token', '$white']) {
      const audit = await call('audit_container', {
        project: 'flow',
        ref: proposed.aliases[alias].ref,
        proposal: proposed.proposal.ref,
      });
      expect(audit.counts.checks['contrast-parts-low'] ?? 0, alias).toBe(0);
      expect(
        (audit.findings as Doc[]).filter((f) => f.check === 'contrast-parts-low'),
        alias,
      ).toEqual([]);
    }
  }, 120_000);

  it('the design of plan_changes carries none', async () => {
    const planned = await call('plan_changes', {
      project: 'flow',
      operations: operations.map((o) =>
        o.op === 'apply_specialization'
          ? { ...o, file: join(root, 'material3-compose') }
          : o,
      ),
    });
    expect(planned.valid).toBe(true);
    // No design key at all when the plan has no finding (the drawn-alone copy takes the library's own out).
    const text = JSON.stringify(planned.design ?? null);
    expect(text).not.toContain('contrast-parts-low');
  }, 120_000);
});

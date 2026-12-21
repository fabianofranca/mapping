import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { serveRoots } from './createTreeSupport';
import type { Connection } from './workspace';

// Fix phase CL2 of the agent build loop (#4002): the retest of CL1 found (T1) `render_container` answering its
// `missing-glyph` warning as a bare string without `op` and `node`, and (T2) a `layout-warning` whose `node` named the
// last child of the tree instead of the child that causes it.

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
const BUTTON = 'material3-compose/button';
const TEXT = 'material3-compose/text';

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let root: string;
let mcp: Connection;

const setup = (): Record<string, unknown>[] => [
  { op: 'apply_specialization', file: join(root, 'material3-compose') },
  {
    op: 'add_container',
    as: '$s',
    name: 'Screen',
    width: 360,
    height: 800,
    background: '#FFFFFF',
  },
];
const column = (children: unknown[]) => ({
  op: 'create_tree',
  container: '$s',
  at: { x: 0, y: 0 },
  tree: { type: 'material3-compose/column', children },
});
const glyphButton = (glyph: string) => ({
  type: BUTTON,
  values: { contentText: `Up ${glyph}` },
});
const badIcon = {
  type: BUTTON,
  values: { contentText: 'Go', contentIcon: 'no_such_icon' },
};
const text = (t: string) => ({ type: TEXT, values: { text: t } });

async function plan(operations: unknown[]): Promise<Doc> {
  const { data, isError } = await mcp.call<Doc>('plan_changes', {
    project: 'comp',
    operations,
  });
  expect(isError, JSON.stringify(data)).toBe(false);
  return data;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-cl2-'));
  const dir = join(root, 'comp');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(LIBRARY, join(root, 'material3-compose'), { recursive: true });
  const blank = projectWithLayer({
    name: 'Comp',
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

describe('CL2 — located warnings', () => {
  it('T1. render_container answers the missing-glyph warning with its code, op and node', async () => {
    const result = await mcp.client.callTool({
      name: 'render_container',
      arguments: {
        project: 'comp',
        ref: '$s',
        operations: [...setup(), column([glyphButton('◬')])],
      },
    });
    const content = result.content as { type: string; text?: string }[];
    expect(result.isError, JSON.stringify(content).slice(0, 1500)).not.toBe(true);
    const body = JSON.parse(content.find((c) => c.type === 'text')!.text!) as Doc;
    const warnings = body.warnings as Doc[];
    expect(warnings, JSON.stringify(body)).toBeDefined();
    expect(warnings.find((w) => w.code === 'missing-glyph')).toMatchObject({
      code: 'missing-glyph',
      op: 2,
      node: 'tree.children[0]',
      char: '◬',
    });
  });

  it.each([
    ['the cause at [2]', [glyphButton('◭'), text('Plain'), badIcon, text('Last')], 2],
    ['the cause at [0]', [badIcon, text('Plain'), glyphButton('◮'), text('Last')], 0],
  ])(
    'T2. the layout-warning names the child that causes it (%s)',
    async (_n, kids, at) => {
      const answer = await plan([...setup(), column(kids)]);
      expect(answer.valid, JSON.stringify(answer).slice(0, 1500)).toBe(true);
      const layout = (answer.warnings as Doc[]).filter(
        (w) => w.code === 'layout-warning',
      );
      expect(layout.length, JSON.stringify(answer.warnings)).toBeGreaterThan(0);
      expect(layout[0]).toMatchObject({ op: 2, node: `tree.children[${at}]` });
    },
  );
});

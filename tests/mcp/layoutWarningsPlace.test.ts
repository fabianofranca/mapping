import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';
import {
  CONTAINER,
  containers,
  libraryWorkspace,
  plan,
  type Served,
} from './createTreeSupport';

// Decision 27 of stage #4002 (phase D1): a layout warning carries the `op` and `node` of the tree it comes from, so
// the agent knows which tree to fix in a batch of several (the layout's "does not fit" is the one a shared fixture
// reaches; the library is the shared `ui` one).

interface Warning {
  code: string;
  message: string;
  op?: number;
  node?: string;
}

let ws: Served;

beforeAll(async () => {
  ws = await libraryWorkspace([SCREEN_LIBRARIES.find((l) => l.id === 'ui')!]);
}, 60_000);

afterAll(async () => {
  await ws?.close();
});

const layoutWarnings = (warnings: Warning[] | undefined) =>
  (warnings ?? []).filter((w) => w.code === 'layout-warning');

describe('layout warnings carry the place of their tree', () => {
  // Each crowd has its own container: a laid-out tree may lie past the edge, so two in one container would nest.
  const crowd = (name: string, container: string) => ({
    op: 'create_tree',
    container,
    at: { x: 0, y: 700 },
    tree: {
      type: 'ui/column',
      name,
      children: Array.from({ length: 12 }, () => ({
        type: 'ui/button',
        values: { label: 'Go' },
      })),
    },
  });

  it('in a batch of three trees, each warning names the operation and node of its own tree', async () => {
    const reply = await plan(ws.mcp, [
      ...containers(2),
      {
        op: 'create_tree',
        container: CONTAINER,
        at: { x: 0, y: 0 },
        tree: { type: 'ui/column', name: 'Calm', children: [{ type: 'ui/divider' }] },
      },
      crowd('Left', '$c0'),
      crowd('Right', '$c1'),
    ]);
    expect(reply.valid, JSON.stringify(reply)).toBe(true);
    const found = layoutWarnings(reply.warnings as Warning[] | undefined);
    const left = found.find((w) => w.message.startsWith('Left:'));
    const right = found.find((w) => w.message.startsWith('Right:'));
    expect(left, JSON.stringify(found)).toMatchObject({ op: 3, node: 'tree' });
    expect(right, JSON.stringify(found)).toMatchObject({ op: 4, node: 'tree' });
    expect(found.some((w) => w.message.startsWith('Calm:'))).toBe(false);
  });

  it('a warning of a tree the batch did not touch keeps no op', async () => {
    const reply = await plan(ws.mcp, [
      { op: 'update_container', container: CONTAINER, name: 'Renamed' },
    ]);
    for (const w of layoutWarnings(reply.warnings as Warning[] | undefined)) {
      expect(w.op).toBeUndefined();
    }
    expect(containers(1)).toHaveLength(1);
  });
});

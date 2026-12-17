import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';
import {
  ADD_CONTAINER,
  CONTAINER,
  PROJECT,
  libraryWorkspace,
  plan,
  tree_,
  type Served,
} from './createTreeSupport';

// Decisions 23 and 24 of stage #4002 (phase C1): a character that neither the face nor the embedded fallback can draw
// is reported as `missing-glyph` (with the `op` and `node` of its tree in a batch), in the plan's `warnings` and in the
// render's `warning`.

interface Warning {
  code: string;
  message?: string;
  char?: string;
  codepoint?: number;
  font?: string;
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

const operations = (label: string) => [
  {
    op: 'create_tree',
    container: CONTAINER,
    at: { x: 0, y: 0 },
    tree: {
      type: 'ui/column',
      name: 'Glyphs',
      children: [{ type: 'ui/button', values: { label } }],
    },
  },
];

describe('missing-glyph', () => {
  it('a character no font draws is a warning with the operation and the node', async () => {
    const reply = await plan(ws.mcp, operations('Up ▲'));
    expect(reply.valid, JSON.stringify(reply)).toBe(true);
    const found = ((reply.warnings ?? []) as Warning[]).filter(
      (w) => w.code === 'missing-glyph',
    );
    expect(found, JSON.stringify(reply.warnings)).toContainEqual(
      expect.objectContaining({
        char: '▲',
        codepoint: 0x25b2,
        op: 0,
        node: 'tree.children[0]',
      }),
    );
    expect(found.every((w) => typeof w.font === 'string')).toBe(true);
  });

  it('text the fonts draw gives no missing-glyph', async () => {
    const reply = await plan(ws.mcp, operations('Plain label'));
    const found = ((reply.warnings ?? []) as Warning[]).filter(
      (w) => w.code === 'missing-glyph',
    );
    expect(found).toEqual([]);
  });

  it('render_container of the batch repeats it in its warning', async () => {
    const result = await ws.mcp.client.callTool({
      name: 'render_container',
      arguments: {
        project: PROJECT,
        ref: '$c',
        operations: [
          ADD_CONTAINER,
          tree_('$c', {
            type: 'ui/column',
            name: 'Glyphs',
            children: [{ type: 'ui/button', values: { label: 'Up ▲' } }],
          }),
        ],
      },
    });
    const content = result.content as { type: string; text?: string }[];
    expect(result.isError, JSON.stringify(content)).not.toBe(true);
    const text = content
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n');
    expect(text).toContain('missing-glyph');
  });
});

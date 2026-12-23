import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { renderCase } from '../support/material3SlotsReference';
import type { ScreenLibrary } from '../support/screenLibraries';
import {
  CONTAINER,
  applyBatch,
  libraryWorkspace,
  markingOf,
  type Served,
} from './createTreeSupport';

// B1 of #5319 (decision 16): `card`, `list-item`, `alert-dialog` and `navigation-drawer` hold child markings in content
// slots. `create_tree` puts the children in the slot asked for, `get_code_hints` places them in the Compose parameter
// the type's `code.compose.slots` names (`content`, `trailingContentText`, `text`, `drawerContent`), and a list item with
// nothing in `leading` still draws its `leadingContentIcon`.

const M3: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};
const T = (id: string) => `${M3.id}/${id}`;

interface HintArg {
  name?: string;
  slot?: string;
  children?: HintNode[];
}
interface HintNode {
  ref: string;
  annotations?: { type?: string; code?: { symbol?: string }; args?: HintArg[] }[];
  children?: HintNode[];
}
interface Hints {
  types: Record<string, { symbol?: string }>;
  tree: HintNode;
}

const node = (
  type: string,
  values: Record<string, unknown>,
  slot?: string,
  children?: IntentNode[],
): IntentNode => ({
  type: T(type),
  values: values as IntentNode['values'],
  ...(slot === undefined ? {} : { slot }),
  ...(children === undefined ? {} : { children }),
});

const TREES: Record<
  string,
  { tree: IntentNode; slot: string; parameter: string; inside: string[] }
> = {
  card: {
    tree: node('card', { title: 'Praia do Rosa' }, undefined, [
      node('row', {}, 'content', [
        node('chip', { label: 'Beach' }),
        node('chip', { label: 'Sun' }),
      ]),
    ]),
    slot: 'content',
    parameter: 'content',
    inside: ['row'],
  },
  'list-item': {
    tree: node('list-item', { headlineContent: 'Wi-Fi' }, undefined, [
      node('switch', { label: 'Wi-Fi', checked: 'true' }, 'trailing'),
    ]),
    slot: 'trailing',
    parameter: 'trailingContent',
    inside: ['switch'],
  },
  'alert-dialog': {
    tree: node('alert-dialog', { title: 'Discard draft?' }, undefined, [
      node('button', { contentText: 'Keep' }, 'content'),
      node('button', { contentText: 'Discard' }, 'content'),
    ]),
    slot: 'content',
    parameter: 'text',
    inside: ['button', 'button'],
  },
  'navigation-drawer': {
    tree: node('navigation-drawer', { headline: 'Mail' }, undefined, [
      node('navigation-drawer-item', { label: 'Inbox', icon: 'home' }, 'content'),
      node('text', { text: 'Storage 80%' }, 'content'),
    ]),
    slot: 'content',
    parameter: 'drawerContent',
    inside: ['navigation-drawer-item', 'text'],
  },
};

let ws: Served;
beforeAll(async () => {
  ws = await libraryWorkspace([M3]);
}, 60_000);
afterAll(async () => {
  await ws?.close();
});

const operations = (tree: IntentNode) => [
  { op: 'create_tree', container: CONTAINER, tree },
];

describe.each(Object.keys(TREES))('%s: a child in the content slot', (id) => {
  const { tree, slot, parameter, inside } = TREES[id]!;

  it('create_tree puts the children in the slot', async () => {
    const { project, created } = await applyBatch(ws, operations(tree));
    const root = created.find((c) => c.kind === 'marking' && c.node === 'tree');
    expect(root?.ref, id).toBeDefined();
    const parent = markingOf(project, root!.ref!);
    const children = project.markings.filter((m) => m.parentId === parent.id);
    expect(children.length).toBe(inside.length);
    // A type with a single slot never stores `slot` (docs/FORMAT.md, v27); `list-item` and the dialog have more.
    for (const child of children)
      expect(child.slot, id).toBe(
        id === 'list-item' || id === 'alert-dialog' ? slot : undefined,
      );
  });

  it(`get_code_hints places them in \`${parameter}\``, async () => {
    const { created } = await applyBatch(ws, operations(tree));
    const root = created.find((c) => c.kind === 'marking' && c.node === 'tree');
    expect(root?.ref, id).toBeDefined();
    const result = await ws.mcp.call<Hints>('get_code_hints', {
      ref: root!.ref,
      platform: 'compose',
    });
    expect(result.isError, JSON.stringify(result.data)).not.toBe(true);
    const args = result.data.tree.annotations?.[0]?.args ?? [];
    const filled = args.filter((a) => a.slot === slot || a.name === parameter);
    expect(filled.length, JSON.stringify(args)).toBeGreaterThan(0);
    expect(filled[0]!.name ?? parameter).toBe(parameter);
    expect(filled.flatMap((a) => a.children ?? [])).toHaveLength(inside.length);
  });
});

describe('list-item: a slot with no child still draws the field', () => {
  it('the leading icon and the trailing icon appear with nothing in the slots', () => {
    const plain = renderCase('list-item', { headlineContent: 'Inbox' }, 'light');
    const leading = renderCase(
      'list-item',
      { headlineContent: 'Inbox', leadingContentIcon: 'home' },
      'light',
    );
    const trailing = renderCase(
      'list-item',
      { headlineContent: 'Inbox', trailingContentIcon: 'check' },
      'light',
    );
    expect(leading.raster.data).not.toEqual(plain.raster.data);
    expect(trailing.raster.data).not.toEqual(plain.raster.data);
    expect(leading.warnings).toEqual([]);
  });
});

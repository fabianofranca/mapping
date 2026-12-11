import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import {
  acceptAllAndApply,
  ok,
  propose,
  readProject,
  readProposal,
} from './proposalSupport';
import { connect, type Connection } from './workspace';

// Decision 29 of #3609 (INT): `update_tree` and `import_format` into a marking in ONE batch over the same card of
// `tests/fixtures/marking-import`, in both orders. Decision 2: the proposal's changes come from `computeChanges`,
// which compares by id, so every kept marking and annotation shows only as `update` and `position` changes and
// never as a `remove` or a `create` with its id; the response carries both `treeUpdates` and `imports`.

const FIXTURE = 'tests/fixtures/marking-import';
const FORMAT = 'marking-import/card-json';
const PROJECT = 'together';

interface Planned {
  valid: boolean;
  errors?: { index: number; code: string; message: string }[];
  treeUpdates?: {
    op: number;
    updated: { ref: string }[];
    removed: unknown[];
  }[];
  imports?: { op: number; marking?: string; created: string[]; updated: string[] }[];
}

let base: string;
let dir: string;
let mcp: Connection;
let cardRef: string;
let card: IntentNode & { ref: string };
let keptIds: Set<string>;

const profile = (rows: { label: string; value: string }[], title: string) =>
  JSON.stringify({ title, rows });

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-int-'));
  const root = join(base, 'root');
  mkdirSync(root, { recursive: true });
  mcp = await connect([root]);
  ok(await mcp.call('create_project', { path: PROJECT, name: 'Together', notes: false }));
  dir = join(root, PROJECT);
  cpSync(FIXTURE, join(root, 'lib'), { recursive: true });
  const applied = await propose(mcp, PROJECT, [
    { op: 'apply_specialization', file: 'lib' },
  ]);
  acceptAllAndApply(dir, applied.proposal.id);
  cpSync(join(dir, 'proposals', applied.proposal.id, 'specs'), join(dir, 'specs'), {
    recursive: true,
    force: false,
  });
  const seeded = await propose(mcp, PROJECT, [
    {
      op: 'import_format',
      format: FORMAT,
      text: profile(
        [
          { label: 'Name', value: 'Ada' },
          { label: 'Role', value: 'Engineer' },
        ],
        'Profile',
      ),
    },
  ]);
  acceptAllAndApply(dir, seeded.proposal.id);
  const list = ok(
    await mcp.call<{ markings: { ref: string; name: string | null }[] }>(
      'list_markings',
      { project: PROJECT },
    ),
  );
  cardRef = list.markings.find((m) => m.name === 'Profile')!.ref;
  const got = ok(
    await mcp.call<{ trees: { tree: IntentNode & { ref: string } }[] }>('get_tree', {
      project: PROJECT,
      ref: cardRef,
      nodeRefs: true,
    }),
  );
  card = got.trees[0]!.tree;
  expect(card.ref).toBe(cardRef);
  expect(card.children).toHaveLength(2);
  const project = readProject(dir);
  keptIds = new Set(
    project.markings.map((m) => m.id).concat(project.annotations.map((a) => a.id)),
  );
}, 90_000);

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

/** The stored card with the second row's value changed and the two rows swapped (a value and a reorder). */
const editedTree = (): IntentNode => {
  const [name, role] = card.children!;
  return {
    ...card,
    children: [{ ...role!, values: { ...role!.values, value: 'Staff Engineer' } }, name!],
  };
};

const updateTree = () => ({ op: 'update_tree', marking: cardRef, tree: editedTree() });
const importInto = () => ({
  op: 'import_format',
  format: FORMAT,
  marking: cardRef,
  text: profile(
    [
      { label: 'Name', value: 'Grace' },
      { label: 'Role', value: 'Staff Engineer' },
    ],
    'Profile',
  ),
});

const ORDERS: [string, 'tree-first' | 'import-first', () => unknown[]][] = [
  ['update_tree then import_format', 'tree-first', () => [updateTree(), importInto()]],
  ['import_format then update_tree', 'import-first', () => [importInto(), updateTree()]],
];

describe.each(ORDERS)('one batch: %s', (_name, order, build) => {
  it('is valid and the response has both treeUpdates and imports', async () => {
    const planned = ok(
      await mcp.call<Planned>('plan_changes', { project: PROJECT, operations: build() }),
    );
    expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
    expect(planned.treeUpdates).toHaveLength(1);
    expect(planned.treeUpdates![0]!.removed).toEqual([]);
    expect(planned.imports).toHaveLength(1);
    expect(planned.imports![0]!.marking).toBe(cardRef);
    expect(planned.imports![0]!.created).toEqual([]);
  });

  it('the proposal shows every kept instance as update or position only, with the same ids', async () => {
    const proposed = await propose(mcp, PROJECT, build());
    expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
    const response = proposed as unknown as Planned;
    expect(response.treeUpdates).toHaveLength(1);
    expect(response.imports).toHaveLength(1);
    const changes = readProposal(dir, proposed.proposal.id).changes;
    const touching = changes.filter((c) => keptIds.has(c.entityId));
    expect(touching.length).toBeGreaterThan(0);
    // The tree's Role value is always there. The Name value is the last operation's: the import writes 'Grace',
    // and a later `update_tree` takes the whole instance from its node (Name 'Ada') and puts it back.
    const text = JSON.stringify(changes);
    expect(text).toContain('Staff Engineer');
    expect(text.includes('Grace')).toBe(order === 'tree-first');
    expect(touching.filter((c) => c.kind !== 'update')).toEqual([]);
    expect(touching.some((c) => c.field === 'position')).toBe(true);
    // Nothing new is created, nothing is removed, and no kept id disappears or appears.
    expect(changes.filter((c) => c.kind === 'create' || c.kind === 'remove')).toEqual([]);
    expect(proposed.reviewChanges.create).toBe(0);
    expect(proposed.reviewChanges.remove).toBe(0);
    expect(proposed.reviewChanges.update).toBeGreaterThan(0);
  });
});

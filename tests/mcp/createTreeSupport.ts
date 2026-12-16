import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  addContainer,
  applySpecialization,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import type { IntentNode } from '../../src/model/intentTree';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { readSpecJson, type ScreenLibrary } from '../support/screenLibraries';
import { acceptAllAndApply, ok, propose, readProject } from './proposalSupport';
import { withFullDetail, type Call, type Connection } from './workspace';

// Shared helpers of the `create_tree` tests (stage #3600, phase IT2): a project folder with the shared screen
// libraries applied, served by an in-memory MCP server, the typed shapes of the reports and the generators of
// the big trees of the limits. The operation's contract is in `docs/TREE-FORMAT.md`.

export const PROJECT = 'screens';
export const CONTAINER = 'bbbbbbbb-0000-4000-8000-000000000001';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

/** The types of a shared library the problem cases use (all of them are in the library's contract). */
export interface Kit {
  readonly root: string;
  /** A type that takes many children in one slot. */
  readonly stack: string;
  /** A type without fields or slots. */
  readonly leaf: string;
  /** A type with a string field. */
  readonly labeled: { readonly type: string; readonly key: string };
  /** A type with an enum field. */
  readonly option: { readonly type: string; readonly key: string };
  /** The ids of the root's slots. */
  readonly rootSlots: readonly string[];
  /** The root's slot that takes any control. */
  readonly contentSlot: string;
}

export function kitOf(lib: ScreenLibrary): Kit {
  if (lib.id === 'ui') {
    return {
      root: 'ui/screen',
      stack: 'ui/column',
      leaf: 'ui/divider',
      labeled: { type: 'ui/button', key: 'label' },
      option: { type: 'ui/button', key: 'variant' },
      rootSlots: ['top', 'content', 'bottom'],
      contentSlot: 'content',
    };
  }
  return {
    root: 'blocks/pane',
    stack: 'blocks/stack',
    leaf: 'blocks/rule',
    labeled: { type: 'blocks/action', key: 'caption' },
    option: { type: 'blocks/action', key: 'tone' },
    rootSlots: ['body'],
    contentSlot: 'body',
  };
}

export interface Created {
  op: number;
  kind: string;
  ref?: string;
  id?: string;
  parent?: unknown;
  container?: unknown;
  alias?: string;
  node?: string;
}

export interface TreeError {
  index: number;
  op: string;
  code: string;
  message: string;
  node?: string;
  detail?: { slots?: { id: string }[] };
  [key: string]: unknown;
}

export interface TreeWarning {
  code: string;
  op?: number;
  index?: number;
  node?: string;
  message?: string;
}

export interface PendingEntry {
  annotation: string;
  issues: { code: string; key?: string }[];
  op?: number;
  node?: string;
}

export interface TreePlan {
  valid: boolean;
  errors?: TreeError[];
  summary: string[];
  created: Created[];
  changes: Record<string, { created: number; updated: number; deleted: number }>;
  issues: { new: PendingEntry[] };
  warnings?: TreeWarning[];
  hint?: string;
  [key: string]: unknown;
}

export interface Served {
  readonly base: string;
  readonly dir: string;
  readonly mcp: Connection;
  close(): Promise<void>;
}

/** An in-memory MCP server on the roots, with the same `call` shape as the stdio connection. */
export async function serveRoots(
  roots: readonly string[],
  scratch: readonly string[] = [],
  /** `false` keeps the compact default of the batch tools (the tests of the compact answer). */
  fullDetail = true,
): Promise<Connection> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [...roots], scratch: [...scratch] }).connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  return {
    client,
    async call<T = Record<string, unknown>>(
      name: string,
      args: Record<string, unknown> = {},
    ): Promise<Call<T>> {
      // A tree of thousands of nodes takes longer than the SDK's 60 s default request timeout.
      const result = await client.callTool(
        { name, arguments: fullDetail ? withFullDetail(name, args) : args },
        undefined,
        {
          timeout: 600_000,
        },
      );
      const content = result.content as { type: string; text: string }[];
      return {
        isError: result.isError === true,
        data: JSON.parse(content[0]!.text) as T,
      };
    },
    stderr: () => '',
    close: () => client.close(),
  };
}

/** The raw text of a call that failed in the schema (the tool refuses before running). */
export async function rawCall(
  mcp: Connection,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string }> {
  const result = await mcp.client.callTool({
    name,
    arguments: withFullDetail(name, args),
  });
  const content = result.content as { text?: string }[];
  return { isError: result.isError === true, text: content[0]?.text ?? '' };
}

/**
 * A folder with the project `screens` (one container, 1280 × 800) with the shared libraries applied, plus
 * any extra files, served by an in-memory server (the scratch folder, when given, is read-only input).
 */
export async function libraryWorkspace(
  libs: readonly ScreenLibrary[],
  extra: { scratchFiles?: Record<string, string>; files?: Record<string, string> } = {},
): Promise<Served> {
  const base = mkdtempSync(join(tmpdir(), 'mapping-create-tree-'));
  const dir = join(base, 'root', PROJECT);
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'screen.png'), Buffer.from([0]));
  let p = projectWithLayer({
    name: 'Trees',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, {
    id: CONTAINER,
    file: 'images/screen.png',
    width: 1280,
    height: 800,
  });
  for (const lib of libs) {
    cpSync(resolve(lib.dir), join(dir, 'specs', lib.id), { recursive: true });
    const parsed = parseSpecText(JSON.stringify(readSpecJson(lib)));
    if (!parsed.ok) throw new Error(`invalid ${lib.id}`);
    p = applySpecialization(p, parsed.spec, { packageSpecName: lib.specFile });
  }
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  for (const [name, text] of Object.entries(extra.files ?? {}))
    writeFileSync(join(dir, name), text);
  const scratch = join(base, 'scratch');
  mkdirSync(scratch);
  for (const [name, text] of Object.entries(extra.scratchFiles ?? {}))
    writeFileSync(join(scratch, name), text);
  writeFileSync(join(base, 'outside.json'), '{"type":"x"}');
  const mcp = await serveRoots([join(base, 'root')], [scratch]);
  return {
    base,
    dir,
    mcp,
    close: async () => {
      await mcp.close();
      rmSync(base, { recursive: true, force: true });
    },
  };
}

/** `plan_changes` of the batch (a failed call is an assertion error). */
export async function plan(
  mcp: Connection,
  operations: unknown[],
  extra: Record<string, unknown> = {},
): Promise<TreePlan> {
  return ok(
    await mcp.call<TreePlan>('plan_changes', { project: PROJECT, operations, ...extra }),
  );
}

/** The batch proposed and every change accepted and applied: the project as the app would save it. */
export async function applyBatch(
  served: Served,
  operations: unknown[],
): Promise<{ project: Project; created: Created[] }> {
  const proposed = await propose(served.mcp, PROJECT, operations);
  if (!proposed.valid) throw new Error(JSON.stringify(proposed.errors));
  const project = acceptAllAndApply(served.dir, proposed.proposal.id);
  return { project, created: proposed.created as Created[] };
}

export { readProject };

/** The marking a reference (`mapping://project/m/<code>`) names. */
export function markingOf(project: Project, ref: string) {
  const code = ref.split('/').at(-1)!;
  const found = project.markings.find((m) => m.id.replaceAll('-', '').startsWith(code));
  if (found === undefined) throw new Error(`no marking ${ref}`);
  return found;
}

export const markingEntries = (plan_: TreePlan): Created[] =>
  plan_.created.filter((c) => c.kind === 'marking');
export const annotationEntries = (plan_: TreePlan): Created[] =>
  plan_.created.filter((c) => c.kind === 'annotation');

/** The node paths of a tree, in pre-order (`tree`, `tree.children[0]`, …). */
export function nodePaths(node: IntentNode, path = 'tree'): string[] {
  const children = node.children ?? [];
  return [
    path,
    ...children.flatMap((child, i) => nodePaths(child, `${path}.children[${i}]`)),
  ];
}

/** The nodes of a tree, in pre-order. */
export function preOrder(node: IntentNode): IntentNode[] {
  return [node, ...(node.children ?? []).flatMap(preOrder)];
}

/** The depth (levels) of a tree: the root alone is 1. */
export function levelsOf(node: IntentNode): number {
  return 1 + Math.max(0, ...(node.children ?? []).map(levelsOf));
}

/** A root of the stack type holding `count - 1` leaves: a tree of exactly `count` nodes (2 levels). */
export function wideTree(kit: Kit, count: number): IntentNode {
  return {
    type: kit.stack,
    children: Array.from({ length: count - 1 }, () => ({ type: kit.leaf })),
  };
}

/** A chain of `levels` nodes: stacks inside stacks, a leaf at the bottom. */
export function chainTree(kit: Kit, levels: number): IntentNode {
  let node: IntentNode = { type: kit.leaf };
  for (let level = levels - 1; level >= 1; level -= 1)
    node = { type: kit.stack, children: [node] };
  return node;
}

export const ADD_CONTAINER = {
  op: 'add_container',
  as: '$c',
  name: 'Phone frame',
  width: 1280,
  height: 800,
  background: '#FFFFFF',
};

/** `n` containers `$c0`…, for batches that hold many trees (one tree per container). */
export const containers = (n: number): Record<string, unknown>[] =>
  Array.from({ length: n }, (_, i) => ({
    ...ADD_CONTAINER,
    as: `$c${i}`,
    name: `Frame ${i}`,
  }));

export const tree_ = (
  container: string,
  tree: unknown,
  extra: Record<string, unknown> = {},
) => ({
  op: 'create_tree',
  container,
  tree,
  ...extra,
});

export const withTree = (tree: unknown, extra: Record<string, unknown> = {}) => [
  ADD_CONTAINER,
  tree_('$c', tree, extra),
];

export const codesByNode = (reply: TreePlan) =>
  (reply.errors ?? []).map((e) => [e.node, e.code] as const);

export const nothingCreated = (reply: TreePlan) => {
  expect(reply.valid).toBe(false);
  // Only the container of the batch: no marking and no annotation.
  expect(reply.changes.markings?.created).toBe(0);
  expect(reply.changes.annotations?.created).toBe(0);
  expect(reply.created.filter((c) => c.kind !== 'container')).toEqual([]);
};

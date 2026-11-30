import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { serialize } from '../../src/model';
import { createServer } from '../../mcp/server';
import {
  A11Y_COMPONENTS,
  A11Y_FIXTURE,
  A11Y_SPEC_ID,
  a11yMcpProject,
  a11ySpecText,
  type A11yOptions,
  type A11yPlacer,
  type A11yPlainPlacer,
  type A11yRowsPlacer,
} from './a11yProject';

// A project folder on disk with the `tests/fixtures/accessibility` library applied and the markings a test places,
// served by an in-memory MCP server (stage #1128, A3). The project itself is `a11yProject.ts` (pure).

export { A11Y_SCREEN, A11Y_SPEC_ID, withAndroid } from './a11yProject';
export type { A11yOptions } from './a11yProject';

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface A11yWorkspace {
  base: string;
  dir: string;
  client: Client;
}

export async function a11yWorkspace(
  fill: (add: A11yPlacer, plain: A11yPlainPlacer, rows: A11yRowsPlacer) => void,
  options: A11yOptions = {},
): Promise<A11yWorkspace> {
  const base = mkdtempSync(join(tmpdir(), 'mapping-a11y-'));
  const dir = join(base, 'a11y');
  const lib = join(dir, 'specs', A11Y_SPEC_ID);
  mkdirSync(join(lib, 'components'), { recursive: true });
  writeFileSync(join(lib, 'accessibility.spec.json'), a11ySpecText(options));
  for (const id of A11Y_COMPONENTS) {
    const to = join(lib, 'components', `${id}.json`);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(A11Y_FIXTURE, 'components', `${id}.json`), to);
  }
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'screen.png'), Buffer.from([0]));
  writeFileSync(join(dir, 'mapping.json'), serialize(a11yMcpProject(fill, options)));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  return { base, dir, client };
}

/** Calls a tool and parses its JSON answer. */
async function rawCall(
  ws: A11yWorkspace,
  name: string,
  args: Record<string, unknown>,
): Promise<Doc> {
  const result = await ws.client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text) as Doc;
}

function dropSizeDiffers(value: unknown): number {
  let dropped = 0;
  if (Array.isArray(value)) {
    for (const item of value) dropped += dropSizeDiffers(item);
  } else if (typeof value === 'object' && value !== null) {
    const doc = value as Doc;
    if (Array.isArray(doc.issues)) {
      const kept = (doc.issues as Doc[]).filter((i) => i.code !== 'size-differs');
      dropped += doc.issues.length - kept.length;
      if (kept.length === 0) delete doc.issues;
      else doc.issues = kept;
    }
    for (const child of Object.values(doc)) dropped += dropSizeDiffers(child);
  }
  return dropped;
}

function countIssues(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((n: number, v) => n + countIssues(v), 0);
  if (typeof value !== 'object' || value === null) return 0;
  const doc = value as Doc;
  const own = Array.isArray(doc.issues) ? doc.issues.length : 0;
  return Object.values(doc).reduce((n: number, v) => n + countIssues(v), own);
}

/**
 * Calls a tool and parses its JSON answer, without the `size-differs` pending item (stage #3136): these fixtures
 * place markings at sizes that are not their materialization on purpose (a 108 x 120 button), and the tests are
 * about the accessibility audit. `list_markings` rows lose it from `incomplete` (and `incomplete: true` is applied
 * here, after the drop).
 */
export async function a11yCall(
  ws: A11yWorkspace,
  name: string,
  args: Record<string, unknown>,
): Promise<Doc> {
  if (name !== 'list_markings') {
    const doc = await rawCall(ws, name, args);
    dropSizeDiffers(doc);
    return doc;
  }
  const { incomplete: onlyIncomplete, ...rest } = args;
  const list = await rawCall(ws, name, rest);
  const rows = list.markings as Doc[];
  for (const row of rows) {
    if (row.incomplete === undefined) continue;
    const marking = await rawCall(ws, 'get_marking', { ref: row.ref });
    dropSizeDiffers(marking);
    // `incomplete` counts the annotations with a pending item: the row keeps it only if one is left.
    if (countIssues(marking) === 0) delete row.incomplete;
  }
  if (onlyIncomplete === true)
    list.markings = rows.filter((r) => r.incomplete !== undefined);
  return list;
}

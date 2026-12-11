// Stage #4074, phase MP6 (decision 29): the input schemas of `tools/list` carry each shared
// definition once per tool (`definitions` + `$ref`), and their total size stays under a ceiling.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { operationSchema } from '../../mcp/operations';
import { createServer } from '../../mcp/server';

/**
 * The ceiling of the input schemas of `tools/list` (the sum of `JSON.stringify(inputSchema).length`
 * of every tool, the `schemaBytes` of `npm run perf:mcp`), in bytes. Before MP6 the `oneOf` of the 48
 * operations was copied into 8 places and the sum was 689,174 (`render_container` alone 147,270).
 */
const TOTAL_CEILING = 580_900;
/** Measured after MP6 (stage #4074, decision 29): the ceiling was that figure + 10% (553,000). */
const MEASURED_AFTER_MP6 = 502_826;
/**
 * Measured at the closing of stage #4147 (type styles): the batch operations `create_style`, `update_style`,
 * `delete_style` and the icon pack ones are part of the one `Operation` definition each tool carries, which took
 * the total from 503,178 on `main` to 561,418. The ceiling is that figure + 1.5%.
 */
const MEASURED_AFTER_STYLES = 561_418;
/**
 * Measured with the batch operation `update_tree` (stage #3609, A2): one more operation in the `Operation` definition each
 * tool carries took the total to 572,365. The ceiling is that figure + 1.5% (raised with the owner's authorization).
 */
const MEASURED_AFTER_UPDATE_TREE = 572_365;
/**
 * The whole `tools/list` response (`JSON.stringify({ tools }).length`, the `tools/list` row of
 * `npm run perf:mcp`): descriptions included, 590,084 after MP6 (776,432 on the phase's base) and 650,530 with the style operations of stage #4147 (ceiling 660,000);
 * 661,958 with `list_people` and the authors' `role` of stage #4378 (SF6; ceiling 670,000); 674,209 with `update_tree` of stage #3609 (A2; ceiling 683,000).
 */
const LIST_CEILING = 683_000;
/** No single tool's input schema goes past this. */
const TOOL_CEILING = 80_000;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
interface ListedTool {
  name: string;
  inputSchema: Json;
}

async function listedTools(): Promise<ListedTool[]> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [] }).connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return tools as unknown as ListedTool[];
}

const bytes = (value: unknown): number => JSON.stringify(value).length;

/** Every `$ref` string found anywhere in a schema. */
function refsOf(node: Json, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) refsOf(item, found);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') found.push(value);
      else refsOf(value, found);
    }
  }
  return found;
}

/** Resolves a local `#/a/b` pointer inside `root`; `undefined` when it leads nowhere. */
function resolvePointer(root: Json, ref: string): Json | undefined {
  if (ref === '#') return root;
  if (!ref.startsWith('#/')) return undefined;
  let node: Json | undefined = root;
  for (const raw of ref.slice(2).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, Json>)[key];
    if (node === undefined) return undefined;
  }
  return node;
}

/** The `op` literals that appear in a schema (each operation's `properties.op.const`). */
function opsIn(node: Json, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) opsIn(item, found);
  } else if (node !== null && typeof node === 'object') {
    const op = (node as Record<string, Json>).op;
    if (op !== null && typeof op === 'object' && !Array.isArray(op)) {
      const constant = (op as Record<string, Json>).const;
      if (typeof constant === 'string') found.add(constant);
    }
    for (const value of Object.values(node)) opsIn(value, found);
  }
  return found;
}

describe('tools/list input schemas (stage #4074, MP6)', () => {
  it('the input schemas of tools/list stay under the total ceiling', async () => {
    const tools = await listedTools();
    expect(tools.length).toBeGreaterThan(40);
    const total = tools.reduce((sum, tool) => sum + bytes(tool.inputSchema), 0);
    expect(total).toBeLessThanOrEqual(TOTAL_CEILING);
    // The ceiling is the measurement + 1.5% (MP6's was + 10% and under 560,000: see `MEASURED_AFTER_STYLES`).
    expect(TOTAL_CEILING).toBeLessThanOrEqual(
      Math.ceil(MEASURED_AFTER_UPDATE_TREE * 1.015),
    );
    expect(MEASURED_AFTER_MP6).toBeLessThan(MEASURED_AFTER_STYLES);
    expect(JSON.stringify({ tools }).length).toBeLessThanOrEqual(LIST_CEILING);
  });

  it('no tool input schema is above 80,000 bytes', async () => {
    const tools = await listedTools();
    const big = tools
      .map((tool) => ({ name: tool.name, size: bytes(tool.inputSchema) }))
      .filter((tool) => tool.size > TOOL_CEILING);
    expect(big).toEqual([]);
  });

  it('every $ref resolves inside its own tool, in definitions', async () => {
    const tools = await listedTools();
    const broken: string[] = [];
    let seen = 0;
    for (const tool of tools) {
      for (const ref of refsOf(tool.inputSchema)) {
        seen += 1;
        const resolved = resolvePointer(tool.inputSchema, ref);
        if (resolved === undefined || !ref.startsWith('#/definitions/')) {
          broken.push(`${tool.name}: ${ref}`);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(broken).toEqual([]);
  });

  it('the operation is defined once per batch tool and render_container reuses it', async () => {
    const tools = await listedTools();
    const render = tools.find((tool) => tool.name === 'render_container')!;
    const schema = render.inputSchema as { definitions?: Record<string, Json> };
    expect(Object.keys(schema.definitions ?? {})).toContain('Operation');
    const refs = refsOf(render.inputSchema).filter(
      (ref) => ref === '#/definitions/Operation',
    );
    // `operations` and `compare.operations`.
    expect(refs.length).toBeGreaterThanOrEqual(2);
    // The operation's `oneOf` itself is not repeated outside the definition.
    expect(
      JSON.stringify(render.inputSchema).split('"const":"create_marking"').length - 1,
    ).toBe(1);
  });

  it('every op of operationSchema is in the schema of plan_changes', async () => {
    const tools = await listedTools();
    const plan = tools.find((tool) => tool.name === 'plan_changes')!;
    const inSchema = opsIn(plan.inputSchema);
    const missing = operationSchema.options
      .map((option) => String(option.shape.op.value))
      .filter((op) => !inSchema.has(op));
    expect(missing).toEqual([]);
  });
});

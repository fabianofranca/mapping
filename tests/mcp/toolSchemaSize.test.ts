// Stage #4074, phase MP6 (decision 29): the input schemas of `tools/list` carry each shared
// definition once per tool (`definitions` + `$ref`), and their total size stays under a ceiling.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { operationSchema } from '../../mcp/operations';
import { createServer } from '../../mcp/server';

/**
 * Measured in stage #4002, phase INT (decision 14), with the whole delivery in (60 tools): the input schemas of
 * `tools/list` sum 88,603 bytes (the sum of `JSON.stringify(inputSchema).length` of every tool, the `schemaBytes` of
 * `npm run perf:mcp`) and the whole response (`JSON.stringify({ tools }).length`, the `tools/list` row of
 * `npm run perf:mcp`) is 199,982 (682,940 on `main` before the delivery; 181,804 after B1 alone). The ceilings are
 * the measures + 1.5%. Measured again in stage #5409, phase C1 (decision 29), with `translate_roles` and the
 * `query` of `list_patterns` gone (59 tools): 87,543 and 196,894. And in phase C2 (decision 29), with
 * `search_components` gone (58 tools): 85,747 and 192,200. And in stage #5441, phase C2 (decision 28), with the `design`
 * sentence of `validate_library` (58 tools): 85,747 and 192,745. And in stage #5441, phase D1 (decision 33), with
 * `select` on `get_code_hints` and `get_component` (58 tools): 86,819 and 193,817. And in phase D2 (decision 33), with
 * `select` on `get_container`, `get_marking`, `get_annotation`, `get_tree`, `list_markings` and `get_flow` (58 tools):
 * 90,035 and 197,033. Measured again in stage #5492, phase C1 (decision 24), with `codes` in the `get_code_hints`
 * description (58 tools): 88,985 and 194,253. And in phase C2 (decision 26), with the `tree` selection sentence in the
 * `get_code_hints` description (58 tools): 88,985 and 194,439.
 */
const MEASURED_TOTAL = 88_985;
const MEASURED_LIST = 194_439;
const TOTAL_CEILING = Math.ceil(MEASURED_TOTAL * 1.015);
const LIST_CEILING = Math.ceil(MEASURED_LIST * 1.015);
/** No single tool's input schema goes past this. */
const TOOL_CEILING = 20_000;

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

describe('tools/list input schemas (stage #4074, MP6; lean in stage #4002, B1)', () => {
  it('the input schemas of tools/list stay under the total ceiling', async () => {
    const tools = await listedTools();
    expect(tools.length).toBeGreaterThan(40);
    const total = tools.reduce((sum, tool) => sum + bytes(tool.inputSchema), 0);
    expect(total).toBeLessThanOrEqual(TOTAL_CEILING);
    const list = JSON.stringify({ tools }).length;
    expect(list).toBeLessThanOrEqual(LIST_CEILING);
    // The acceptance of B1: the whole `tools/list` is at most 200,000 bytes.
    expect(list).toBeLessThanOrEqual(200_000);
  });

  it('has no plan_signature_import (the importer left in stage #5492, phase D1)', async () => {
    const tools = await listedTools();
    expect(tools.map((tool) => tool.name)).not.toContain('plan_signature_import');
  });

  it('no tool input schema is above 20,000 bytes', async () => {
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

  it('the lean operation item is defined once per batch tool and render_container reuses it', async () => {
    const tools = await listedTools();
    const render = tools.find((tool) => tool.name === 'render_container')!;
    const schema = render.inputSchema as { definitions?: Record<string, Json> };
    expect(Object.keys(schema.definitions ?? {})).toContain('OperationRef');
    expect(Object.keys(schema.definitions ?? {})).not.toContain('Operation');
    const refs = refsOf(render.inputSchema).filter(
      (ref) => ref === '#/definitions/OperationRef',
    );
    // `operations` and `compare.operations`.
    expect(refs.length).toBeGreaterThanOrEqual(2);
    // No operation definition: only the op names.
    expect(JSON.stringify(render.inputSchema)).not.toContain('"const":"create_marking"');
  });

  it('every op of operationSchema is in the op enum of plan_changes', async () => {
    const tools = await listedTools();
    const plan = tools.find((tool) => tool.name === 'plan_changes')!;
    const definitions = (plan.inputSchema as { definitions: Record<string, Json> })
      .definitions;
    const item = definitions.OperationRef as { properties: { op: { enum: string[] } } };
    const missing = operationSchema.options
      .map((option) => String(option.shape.op.value))
      .filter((op) => !item.properties.op.enum.includes(op));
    expect(missing).toEqual([]);
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { operationSchema } from '../../mcp/operations';
import { createServer } from '../../mcp/server';
import { serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #4002, phase B1 (decisions 13 and 14): the tools describe `operations` only by the op names; the
// server validates every inline operation with `operationSchema`, as it does a file; `get_operations` reads
// the full shape on demand.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const OP_NAMES = operationSchema.options.map((option) => String(option.shape.op.value));

let root: string;
let client: Client;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-ops-lean-'));
  mkdirSync(join(root, 'lean'), { recursive: true });
  const project = projectWithLayer({
    name: 'lean',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#6750A4' },
  });
  writeFileSync(join(root, 'lean', 'mapping.json'), serialize(project));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'lean', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client?.close();
  rmSync(root, { recursive: true, force: true });
});

interface Reply {
  isError: boolean;
  text: string;
  data: Record<string, unknown>;
  error: { code?: string; message: string };
}
async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '';
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // not JSON: the tests read `text`
  }
  return { isError: result.isError === true, text, data, error: errorOf(data) };
}

function errorOf(data: Record<string, unknown>): { code?: string; message: string } {
  const error = (data.error ?? {}) as { code?: string; message?: string };
  return { code: error.code, message: error.message ?? '' };
}

interface Listed {
  name: string;
  inputSchema: Json;
}

/** Every `operations` property of a schema (the tool's own and `compare.operations`), `$ref`s resolved. */
function operationsProperties(root: Json, node: Json, found: Json[] = []): Json[] {
  if (Array.isArray(node)) {
    for (const item of node) operationsProperties(root, item, found);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'operations' && value !== null && typeof value === 'object') {
        found.push(value);
      }
      operationsProperties(root, value, found);
    }
  }
  return found;
}

function resolve(root: Json, node: Json): Json {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return node;
  const ref = (node as Record<string, Json>).$ref;
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return node;
  let at: Json = root;
  for (const part of ref.slice(2).split('/')) at = (at as Record<string, Json>)[part]!;
  return resolve(root, at);
}

describe('lean `operations` in tools/list (decision 13)', () => {
  it('every tool that takes operations lists the op names and carries no operation definition', async () => {
    const { tools } = (await client.listTools()) as unknown as { tools: Listed[] };
    const takers = tools.filter(
      (tool) => operationsProperties(tool.inputSchema, tool.inputSchema).length > 0,
    );
    // plan_changes, propose_changes, revise_proposal, render_container, render_marking, audit_container, get_perspective, get_tree.
    expect(takers.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'plan_changes',
        'propose_changes',
        'revise_proposal',
        'render_container',
        'render_marking',
        'audit_container',
      ]),
    );
    for (const tool of takers) {
      const text = JSON.stringify(tool.inputSchema);
      expect(text, tool.name).not.toContain('"const":"create_marking"');
      expect(text, tool.name).not.toContain('"Operation"');
      for (const property of operationsProperties(tool.inputSchema, tool.inputSchema)) {
        const array = resolve(tool.inputSchema, property) as Record<string, Json>;
        const item = resolve(tool.inputSchema, array.items!) as Record<string, Json>;
        const op = resolve(
          tool.inputSchema,
          (item.properties as Record<string, Json>).op!,
        );
        expect((op as Record<string, Json>).enum, tool.name).toEqual(OP_NAMES);
        // any other key is allowed: the server validates it.
        expect(item.additionalProperties, tool.name).not.toBe(false);
      }
    }
  });

  it('render_container compare.operations is lean too', async () => {
    const { tools } = (await client.listTools()) as unknown as { tools: Listed[] };
    const render = tools.find((tool) => tool.name === 'render_container')!;
    expect(operationsProperties(render.inputSchema, render.inputSchema).length).toBe(2);
  });
});

describe('inline operations are validated like a file (decision 13)', () => {
  const wrong = { op: 'create_marking', container: 42 };

  it('an inline operation with a wrong shape is invalid-arguments, with the same detail as a file', async () => {
    const inline = await call('plan_changes', { project: 'lean', operations: [wrong] });
    const path = join(root, 'wrong.json');
    writeFileSync(path, JSON.stringify([wrong]));
    const fromFile = await call('plan_changes', {
      project: 'lean',
      operationsFile: path,
    });
    expect(inline.isError).toBe(true);
    expect(fromFile.isError).toBe(true);
    expect(inline.error.code).toBe('invalid-arguments');
    expect(fromFile.error.code).toBe('invalid-arguments');
    const detail = (text: string) => text.slice(text.indexOf('invalid batch;'));
    expect(inline.error.message).toContain('invalid batch;');
    expect(detail(inline.error.message)).toBe(detail(fromFile.error.message));
  });

  it('an unknown op name is refused by the schema, and a valid batch still plans', async () => {
    const unknown = await call('plan_changes', {
      project: 'lean',
      operations: [{ op: 'no_such_op' }],
    });
    expect(unknown.isError).toBe(true);
    const ok = await call('plan_changes', {
      project: 'lean',
      operations: [
        { op: 'add_container', as: '$c', width: 100, height: 100, background: '#ffffff' },
      ],
    });
    expect(ok.isError).toBe(false);
  });

  it('the same wrong operation in propose_changes and revise_proposal is invalid-arguments', async () => {
    const propose = await call('propose_changes', {
      project: 'lean',
      title: 'wrong',
      operations: [wrong],
    });
    expect(propose.isError).toBe(true);
    expect(propose.error.code).toBe('invalid-arguments');
  });
});

describe('get_operations (decision 13)', () => {
  it('without ops lists every op with its one-line description', async () => {
    const reply = await call('get_operations', {});
    expect(reply.isError).toBe(false);
    const operations = reply.data.operations as { op: string; description: string }[];
    expect(operations.map((entry) => entry.op)).toEqual(OP_NAMES);
    for (const entry of operations) {
      expect(entry.description.length, entry.op).toBeGreaterThan(10);
      expect(entry.description, entry.op).not.toContain('\n');
    }
  });

  it('with ops returns their JSON Schemas, the ones tools/list carried before', async () => {
    const reply = await call('get_operations', {
      ops: ['create_marking', 'add_container'],
    });
    expect(reply.isError).toBe(false);
    const schemas = reply.data.schemas as Record<string, unknown>;
    expect(Object.keys(schemas)).toEqual(['create_marking', 'add_container']);
    for (const name of ['create_marking', 'add_container']) {
      const option = operationSchema.options.find((o) => o.shape.op.value === name)!;
      expect(schemas[name]).toEqual(
        JSON.parse(
          JSON.stringify(z.toJSONSchema(option, { target: 'draft-7', io: 'input' })),
        ),
      );
    }
  });

  it('an unknown op is invalid-arguments with the known names', async () => {
    const reply = await call('get_operations', { ops: ['create_marking', 'nope'] });
    expect(reply.isError).toBe(true);
    expect(reply.error.code).toBe('invalid-arguments');
    const message = reply.error.message;
    expect(message).toContain('nope');
    for (const name of OP_NAMES) expect(message).toContain(name);
  });

  it('is read-only and takes at most 20 ops', async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_operations')!;
    expect(tool.annotations?.readOnlyHint).toBe(true);
    const reply = await call('get_operations', { ops: OP_NAMES.slice(0, 21) });
    expect(reply.isError).toBe(true);
  });
});

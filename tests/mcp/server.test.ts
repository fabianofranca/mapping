import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createServer } from '../../mcp/server';

describe('MCP server (in memory)', () => {
  it('announces the tools and, with nonexistent roots, lists only the roots', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: ['/root/a', '/root/b'] }).connect(serverSide);
    const client = new Client({ name: 'teste', version: '0' });
    await client.connect(clientSide);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toContain('list_projects');

    const result = await client.callTool({ name: 'list_projects', arguments: {} });
    const text = (result.content as { type: string; text: string }[])[0]!.text;
    expect(JSON.parse(text)).toEqual({
      roots: ['/root/a', '/root/b'],
      missingRoots: ['/root/a', '/root/b'],
      scratch: [],
      missingScratch: [],
      projects: [],
    });
    await client.close();
  });

  it('the revise_proposal description names operationsFile', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: ['/root/a'] }).connect(serverSide);
    const client = new Client({ name: 'teste', version: '0' });
    await client.connect(clientSide);
    const { tools } = await client.listTools();
    const revise = tools.find((tool) => tool.name === 'revise_proposal');
    expect(revise?.description).toContain('`operationsFile`');
    await client.close();
  });

  it('the instructions point to read_doc and the tool is read only', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: ['/root/a'] }).connect(serverSide);
    const client = new Client({ name: 'teste', version: '0' });
    await client.connect(clientSide);
    expect(client.getInstructions()).toContain('read_doc');
    const { tools } = await client.listTools();
    const readDoc = tools.find((tool) => tool.name === 'read_doc');
    expect(readDoc?.annotations?.readOnlyHint).toBe(true);
    const result = await client.callTool({
      name: 'read_doc',
      arguments: { doc: 'MODEL.md' },
    });
    const text = (result.content as { type: string; text: string }[])[0]!.text;
    const index = JSON.parse(text) as { doc: string; sections: { slug: string }[] };
    expect(index.doc).toBe('MODEL.md');
    expect(index.sections.map((s) => s.slug)).toContain('where-the-details-are');
    await client.close();
  });

  // Stage #5393, C1 (decision 15): no instruction sends an agent to the whole guide.
  it('the instructions cite no resource but MODEL.md and name the guide section through read_doc', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: ['/root/a'] }).connect(serverSide);
    const client = new Client({ name: 'teste', version: '0' });
    await client.connect(clientSide);
    const instructions = client.getInstructions() ?? '';
    const resources = instructions.match(/mapping-docs:\/\/[A-Za-z-]+\.md/g) ?? [];
    expect([...new Set(resources)]).toEqual(['mapping-docs://MODEL.md']);
    expect(instructions).toContain(
      'read_doc({ doc: "AGENT-GUIDE.md", section: "The tools at a glance" })',
    );
    await client.close();
  });

  it('every line of the workspace texts that names the guide resource also names read_doc', () => {
    const base = join(__dirname, '../../examples/workspace');
    for (const file of ['AGENTS.md', '.agents/skills/screen-builder/SKILL.md']) {
      const lines = readFileSync(join(base, file), 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (line.includes('mapping-docs://AGENT-GUIDE.md')) {
          expect(line, `${file}:${index + 1}`).toContain('read_doc');
        }
      });
    }
  });
});

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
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
});

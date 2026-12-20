import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createServer } from '../../mcp/server';

// Guard for the texts the agent reads (stage #5509): the compare section names both image
// queries and the four reading facts, and the instructions name the image query for a screen
// with no file. Later phases add the order-sentence cases.

async function withClient<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: ['/root/a'] }).connect(serverSide);
  const client = new Client({ name: 'texts', version: '0' });
  await client.connect(clientSide);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

async function readSection(client: Client, section: string): Promise<string> {
  const result = await client.callTool({
    name: 'read_doc',
    arguments: { doc: 'AGENT-GUIDE.md', section },
  });
  return (result.content as { type: string; text: string }[])[0]!.text;
}

describe('agent texts', () => {
  it('the compare section names both image queries and the four reading facts', async () => {
    const text = await withClient((client) =>
      readSection(client, 'comparing-what-was-built-with-the-reference'),
    );
    for (const name of [
      'get_container_file',
      'render_container',
      'variantOf',
      'get_marking',
      'list_markings',
      'get_tree',
      'diverges',
      'notices',
    ]) {
      expect(text, name).toContain(name);
    }
  });

  it('the server instructions name render_container for a screen with no file', async () => {
    const instructions = await withClient((client) =>
      Promise.resolve(client.getInstructions()),
    );
    const sentence = instructions!
      .split('\n')
      .find((line) => line.includes('To see a marking'));
    expect(sentence).toContain('get_marking_image');
    expect(sentence).toContain('get_container_file');
    expect(sentence).toContain('render_container');
  });

  it('the get_container_file description points to render_container', async () => {
    const description = await withClient(async (client) => {
      const { tools } = await client.listTools();
      return tools.find((tool) => tool.name === 'get_container_file')?.description;
    });
    expect(description).toContain('render_container');
  });
});

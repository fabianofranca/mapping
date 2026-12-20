import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readFileSync } from 'node:fs';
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

  // Decision 10: the order sentences became information (#5441 decision 34).
  const REMOVED = [
    'in this order. A step',
    'not a silent skip',
    'Read it before planning',
    'instead of guessing or dropping',
    'check your own work before proposing',
    'Read them before writing',
    'before you plan a screen',
    'Read it after each plan',
    'Read it after building',
    'before `propose_changes`',
    'After each plan, read',
    'until there is no error',
    'repeat after each fix',
    'Fix every `must`',
  ];
  const KEPT = [
    'Never refuse to build',
    'Huge proposals',
    'Prefer the type whose document',
  ];
  const GUIDE_SECTIONS = [
    'the-tools-at-a-glance',
    'changing-a-project-proposals-for-review',
    'from-the-mapping-to-the-instantiation-code',
    'best-practices',
  ];

  async function agentTexts(): Promise<{ all: string; tools: Map<string, string> }> {
    return withClient(async (client) => {
      const { tools } = await client.listTools();
      const map = new Map(tools.map((tool) => [tool.name, tool.description ?? '']));
      const parts = [client.getInstructions() ?? '', ...map.values()];
      for (const section of GUIDE_SECTIONS)
        parts.push(await readSection(client, section));
      parts.push(readFileSync('examples/workspace/AGENTS.md', 'utf8'));
      parts.push(
        readFileSync('examples/workspace/.agents/skills/screen-builder/SKILL.md', 'utf8'),
      );
      return { all: parts.join('\n'), tools: map };
    });
  }

  it('no step-order phrase is left in the texts the agent reads', async () => {
    const { all } = await agentTexts();
    for (const phrase of REMOVED) expect(all, phrase).not.toContain(phrase);
  });

  it('the quality phrases stay', async () => {
    const { all } = await agentTexts();
    for (const phrase of KEPT) expect(all, phrase).toContain(phrase);
  });

  it('the design key text has no library clause', async () => {
    const { tools } = await agentTexts();
    for (const name of ['plan_changes', 'propose_changes', 'revise_proposal']) {
      const text = tools.get(name) ?? '';
      expect(text, name).toContain('`design`');
      expect(text, name).not.toContain('`library`');
    }
  });
});

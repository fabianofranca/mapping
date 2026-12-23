import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createServer } from '../../mcp/server';

// Stage #5758, decision 64: what the agent reads says "comment". The only exception is the
// name of the `watch-conversations` skill, which does not change (decision 62).

const EXCEPTION = /watch-conversations/g;
const OLD_WORD = /conversation/i;

async function withClient<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: ['/root/a'] }).connect(serverSide);
  const client = new Client({ name: 'comment-word', version: '0' });
  await client.connect(clientSide);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

/** Every string in `value` (names of properties included), with its path. */
function strings(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    strings(child, `${path}.${key}`),
  );
}

function offenders(entries: [string, string][]): string[] {
  return entries
    .filter(([, text]) => OLD_WORD.test(text.replace(EXCEPTION, '')))
    .map(([path]) => path);
}

describe('the word "comment" in what the agent reads', () => {
  it('no tool description or parameter description says "conversation"', async () => {
    const { tools } = await withClient((client) => client.listTools());
    expect(tools.length).toBeGreaterThan(0);
    expect(offenders(tools.flatMap((tool) => strings(tool, tool.name)))).toEqual([]);
  });

  it('the server instructions do not say "conversation"', async () => {
    const instructions = await withClient((client) =>
      Promise.resolve(client.getInstructions()),
    );
    expect(offenders([['instructions', instructions!]])).toEqual([]);
  });

  it('no resource title or description says "conversation"', async () => {
    const { resources } = await withClient((client) => client.listResources());
    expect(resources.length).toBeGreaterThan(0);
    expect(offenders(resources.flatMap((r) => strings(r, r.uri)))).toEqual([]);
  });
});

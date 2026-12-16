// @vitest-environment node
// Stage #4002, B2, decision 16: the cloud tester's stdio client adds `detail: "full"` to the three batch tools when a
// call carries no `detail`, so the scripts that read `created` keep working; a given `detail` is kept, and no other tool
// gets one. The server here only echoes the arguments it receives.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const tmp = mkdtempSync(path.join(tmpdir(), 'mapping-detail-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const client = path.resolve('scripts/testing/mcp-stdio-client.mjs');
const server = path.join(tmp, 'echo.cjs');
writeFileSync(
  server,
  `
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const m = JSON.parse(line);
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n');
  if (m.method === 'initialize') reply({ instructions: 'ok' });
  if (m.method === 'tools/call') reply({ content: [{ type: 'text', text: JSON.stringify({ sent: m.params.arguments }) }] });
});
`,
);

/** The arguments the server received for each call, in order. */
function sentFor(calls: unknown[]): Record<string, unknown>[] {
  const file = path.join(tmp, 'calls.json');
  writeFileSync(file, JSON.stringify(calls));
  const run = spawnSync('node', [client, file, '--', server], { encoding: 'utf8' });
  expect(run.status).toBe(0);
  // Each call prints `=== <tool>` and the response as a JSON array of its text items.
  return [...run.stdout.matchAll(/^=== (?!instructions)\S+\n(\[[\s\S]*?\n\])$/gm)].map(
    (m) =>
      (
        JSON.parse((JSON.parse(m[1]!) as string[])[0]!) as {
          sent: Record<string, unknown>;
        }
      ).sent,
  );
}

describe('the stdio client and the `detail` of the batch tools', () => {
  it('adds `detail: "full"` to plan_changes, propose_changes and revise_proposal when the call has none', () => {
    const sent = sentFor([
      { name: 'plan_changes', args: { project: 'p', operations: [] } },
      { name: 'propose_changes', args: { project: 'p', title: 't', operations: [] } },
      { name: 'revise_proposal', args: { ref: 'p/1', operations: [] } },
    ]);
    expect(sent.map((s) => s.detail)).toEqual(['full', 'full', 'full']);
    expect(sent[0]).toMatchObject({ project: 'p', operations: [] });
  });

  it('keeps a `detail` the call gives', () => {
    const sent = sentFor([
      { name: 'plan_changes', args: { project: 'p', detail: 'compact' } },
      { name: 'revise_proposal', args: { ref: 'p/1', detail: 'full' } },
    ]);
    expect(sent.map((s) => s.detail)).toEqual(['compact', 'full']);
  });

  it('adds nothing to another tool, nor to a call with no arguments', () => {
    const sent = sentFor([
      { name: 'get_project', args: { project: 'p' } },
      { name: 'list_projects' },
    ]);
    expect(sent[0]).not.toHaveProperty('detail');
    expect(sent[1]).not.toHaveProperty('detail');
  });
});

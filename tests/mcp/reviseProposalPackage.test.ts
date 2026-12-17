import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serialize } from '../../src/model';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { openPreview } from '../../mcp/renderPreview';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { withFullDetail } from './workspace';

// A1 (stage #4002, decisions 10 to 12): `revise_proposal` over a proposal that brings a library package reads that
// package's components and fonts from the proposal folder, as the preview over the proposal does. Before, it read the
// project's catalog and failed with `has no component`, `is not a component instance` and `invalid-parent`.

const FIXTURE = 'tests/fixtures/revise-package';
const ROBOTO_500 = 'tests/fixtures/fonts/roboto-latin-500-normal.woff';
const TEXT = 'Mapping revision measured with the package font';

let base: string;
let client: Client;
let roots: Roots;

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: withFullDetail(name, args) });
  const content = result.content as { type: string; text?: string }[];
  return {
    isError: result.isError === true,
    json: JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}'),
  };
}

const ok = (reply: Reply) => {
  expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
  return reply;
};

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  width: 400,
  height: 240,
  background: '#FFFFFF',
};
const apply = (): Operation => ({
  op: 'apply_specialization',
  file: join(base, 'package'),
});
const CARD = {
  op: 'create_tree',
  container: '$screen',
  at: { x: 20, y: 20 },
  tree: { as: '$card', type: 'revise-package/card', values: { title: 'Card' } },
} as unknown as Operation;

/** A new project, a proposal that applies the package and creates the screen with one card. */
async function proposed(name: string) {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'mapping.json'),
    serialize(
      projectWithLayer({
        name: 'P',
        now: NOW,
        firstLayer: {
          id: 'cccccccc-0000-4000-8000-000000000001',
          name: 'L',
          color: '#D32F2F',
        },
      }),
    ),
  );
  const reply = ok(
    await call('propose_changes', {
      project: name,
      title: 'Library',
      operations: [apply(), SCREEN, CARD],
    }),
  );
  const created = reply.json.created as { kind: string; ref?: string; alias?: string }[];
  return {
    project: name,
    proposal: reply.json.proposal.ref as string,
    container: created.find((c) => c.kind === 'container')!.ref!,
    card: created.find((c) => c.alias === '$card')!.ref!,
  };
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-revise-package-'));
  roots = new Roots([base]);
  const pkg = join(base, 'package');
  mkdirSync(join(pkg, 'fonts'), { recursive: true });
  cpSync(join(FIXTURE, 'components'), join(pkg, 'components'), { recursive: true });
  cpSync(
    join(FIXTURE, 'revise-package.spec.json'),
    join(pkg, 'revise-package.spec.json'),
  );
  cpSync(ROBOTO_500, join(pkg, 'fonts', 'Roboto-Medium.woff'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('revise_proposal over a proposal that brings a library package', () => {
  it('creates a tree of a component type of the package (dry run, then written)', async () => {
    const p = await proposed('create');
    const operations = [
      {
        op: 'create_tree',
        container: p.container,
        at: { x: 20, y: 160 },
        tree: { as: '$tag', type: 'revise-package/tag', values: { label: 'Hi' } },
      },
    ];
    const dry = ok(
      await call('revise_proposal', {
        project: p.project,
        ref: p.proposal,
        operations,
        dryRun: true,
      }),
    );
    expect(JSON.stringify(dry.json.errors ?? [])).toBe('[]');
    expect(dry.json.dryRun).toBe(true);
    const written = ok(
      await call('revise_proposal', { project: p.project, ref: p.proposal, operations }),
    );
    expect(written.json.revised).toBe(true);
    expect(written.json.counts.added).toBeGreaterThan(0);
  });

  it('updates a tree whose root the proposal created', async () => {
    const p = await proposed('update');
    const read = ok(
      await call('get_tree', {
        project: p.project,
        ref: p.container,
        proposal: p.proposal,
        refs: true,
      }),
    );
    const [entry] = read.json.trees as {
      root: string;
      tree: Record<string, unknown>;
      refs: Record<string, string>;
    }[];
    const tree = {
      ...entry!.tree,
      ref: entry!.refs.tree,
      values: { title: 'Renamed card' },
    };
    const revised = ok(
      await call('revise_proposal', {
        project: p.project,
        ref: p.proposal,
        operations: [{ op: 'update_tree', marking: entry!.root, tree }],
      }),
    );
    expect(revised.json.revised).toBe(true);
  });

  it('creates a marking inside an instance the proposal created', async () => {
    const p = await proposed('inside');
    const revised = ok(
      await call('revise_proposal', {
        project: p.project,
        ref: p.proposal,
        operations: [
          {
            op: 'create_tree',
            inside: p.card,
            tree: {
              slot: 'content',
              type: 'revise-package/tag',
              values: { label: 'In' },
            },
          },
        ],
      }),
    );
    expect(revised.json.revised).toBe(true);
  });

  it('measures a text with the package font: the revised rectangle equals the preview over the proposal', async () => {
    const p = await proposed('measure');
    const tag = {
      op: 'create_tree',
      container: p.container,
      at: { x: 20, y: 160 },
      tree: { as: '$tag', type: 'revise-package/tag', values: { label: TEXT } },
    };
    const revised = ok(
      await call('revise_proposal', {
        project: p.project,
        ref: p.proposal,
        operations: [tag],
        dryRun: true,
      }),
    );
    expect(revised.json.dryRun).toBe(true);
    const preview = await openPreview(roots, () => 0, {
      ref: p.container,
      proposal: p.proposal,
      operations: [tag as unknown as Operation],
    });
    const id = (preview.aliases.get('$tag') as { id: string }).id;
    const width = preview.refs.project.markings.find((m) => m.id === id)!.rect.width;
    expect(width).toBeGreaterThan(80);
    // The stored revision carries the width the preview measured.
    const written = ok(
      await call('revise_proposal', {
        project: p.project,
        ref: p.proposal,
        operations: [tag],
      }),
    );
    expect(written.json.revised, JSON.stringify(written.json.errors)).toBe(true);
    const stored = ok(
      await call('get_proposal', { project: p.project, ref: p.proposal }),
    );
    const changes = stored.json.changes as {
      entity: string;
      to: { rect?: { y: number; width: number } };
    }[];
    const tagChange = changes.find((c) => c.entity === 'marking' && c.to.rect?.y === 160);
    expect(tagChange?.to.rect?.width).toBe(width);
    // The package font is the measure `measure_component` gives for that folder, not the built-in font's.
    const measured = ok(
      await call('measure_component', {
        project: p.project,
        path: join(base, 'package'),
        type: 'tag',
        values: { label: TEXT },
      }),
    );
    expect(measured.json.approximate).toBe(false);
    expect(width).toBe(measured.json.pixels.width);
  });
});

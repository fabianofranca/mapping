import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { serveRoots } from './createTreeSupport';
import type { Connection } from './workspace';

// Compact batch answers (stage #4002, B2, decisions 15 to 17): `plan_changes`, `propose_changes` and `revise_proposal`
// answer compact by default and `detail: "full"` brings today's answer plus `aliases`. The fixture has the shape of
// the issue's flow: 24 screens over the bundled `material3-compose` package, 4 pages and 21 arrows.

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
const FLOW = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/flow24.json'), 'utf8'),
) as Record<string, unknown>[];
const COMPACT_MAX_BYTES = 20_000;
const COMPACT_MAX_SHARE = 0.25;

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-compact-'));
  const dir = join(root, 'flow');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(LIBRARY, join(dir, 'specs', 'material3-compose'), { recursive: true });
  const spec = parseSpecText(
    readFileSync(join(LIBRARY, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!spec.ok) throw new Error('unreadable library');
  let p = projectWithLayer({
    name: 'Flow',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  p = applySpecialization(p, spec.spec, {
    packageSpecName: 'material3-compose.spec.json',
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  mcp = await serveRoots([root], [], false);
});

afterAll(async () => {
  await mcp?.close();
});

const bytes = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');

/** A report without the ids a call generates (every call to `plan_changes` draws new ones). */
const withoutIds = (value: unknown): unknown =>
  value === undefined
    ? undefined
    : JSON.parse(
        JSON.stringify(value).replace(
          /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[0-9a-f]{8}\b/g,
          '#',
        ),
      );

async function planFlow(detail?: 'compact' | 'full'): Promise<Doc> {
  const { data, isError } = await mcp.call<Doc>('plan_changes', {
    project: 'flow',
    operations: FLOW,
    ...(detail === undefined ? {} : { detail }),
  });
  expect(isError).toBe(false);
  return data;
}

describe('plan_changes on the 24-screen flow', () => {
  it('is at most 25% of the full answer and 20,000 bytes, and keeps what an agent acts on', async () => {
    const compact = await planFlow();
    const full = await planFlow('full');
    const sizes = { compact: bytes(compact), full: bytes(full) };
    // The sizes the PR records (decision 17).
    console.info(
      `flow24 plan_changes bytes: full=${sizes.full} compact=${sizes.compact}`,
    );
    expect(full.valid).toBe(true);
    expect(sizes.compact).toBeLessThanOrEqual(COMPACT_MAX_BYTES);
    expect(sizes.compact).toBeLessThanOrEqual(sizes.full * COMPACT_MAX_SHARE);
    for (const key of ['errors', 'issues', 'warnings', 'design', 'summary', 'changes'])
      expect(withoutIds(compact[key]), key).toEqual(withoutIds(full[key]));
    expect(compact.valid).toBe(full.valid);
    expect(compact.hint).toBe(full.hint);
  });

  it('leaves out `created` and the notice list, and says so in `omitted`', async () => {
    const compact = await planFlow();
    const full = await planFlow('full');
    expect(compact.created).toBeUndefined();
    expect(Array.isArray(full.created)).toBe(true);
    expect(compact.notices).toEqual({ new: full.notices.new.length });
    const parts = (compact.omitted as { part: string; bytes: number }[]).map(
      (o) => o.part,
    );
    expect(parts).toContain('created');
    const created = (compact.omitted as { part: string; bytes: number }[]).find(
      (o) => o.part === 'created',
    )!;
    expect(Math.abs(created.bytes - bytes(full.created))).toBeLessThan(200);
  });

  it('carries the alias → reference map in both answers, with the op and the node', async () => {
    const compact = await planFlow();
    const full = await planFlow('full');
    expect(withoutIds(compact.aliases)).toEqual(withoutIds(full.aliases));
    const go = compact.aliases['$go0'];
    expect(go.ref).toMatch(/^mapping:\/\/flow\/m\//);
    expect(typeof go.op).toBe('number');
    expect(go.node).toBeTypeOf('string');
    // A named kind has no reference: its id and name.
    expect(compact.aliases['$page2']).toMatchObject({ kind: 'page', name: 'Flow 2' });
    expect(compact.aliases['$page2'].ref).toBeUndefined();
    expect(Object.keys(compact.aliases)).toContain('$arrow0');
    const fromFull = (full.aliases as Doc)['$go0'];
    expect(fromFull.op).toBe(go.op);
  });

  it('`detail: "compact"` is the default', async () => {
    expect(withoutIds(await planFlow('compact'))).toEqual(withoutIds(await planFlow()));
  });
});

describe('a refused or small batch', () => {
  it('propose_changes refused answers compact, with the same errors as full', async () => {
    const refused = {
      project: 'flow',
      title: 'Bad',
      operations: [
        ...FLOW.slice(0, 4),
        {
          op: 'create_tree',
          container: '$missing',
          tree: { type: 'material3-compose/box' },
        },
      ],
    };
    const compact = await mcp.call<Doc>('propose_changes', refused);
    const full = await mcp.call<Doc>('propose_changes', { ...refused, detail: 'full' });
    expect(compact.data.proposed).toBe(false);
    expect(compact.data.created).toBeUndefined();
    expect(withoutIds(compact.data.errors)).toEqual(withoutIds(full.data.errors));
    expect(full.data.created).toBeDefined();
    expect(withoutIds(compact.data.aliases)).toEqual(withoutIds(full.data.aliases));
  });

  it('propose_changes valid answers compact by default and full on request', async () => {
    const operations = FLOW.slice(0, 6);
    const compact = await mcp.call<Doc>('propose_changes', {
      project: 'flow',
      title: 'First screens',
      operations,
    });
    expect(compact.isError).toBe(false);
    expect(compact.data.proposed).toBe(true);
    expect(compact.data.created).toBeUndefined();
    expect(compact.data.proposal.ref).toMatch(/^mapping:\/\/flow\/p\//);
    expect(compact.data.reviewChanges).toBeDefined();
    expect(typeof compact.data.notices.new).toBe('number');
    expect(compact.data.aliases['$s0']).toBeDefined();
    const full = await mcp.call<Doc>('propose_changes', {
      project: 'flow',
      title: 'First screens, in full',
      operations,
      detail: 'full',
    });
    expect(full.data.created.length).toBeGreaterThan(0);
    expect(full.data.aliases['$s0']).toBeDefined();
    expect(bytes(compact.data)).toBeLessThan(bytes(full.data));
  });

  it('revise_proposal answers compact by default and full on request', async () => {
    const proposed = await mcp.call<Doc>('propose_changes', {
      project: 'flow',
      title: 'To revise',
      operations: FLOW.slice(0, 4),
      detail: 'full',
    });
    const reference = proposed.data.proposal.ref as string;
    const container = (proposed.data.created as Doc[]).find(
      (c) => c.kind === 'container',
    )!;
    const operations = [
      { op: 'update_container', container: container.ref, name: 'Renamed screen' },
    ];
    const compact = await mcp.call<Doc>('revise_proposal', {
      ref: reference,
      operations,
      dryRun: true,
    });
    const full = await mcp.call<Doc>('revise_proposal', {
      ref: reference,
      operations,
      dryRun: true,
      detail: 'full',
    });
    expect(compact.isError).toBe(false);
    expect(compact.data.created).toBeUndefined();
    expect(Array.isArray(full.data.created)).toBe(true);
    expect(compact.data.counts).toEqual(full.data.counts);
    expect(compact.data.changed).toBeUndefined();
    expect(full.data.changed).toBeDefined();
  });

  // Stage #5393, C1 (decision 14): the compact `revise_proposal` also leaves out its three per-change lists.
  it('revise_proposal over the 24-screen proposal keeps `counts` and lists the three lists in `omitted`', async () => {
    const proposed = await mcp.call<Doc>('propose_changes', {
      project: 'flow',
      title: 'Flow to revise',
      operations: FLOW,
      detail: 'full',
    });
    expect(proposed.isError).toBe(false);
    const reference = proposed.data.proposal.ref as string;
    // The same flow again, under distinct aliases and page names.
    const again = JSON.parse(
      JSON.stringify(FLOW)
        .replace(/\$([A-Za-z])/g, '$$r$1')
        .replace(/Flow (\d)/g, 'Flow r$1'),
    ) as Record<string, unknown>[];
    const call = (detail?: 'compact' | 'full') =>
      mcp.call<Doc>('revise_proposal', {
        ref: reference,
        operations: again,
        dryRun: true,
        ...(detail === undefined ? {} : { detail }),
      });
    const compact = await call();
    const full = await call('full');
    expect(full.isError).toBe(false);
    console.info(
      `flow24 revise_proposal bytes: full=${bytes(full.data)} compact=${bytes(compact.data)}`,
    );
    expect(compact.data.counts).toEqual(full.data.counts);
    for (const list of ['added', 'changed', 'dropped']) {
      expect(compact.data[list], list).toBeUndefined();
    }
    for (const list of ['added', 'changed', 'dropped']) {
      expect(Array.isArray(full.data[list]), list).toBe(true);
    }
    const omitted = compact.data.omitted as { part: string; bytes: number }[];
    for (const list of ['added', 'changed', 'dropped']) {
      const entry = omitted.find((o) => o.part === list);
      expect(entry, list).toBeDefined();
      expect(Math.abs(entry!.bytes - bytes(full.data[list]))).toBeLessThan(200);
    }
    expect(bytes(compact.data)).toBeLessThanOrEqual(COMPACT_MAX_BYTES);
    expect(bytes(compact.data)).toBeLessThanOrEqual(bytes(full.data) * COMPACT_MAX_SHARE);
  });
});

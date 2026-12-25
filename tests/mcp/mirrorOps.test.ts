import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PROPOSAL_MIRRORS_FORMAT_VERSION,
  applySpecialization,
  serialize,
  specFiles,
  type Spec,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import { acceptAllAndApply, ok, propose, readProposal } from './proposalSupport';
import { connect, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// Mirror containers (stage #5513 MI4, decision 12): `add_container` accepts `mirrorOf`, a mirror takes nothing
// else of its content and follows its original, and deleting an original proposes the removal of its mirrors.

const SPEC: Spec = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: 'ds',
  name: 'Design System',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#D32F2F',
      annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
    },
  ],
  containerClasses: [
    { id: 'platform', name: 'Platform', classes: [{ id: 'android', name: 'Android' }] },
  ],
};

let root: string;
let mcp: Connection;
let counter = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-mirrors-'));
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

function newProject(): { name: string; dir: string } {
  const name = `mirrors-${++counter}`;
  const dir = join(root, 'projetos', name);
  const p = applySpecialization(
    projectWithLayer({
      name,
      now: NOW,
      firstLayer: { id: 'l1', name: 'Layer 1', color: '#D32F2F' },
      firstPage: { id: 'pg1', name: 'Page 1' },
    }),
    SPEC,
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  for (const [file, content] of specFiles(p)) {
    mkdirSync(join(dir, 'specs'), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  return { name, dir };
}

async function apply(name: string, dir: string, operations: unknown[]) {
  const proposed = await propose(mcp, name, operations);
  if (!proposed.proposal) throw new Error(JSON.stringify(proposed.errors));
  const proposal = readProposal(dir, proposed.proposal.id);
  return { proposed, proposal, saved: acceptAllAndApply(dir, proposed.proposal.id) };
}

const box = (as: string, extra: object = {}) => ({
  op: 'add_container',
  as,
  name: as.slice(1),
  width: 390,
  height: 800,
  background: '#FFFFFF',
  ...extra,
});

interface Created {
  created: { kind: string; alias?: string; ref?: string }[];
}

const refOf = (proposed: Created, alias: string): string =>
  proposed.created.find((c) => c.alias === alias)!.ref!;

interface Failures {
  valid: boolean;
  errors: { code: string; message: string }[];
  summary: string[];
}

async function plan(name: string, operations: unknown[]): Promise<Failures> {
  return ok(await mcp.call<Failures>('plan_changes', { project: name, operations }));
}

/** A project with the container `A` and, when asked, its mirror `M`. */
async function setup(mirrored: boolean) {
  const { name, dir } = newProject();
  const made = await apply(name, dir, [
    box('$a', { density: 2, direction: 'rtl' }),
    ...(mirrored ? [{ op: 'add_container', as: '$m', mirrorOf: '$a' }] : []),
  ]);
  return {
    name,
    dir,
    a: refOf(made.proposed, '$a'),
    m: mirrored ? refOf(made.proposed, '$m') : '',
    saved: made.saved,
  };
}

describe('add_container with mirrorOf', () => {
  it('gives a mirror at the right of the original, with its settings and no content', async () => {
    const { name, dir, a } = await setup(false);
    const { proposal, saved, proposed } = await apply(name, dir, [
      { op: 'add_container', as: '$m', mirrorOf: a, name: 'Twin' },
    ]);
    expect(proposal.formatVersion).toBe(PROPOSAL_MIRRORS_FORMAT_VERSION);
    expect(proposed.summary.join('\n')).toContain('mirror');
    const [original, mirror] = saved.containers;
    expect(mirror).toMatchObject({
      mirrorOf: original!.id,
      name: 'Twin',
      file: null,
      background: null,
      width: 390,
      height: 800,
      density: 2,
      direction: 'rtl',
    });
    expect(mirror!.placement.x).toBeGreaterThan(
      original!.placement.x + original!.width * original!.placement.scale,
    );
  });

  it('a mirror reference resolves to its original', async () => {
    const { name, dir, m } = await setup(true);
    const { saved } = await apply(name, dir, [{ op: 'add_container', mirrorOf: m }]);
    const [original, , second] = saved.containers;
    expect(second!.mirrorOf).toBe(original!.id);
  });

  it('honors `beside`, `page` and `center`', async () => {
    const { name, dir, a } = await setup(false);
    const { saved } = await apply(name, dir, [
      { op: 'add_page', as: '$p', name: 'Two' },
      box('$b', { page: '$p' }),
      { op: 'add_container', as: '$m1', mirrorOf: a, beside: '$b' },
      { op: 'add_container', as: '$m2', mirrorOf: a, center: { x: 9000, y: 9000 } },
      { op: 'add_container', as: '$m3', mirrorOf: a, page: '$p' },
    ]);
    const [, b, m1, m2, m3] = saved.containers;
    expect(m1!.pageId).toBe(b!.pageId);
    expect(m1!.placement.y).toBe(b!.placement.y);
    expect(m1!.placement.scale).toBe(b!.placement.scale);
    expect(m2!.placement.x + (390 * m2!.placement.scale) / 2).toBeCloseTo(9000, 0);
    expect(m3!.pageId).toBe(b!.pageId);
  });

  it('refuses the content and settings of its own', async () => {
    const { name, a } = await setup(false);
    const extras: Record<string, unknown>[] = [
      { file: 'x.png' },
      { base64: 'AAAA' },
      { background: '#000000' },
      { width: 10 },
      { height: 10 },
      { drawingMode: { theme: 'dark' } },
      { density: 3 },
      { direction: 'ltr' },
      { classes: { platform: 'android' } },
      { variantOf: a },
    ];
    for (const extra of extras) {
      const result = await plan(name, [{ op: 'add_container', mirrorOf: a, ...extra }]);
      expect(result.valid, JSON.stringify(extra)).toBe(false);
      expect(result.errors[0], JSON.stringify(extra)).toMatchObject({
        code: 'invalid-arguments',
      });
    }
  });
});

describe('a mirror', () => {
  it('update_container with mirrorOf is invalid-arguments', async () => {
    const { name, a, m } = await setup(true);
    const result = await plan(name, [
      { op: 'update_container', container: m, mirrorOf: a },
    ]);
    expect(result.errors[0]).toMatchObject({ code: 'invalid-arguments' });
  });

  it('refuses a setting that follows the original', async () => {
    const { name, m } = await setup(true);
    const settings: Record<string, unknown>[] = [
      { density: 3 },
      { direction: 'ltr' },
      { drawingMode: { theme: 'dark' } },
      { classes: { platform: 'android' } },
      { background: '#000000' },
      { width: 10 },
    ];
    for (const setting of settings) {
      const result = await plan(name, [
        { op: 'update_container', container: m, ...setting },
      ]);
      expect(result.errors[0], JSON.stringify(setting)).toMatchObject({
        code: 'mirror-follows-original',
      });
    }
  });

  it('is removed with its original in the proposal', async () => {
    const { name, dir, a } = await setup(true);
    const { proposed, proposal, saved } = await apply(name, dir, [
      { op: 'delete_container', container: a },
    ]);
    expect(proposed.summary.join('\n')).toContain('1 mirror');
    expect(proposal.changes.filter((c) => c.kind === 'remove')).toHaveLength(2);
    expect(saved.containers).toEqual([]);
  });

  it('does not count a mirror that exists only in an open proposal', async () => {
    const { name, a } = await setup(true);
    const open = await propose(mcp, name, [{ op: 'add_container', mirrorOf: a }]);
    expect(open.proposal).toBeDefined();
    const result = await plan(name, [{ op: 'delete_container', container: a }]);
    expect(result.summary.join('\n')).toContain('1 mirror(s) with 0 marking(s)');
  });

  it('names the mirrors of other pages that go with a discarded page', async () => {
    const { name, dir, a, saved } = await setup(false);
    const first = saved.pages[0]!.id;
    await apply(name, dir, [
      { op: 'add_page', name: 'Two', as: '$p' },
      { op: 'add_container', mirrorOf: a, page: '$p' },
    ]);
    const result = await plan(name, [{ op: 'delete_page', page: first, discard: true }]);
    expect(result.summary.join('\n')).toContain('1 mirror(s) with 0 marking(s)');
  });
});

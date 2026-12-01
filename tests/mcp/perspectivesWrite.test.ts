import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  addLayer,
  buildPerspective,
  createMarking,
  serialize,
  setImageLocked,
  setMarkingLocked,
  type Project,
} from '../../src/model';
import { PROPOSAL_PERSPECTIVES_FORMAT_VERSION } from '../../src/model/proposal';
import { NOW } from '../model/fixtures';
import {
  acceptAllAndApply,
  errorOf,
  ok,
  propose,
  readProject,
  readProposal,
} from './proposalSupport';
import { codeOf, connect, uuidFor, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// The six perspective operations of the batch (stage #2802, PP3, decision 8): `add_perspective`,
// `rename_perspective`, `delete_perspective`, `send_to_perspective`, `remove_from_perspective` and
// `move_in_perspective`, over the project's "For everyone" perspectives. The effect of a batch is read
// back with `get_perspective` and its preview arguments (decision 9).

const id = (name: string) => uuidFor(name, 'pw:');
const bg = { width: 300, height: 200, background: '#FFFFFF' };
const rect = { x: 10, y: 10, width: 40, height: 30 };

interface OpError {
  index: number;
  op: string;
  code: string;
  message: string;
  perspectives?: { id: string; name: string }[];
}
interface Plan {
  valid: boolean;
  errors?: OpError[];
  summary?: string[];
  changes: Record<string, { created: number; updated: number; deleted: number }>;
  created?: { op: number; alias?: string; kind: string; id?: string; name?: string }[];
}
interface Root {
  ref: string;
  kind: 'container' | 'marking';
  name: string | null;
  x: number;
  y: number;
  alias?: string;
  provisional?: boolean;
}
interface Detail {
  id: string;
  name: string;
  roots: Root[];
}

let base: string;
let mcp: Connection;
let counter = 0;

const HOME = id('Home');
const DETAIL = id('Detail');
const LOCKED = id('Locked');
const NOTE = id('Note');
const LOCKED_NOTE = id('LockedNote');
const INNER = id('Inner');
const MOBILE = id('Mobile');
const WEB = id('Web');

const ref = (kind: 'i' | 'm', uuid: string) => `mapping://pw/${kind}/${codeOf(uuid)}`;

/** Three containers (one locked), two canvas markings (one locked), a marking inside Home and two perspectives. */
function sample(): Project {
  let p = projectWithLayer({
    name: 'pw',
    now: NOW,
    firstLayer: { id: id('L1'), name: 'Layer 1', color: '#D32F2F' },
  });
  p = addLayer(p, { id: id('L2'), name: 'Data', color: '#1976D2' });
  p = addBackgroundContainer(p, { id: HOME, name: 'Home', ...bg });
  p = addBackgroundContainer(p, { id: DETAIL, name: 'Detail', ...bg });
  p = addBackgroundContainer(p, { id: LOCKED, name: 'Locked screen', ...bg });
  p = setImageLocked(p, LOCKED, true);
  p = createMarking(p, { id: INNER, containerId: HOME, rect, name: 'Inner' });
  p = createMarking(p, {
    id: NOTE,
    containerId: null,
    rect: { x: 5000, y: 0, width: 80, height: 40 },
    name: 'Canvas note',
  });
  p = createMarking(p, {
    id: LOCKED_NOTE,
    containerId: null,
    rect: { x: 5200, y: 0, width: 80, height: 40 },
    name: 'Locked note',
  });
  p = setMarkingLocked(p, LOCKED_NOTE, true);
  const mobile = buildPerspective(p, {
    id: MOBILE,
    name: 'Mobile',
    startFrom: 'empty',
  });
  const web = buildPerspective(p, { id: WEB, name: 'Web', startFrom: 'empty' });
  return {
    ...p,
    perspectives: [
      {
        ...mobile,
        hiddenLayers: [id('L2')],
        items: [
          { root: HOME, x: 100, y: 100 },
          { root: NOTE, x: 5000, y: 0 },
          { root: LOCKED, x: 700, y: 50 },
          { root: LOCKED_NOTE, x: 5200, y: 0 },
        ],
      },
      { ...web, items: [{ root: DETAIL, x: 40, y: 40 }] },
    ],
  };
}

/** A project folder of its own (the tests that write a proposal change it). */
function fresh(source: Project = sample()): string {
  const name = `pw${++counter}`;
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(source));
  return name;
}

const dirOf = (name: string) => join(base, name);
let shared: string;

const plan = async (operations: unknown[], project = shared) =>
  ok(await mcp.call<Plan>('plan_changes', { project, operations }));
const codes = (result: Plan) => (result.errors ?? []).map((e) => e.code);

/** The perspective as the batch would leave it. */
const preview = async (
  perspective: string,
  operations: unknown[],
  project = shared,
): Promise<Detail> =>
  ok(
    await mcp.call<Detail>('get_perspective', {
      project,
      id: perspective,
      operations,
    }),
  );
const at = (detail: Detail, uuid: string, kind: 'i' | 'm') =>
  detail.roots.find((r) => r.ref === ref(kind, uuid));

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-perspectives-write-'));
  shared = 'pw';
  mkdirSync(join(base, shared), { recursive: true });
  writeFileSync(join(base, shared, 'mapping.json'), serialize(sample()));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('add_perspective', () => {
  it('starts empty by default and by `start: "empty"`', async () => {
    for (const start of [undefined, 'empty']) {
      const detail = await preview('$new', [
        {
          op: 'add_perspective',
          as: '$new',
          name: 'Tablet',
          ...(start ? { start } : {}),
        },
      ]);
      expect(detail.name).toBe('Tablet');
      expect(detail.roots).toEqual([]);
    }
  });

  it('`start: "main"` takes every root at its position in Full', async () => {
    const detail = await preview('$new', [
      { op: 'add_perspective', as: '$new', name: 'Everything', start: 'main' },
    ]);
    const roots = detail.roots.map((r) => r.ref).sort();
    expect(roots).toEqual(
      [
        ref('i', HOME),
        ref('i', DETAIL),
        ref('i', LOCKED),
        ref('m', NOTE),
        ref('m', LOCKED_NOTE),
      ].sort(),
    );
  });

  it('a perspective `start` copies the roots and positions, never the hidden layers', async () => {
    const operations = [
      { op: 'add_perspective', as: '$copy', name: 'Mobile copy', start: 'Mobile' },
    ];
    const detail = await preview('$copy', operations);
    expect(detail.roots.map((r) => [r.ref, r.x, r.y])).toEqual([
      [ref('i', HOME), 100, 100],
      [ref('m', NOTE), 5000, 0],
      [ref('i', LOCKED), 700, 50],
      [ref('m', LOCKED_NOTE), 5200, 0],
    ]);
    const found = ok(
      await mcp.call<{ hiddenLayers: unknown[] }>('get_perspective', {
        project: shared,
        id: '$copy',
        operations,
      }),
    );
    expect(found.hiddenLayers).toEqual([]);
  });

  it('`start` accepts the id and the alias of another perspective', async () => {
    const detail = await preview('$b', [
      { op: 'add_perspective', as: '$a', name: 'A', start: WEB },
      { op: 'add_perspective', as: '$b', name: 'B', start: '$a' },
    ]);
    expect(detail.roots.map((r) => r.ref)).toEqual([ref('i', DETAIL)]);
  });

  it('fails with perspective-name-empty and perspective-name-taken', async () => {
    const empty = await plan([{ op: 'add_perspective', name: '   ' }]);
    expect(codes(empty)).toEqual(['perspective-name-empty']);
    const taken = await plan([{ op: 'add_perspective', name: 'mobile' }]);
    expect(codes(taken)).toEqual(['perspective-name-taken']);
    const twice = await plan([
      { op: 'add_perspective', name: 'Tablet' },
      { op: 'add_perspective', name: 'tablet' },
    ]);
    expect(codes(twice)).toEqual(['perspective-name-taken']);
  });

  it('an unknown `start` fails with perspective-not-found and the list', async () => {
    const result = await plan([
      { op: 'add_perspective', name: 'Tablet', start: 'Nowhere' },
    ]);
    expect(codes(result)).toEqual(['perspective-not-found']);
    expect(result.errors?.[0]?.perspectives).toEqual([
      { id: MOBILE, name: 'Mobile' },
      { id: WEB, name: 'Web' },
    ]);
  });

  it('is reported in `created` with the alias', async () => {
    const result = await plan([{ op: 'add_perspective', as: '$t', name: 'Tablet' }]);
    expect(result.valid).toBe(true);
    expect(result.created).toEqual([
      expect.objectContaining({
        op: 0,
        alias: '$t',
        kind: 'perspective',
        name: 'Tablet',
      }),
    ]);
  });
});

describe('perspective-not-found', () => {
  it('names the perspectives in a batch operation', async () => {
    const result = await plan([
      { op: 'rename_perspective', perspective: 'Nowhere', name: 'X' },
    ]);
    expect(codes(result)).toEqual(['perspective-not-found']);
    expect(result.errors?.[0]?.perspectives).toEqual([
      { id: MOBILE, name: 'Mobile' },
      { id: WEB, name: 'Web' },
    ]);
  });

  it('is the answer of get_perspective too', async () => {
    const error = errorOf(
      await mcp.call('get_perspective', { project: shared, id: 'Nowhere' }),
    );
    expect(error.code).toBe('perspective-not-found');
    expect(error.perspectives).toEqual([
      { id: MOBILE, name: 'Mobile' },
      { id: WEB, name: 'Web' },
    ]);
  });

  it('an alias that is not a perspective is wrong-kind, an unknown one unknown-alias', async () => {
    const wrong = await plan([
      { op: 'add_page', as: '$p', name: 'Other' },
      { op: 'rename_perspective', perspective: '$p', name: 'X' },
    ]);
    expect(codes(wrong)).toEqual(['wrong-kind']);
    const unknown = await plan([
      { op: 'rename_perspective', perspective: '$nope', name: 'X' },
    ]);
    expect(codes(unknown)).toEqual(['unknown-alias']);
  });
});

describe('rename_perspective and delete_perspective', () => {
  it('rename takes the id, the name (case-insensitive) or the alias', async () => {
    for (const perspective of [MOBILE, 'mobile']) {
      const detail = await preview(MOBILE, [
        { op: 'rename_perspective', perspective, name: '  Phone ' },
      ]);
      expect(detail.name).toBe('Phone');
    }
    const detail = await preview('$n', [
      { op: 'add_perspective', as: '$n', name: 'Tablet' },
      { op: 'rename_perspective', perspective: '$n', name: 'Slate' },
    ]);
    expect(detail.name).toBe('Slate');
  });

  it('rename fails with perspective-name-taken and perspective-name-empty; its own name is fine', async () => {
    expect(
      codes(
        await plan([{ op: 'rename_perspective', perspective: 'Mobile', name: 'web' }]),
      ),
    ).toEqual(['perspective-name-taken']);
    expect(
      codes(await plan([{ op: 'rename_perspective', perspective: 'Mobile', name: ' ' }])),
    ).toEqual(['perspective-name-empty']);
    expect(
      (await plan([{ op: 'rename_perspective', perspective: 'Mobile', name: 'MOBILE' }]))
        .valid,
    ).toBe(true);
  });

  it('delete removes it: it can no longer be cited', async () => {
    const result = await plan([
      { op: 'delete_perspective', perspective: 'Web' },
      { op: 'rename_perspective', perspective: 'Web', name: 'X' },
    ]);
    expect(codes(result)).toEqual(['perspective-not-found']);
    expect(result.errors?.[0]?.perspectives).toEqual([{ id: MOBILE, name: 'Mobile' }]);
  });
});

describe('send_to_perspective', () => {
  it('sends a root created earlier in the batch (by alias) and an existing one', async () => {
    const detail = await preview('Web', [
      { op: 'add_container', as: '$screen', name: 'New screen', ...bg },
      { op: 'send_to_perspective', perspective: 'Web', roots: ['$screen', HOME] },
    ]);
    const created = detail.roots.find((r) => r.alias === '$screen');
    expect(created).toMatchObject({
      kind: 'container',
      provisional: true,
      name: 'New screen',
    });
    expect(at(detail, HOME, 'i')).toBeDefined();
    expect(detail.roots).toHaveLength(3);
  });

  it('a root that is already there stays where it is', async () => {
    const detail = await preview('Mobile', [
      { op: 'send_to_perspective', perspective: 'Mobile', roots: [HOME] },
    ]);
    expect(at(detail, HOME, 'i')).toMatchObject({ x: 100, y: 100 });
    expect(detail.roots).toHaveLength(4);
  });

  it('a marking inside a container is not a root: not-root', async () => {
    const result = await plan([
      { op: 'send_to_perspective', perspective: 'Web', roots: [INNER] },
    ]);
    expect(codes(result)).toEqual(['not-root']);
  });

  it('an arrow is not a root either', async () => {
    const result = await plan([
      { op: 'create_arrow', as: '$arrow', from: NOTE, to: LOCKED_NOTE },
      { op: 'send_to_perspective', perspective: 'Web', roots: ['$arrow'] },
    ]);
    expect(codes(result)).toEqual(['not-root']);
  });

  it('a created root without send_to_perspective enters no perspective', async () => {
    const operations = [
      { op: 'add_container', as: '$screen', name: 'New screen', ...bg },
    ];
    for (const perspective of ['Mobile', 'Web']) {
      const detail = await preview(perspective, operations);
      expect(detail.roots.find((r) => r.alias === '$screen')).toBeUndefined();
    }
  });
});

describe('remove_from_perspective', () => {
  it('removes the root and nothing of the project', async () => {
    const detail = await preview('Mobile', [
      { op: 'remove_from_perspective', perspective: 'Mobile', roots: [HOME] },
    ]);
    expect(at(detail, HOME, 'i')).toBeUndefined();
    expect(detail.roots).toHaveLength(3);
  });

  it('a root the perspective does not have fails with root-not-in-perspective', async () => {
    const result = await plan([
      { op: 'remove_from_perspective', perspective: 'Web', roots: [HOME] },
    ]);
    expect(codes(result)).toEqual(['root-not-in-perspective']);
    expect(result.errors?.[0]?.message).toContain('Web');
  });
});

describe('move_in_perspective', () => {
  it('sets the absolute top-left position', async () => {
    const detail = await preview('Mobile', [
      { op: 'move_in_perspective', perspective: 'Mobile', root: HOME, x: 321, y: -45.5 },
    ]);
    expect(at(detail, HOME, 'i')).toMatchObject({ x: 321, y: -45.5 });
    expect(at(detail, NOTE, 'm')).toMatchObject({ x: 5000, y: 0 });
  });

  it('a marking root only takes whole numbers: rect-not-integer', async () => {
    const result = await plan([
      { op: 'move_in_perspective', perspective: 'Mobile', root: NOTE, x: 10.5, y: 3 },
    ]);
    expect(codes(result)).toEqual(['rect-not-integer']);
    const whole = await plan([
      { op: 'move_in_perspective', perspective: 'Mobile', root: NOTE, x: 10, y: 3 },
    ]);
    expect(whole.valid).toBe(true);
  });

  it('a locked root cannot be moved: locked', async () => {
    for (const root of [ref('i', LOCKED), ref('m', LOCKED_NOTE)]) {
      const result = await plan([
        { op: 'move_in_perspective', perspective: 'Mobile', root, x: 1, y: 1 },
      ]);
      expect(codes(result)).toEqual(['locked']);
    }
  });

  it('a root the perspective does not have fails with root-not-in-perspective', async () => {
    const result = await plan([
      { op: 'move_in_perspective', perspective: 'Web', root: HOME, x: 1, y: 1 },
    ]);
    expect(codes(result)).toEqual(['root-not-in-perspective']);
  });

  it('a root sent earlier in the batch can be moved', async () => {
    const detail = await preview('Web', [
      { op: 'send_to_perspective', perspective: 'Web', roots: [HOME] },
      { op: 'move_in_perspective', perspective: 'Web', root: HOME, x: 900, y: 800 },
    ]);
    expect(at(detail, HOME, 'i')).toMatchObject({ x: 900, y: 800 });
  });
});

describe('plan_changes counts', () => {
  it('counts a created, a renamed and a deleted perspective', async () => {
    const result = await plan([
      { op: 'add_perspective', name: 'Tablet' },
      { op: 'rename_perspective', perspective: 'Mobile', name: 'Phone' },
      { op: 'delete_perspective', perspective: 'Web' },
    ]);
    expect(result.changes.perspectives).toEqual({ created: 1, updated: 1, deleted: 1 });
  });

  it('a root sent counts as an update of its perspective', async () => {
    const result = await plan([
      { op: 'send_to_perspective', perspective: 'Web', roots: [HOME] },
    ]);
    expect(result.changes.perspectives).toEqual({ created: 0, updated: 1, deleted: 0 });
  });

  it('a perspective that only lost a root the batch deleted is not counted', async () => {
    const result = await plan([{ op: 'delete_container', container: HOME }]);
    expect(result.valid).toBe(true);
    expect(result.changes.perspectives).toEqual({ created: 0, updated: 0, deleted: 0 });
  });
});

describe('proposals', () => {
  it('writes the new formatVersion only when a perspective change exists', async () => {
    const project = fresh();
    const without = await propose(mcp, project, [
      { op: 'add_container', name: 'Plain', ...bg },
    ]);
    expect(readProposal(dirOf(project), without.proposal.id).formatVersion).toBeLessThan(
      PROPOSAL_PERSPECTIVES_FORMAT_VERSION,
    );
    const withOne = await propose(mcp, project, [
      { op: 'add_perspective', name: 'Tablet' },
    ]);
    expect(readProposal(dirOf(project), withOne.proposal.id).formatVersion).toBe(
      PROPOSAL_PERSPECTIVES_FORMAT_VERSION,
    );
  });

  it('applying the accepted proposal creates, fills and moves the perspective', async () => {
    const project = fresh();
    const proposed = await propose(mcp, project, [
      { op: 'add_container', as: '$screen', name: 'New screen', ...bg },
      { op: 'add_perspective', as: '$t', name: 'Tablet' },
      { op: 'send_to_perspective', perspective: '$t', roots: ['$screen', HOME] },
      { op: 'move_in_perspective', perspective: '$t', root: HOME, x: 50, y: 60 },
      { op: 'rename_perspective', perspective: 'Web', name: 'Desktop' },
      { op: 'remove_from_perspective', perspective: 'Mobile', roots: [NOTE] },
    ]);
    expect(proposed.changes.perspectives).toEqual({ created: 1, updated: 2, deleted: 0 });
    const applied = acceptAllAndApply(dirOf(project), proposed.proposal.id);
    const onDisk = readProject(dirOf(project));
    expect(onDisk).toEqual(
      expect.objectContaining({ perspectives: applied.perspectives }),
    );
    const tablet = onDisk.perspectives.find((x) => x.name === 'Tablet')!;
    expect(tablet.items).toHaveLength(2);
    expect(tablet.items.find((i) => i.root === HOME)).toMatchObject({ x: 50, y: 60 });
    expect(onDisk.perspectives.find((x) => x.id === WEB)!.name).toBe('Desktop');
    expect(
      onDisk.perspectives
        .find((x) => x.id === MOBILE)!
        .items.some((i) => i.root === NOTE),
    ).toBe(false);
  });

  it('revise_proposal can add and drop perspective changes', async () => {
    const project = fresh();
    const proposed = await propose(mcp, project, [
      { op: 'add_perspective', as: '$t', name: 'Tablet' },
    ]);
    const perspectiveChanges = () =>
      readProposal(dirOf(project), proposed.proposal.id).changes.filter(
        (c) => c.entity === 'perspective',
      );
    expect(perspectiveChanges()).toHaveLength(1);
    ok(
      await mcp.call('revise_proposal', {
        project,
        ref: proposed.proposal.ref,
        operations: [{ op: 'send_to_perspective', perspective: 'Tablet', roots: [HOME] }],
      }),
    );
    expect(perspectiveChanges()).toHaveLength(2);
    ok(
      await mcp.call('revise_proposal', {
        project,
        ref: proposed.proposal.ref,
        operations: [{ op: 'delete_perspective', perspective: 'Tablet' }],
      }),
    );
    expect(perspectiveChanges()).toHaveLength(0);
  });
});

describe('get_proposal names the perspective of each change', () => {
  interface Row {
    entity: string;
    kind: string;
    field?: string;
    target: string;
    perspective?: { id: string; name: string };
    ref?: string;
    to?: unknown;
  }

  it('brings `perspective` on each perspective change and the root `ref` on an `items` one', async () => {
    const project = fresh();
    const proposed = await propose(mcp, project, [
      { op: 'add_perspective', as: '$t', name: 'Tablet' },
      { op: 'send_to_perspective', perspective: '$t', roots: [HOME] },
      { op: 'rename_perspective', perspective: 'Web', name: 'Desktop' },
      { op: 'move_in_perspective', perspective: 'Mobile', root: HOME, x: 7, y: 8 },
    ]);
    const got = ok(
      await mcp.call<{ changes: Row[] }>('get_proposal', { ref: proposed.proposal.ref }),
    );
    const rows = got.changes.filter((c) => c.entity === 'perspective');
    const created = rows.find((c) => c.kind === 'create')!;
    expect(created.perspective).toEqual({ id: expect.any(String), name: 'Tablet' });
    expect(created.target).toBe('perspective "Tablet"');
    expect(created.ref).toBeUndefined();
    const sent = rows.find(
      (c) => c.field?.startsWith('items.') && c.perspective?.name === 'Tablet',
    )!;
    expect(sent.ref).toBe(`mapping://${project}/i/${codeOf(HOME)}`);
    expect(sent.perspective?.id).toBe(created.perspective?.id);
    // A rename shows the name the proposal gives.
    const renamed = rows.find((c) => c.field === 'name')!;
    expect(renamed.perspective).toEqual({ id: WEB, name: 'Desktop' });
    // A move of a root of an existing perspective: the current name.
    const moved = rows.find((c) => c.perspective?.id === MOBILE)!;
    expect(moved.perspective).toEqual({ id: MOBILE, name: 'Mobile' });
    expect(moved.ref).toBe(`mapping://${project}/i/${codeOf(HOME)}`);
  });

  it('a change that is not about a perspective has neither', async () => {
    const project = fresh();
    const proposed = await propose(mcp, project, [
      { op: 'add_container', name: 'Plain', ...bg },
    ]);
    const got = ok(
      await mcp.call<{ changes: Row[] }>('get_proposal', { ref: proposed.proposal.ref }),
    );
    for (const row of got.changes) {
      expect(row.perspective).toBeUndefined();
    }
  });
});

describe('get_perspective over a proposal', () => {
  it('previews the open proposal and a batch over it, with the created perspective by alias', async () => {
    const project = fresh();
    const proposed = await propose(mcp, project, [
      { op: 'add_perspective', name: 'Tablet' },
      { op: 'send_to_perspective', perspective: 'Tablet', roots: [HOME] },
    ]);
    const alone = ok(
      await mcp.call<Detail & { preview: { proposal: string } }>('get_perspective', {
        project,
        id: 'Tablet',
        proposal: proposed.proposal.ref,
      }),
    );
    expect(alone.roots.map((r) => r.ref)).toEqual([
      `mapping://${project}/i/${codeOf(HOME)}`,
    ]);
    expect(alone.preview.proposal).toBe(proposed.proposal.ref);
    const over = ok(
      await mcp.call<Detail>('get_perspective', {
        project,
        id: '$mobile',
        proposal: proposed.proposal.ref,
        operations: [
          { op: 'add_perspective', as: '$mobile', name: 'Phone', start: 'Tablet' },
          { op: 'add_container', as: '$screen', name: 'New', ...bg },
          { op: 'send_to_perspective', perspective: '$mobile', roots: ['$screen'] },
        ],
      }),
    );
    expect(over).toMatchObject({ name: 'Phone', alias: '$mobile', provisional: true });
    expect(over.roots).toHaveLength(2);
    expect(over.roots.find((r) => r.alias === '$screen')).toMatchObject({
      provisional: true,
    });
    expect(over.roots.find((r) => r.alias === undefined)?.provisional).toBeUndefined();
  });

  it('an invalid batch is invalid-batch; an unknown alias unknown-alias', async () => {
    const invalid = errorOf(
      await mcp.call('get_perspective', {
        project: shared,
        id: 'Mobile',
        operations: [{ op: 'delete_perspective', perspective: 'Nowhere' }],
      }),
    );
    expect(invalid.code).toBe('invalid-batch');
    const unknown = errorOf(
      await mcp.call('get_perspective', {
        project: shared,
        id: '$nope',
        operations: [{ op: 'add_perspective', name: 'Tablet' }],
      }),
    );
    expect(unknown.code).toBe('unknown-alias');
  });
});

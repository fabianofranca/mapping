import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createIconPack,
  serialize,
  serializeIconPack,
  type Project,
} from '../../src/model';
import { parseIconsText, type IconSet } from '../../src/model/components/icons';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { ok, propose as proposeWith, readProject, readProposal } from './proposalSupport';
import { connect, type Connection } from './workspace';

// TS6 (#4147, decision 26): `create_icon_pack`, `update_icon_pack` and `delete_icon_pack` in the batch. A pack is
// named by its id (or, for the update and delete, its name); `svg` is converted like `import_icons` and `file` is a
// ready `mapping-icons` file, both read from the roots or a scratch folder. Everything goes through a proposal, and
// a created pack's file waits in `proposals/<id>/icons/<pack>.json`.

const FIXTURES = 'tests/fixtures/svg-icons';
const square = { paths: [{ d: 'M0 0h24v24H0z' }] };
const brandSet = {
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: { home: square, star: square },
} as unknown as IconSet;

interface OpError {
  index: number;
  op: string;
  code: string;
  message: string;
}
interface Plan {
  valid: boolean;
  errors?: OpError[];
  summary?: string[];
  changes: Record<string, { created: number; updated: number; deleted: number }>;
  created?: { op: number; alias?: string; kind: string; id?: string }[];
  warnings?: { code: string; message: string }[];
}

let base: string;
let root: string;
let scratch: string;
let mcp: Connection;
let counter = 0;

/** A project folder of its own, with `existing` packs (files written under `icons/`). */
function fresh(existing: Record<string, string> = {}): string {
  const name = `ip${++counter}`;
  const dir = join(root, name);
  mkdirSync(join(dir, 'icons'), { recursive: true });
  let p: Project = projectWithLayer({
    name,
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'L',
      color: '#D32F2F',
    },
  });
  for (const [id, packName] of Object.entries(existing)) {
    p = createIconPack(p, { id, name: packName, icons: brandSet });
    writeFileSync(join(dir, 'icons', `${id}.json`), serializeIconPack(brandSet));
  }
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  return name;
}

const dirOf = (name: string) => join(root, name);
const propose = (project: string, operations: unknown[]) =>
  proposeWith(mcp, project, operations);
const plan = async (project: string, operations: unknown[]) =>
  ok(await mcp.call<Plan>('plan_changes', { project, operations }));
const codes = (result: Plan) => (result.errors ?? []).map((e) => e.code);
const packFile = (project: string, proposalId: string, pack: string) =>
  join(dirOf(project), 'proposals', proposalId, 'icons', `${pack}.json`);
const iconNames = (path: string): string[] => {
  const parsed = parseIconsText(readFileSync(path, 'utf8'));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return Object.keys(parsed.set.icons).sort();
};

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-icon-pack-ops-'));
  root = join(base, 'root');
  scratch = join(base, 'scratch');
  mkdirSync(join(root, 'svgs'), { recursive: true });
  mkdirSync(join(scratch, 'svgs'), { recursive: true });
  mkdirSync(join(root, 'sets'), { recursive: true });
  for (const file of ['icon-flag.svg', 'icon-stroked.svg'])
    cpSync(join(FIXTURES, file), join(root, 'svgs', file));
  cpSync(join(FIXTURES, 'icon-shapes.svg'), join(scratch, 'svgs', 'icon-shapes.svg'));
  cpSync(join(FIXTURES, 'icon-flag.svg'), join(root, 'one.svg'));
  writeFileSync(join(root, 'sets/brand.json'), serializeIconPack(brandSet));
  writeFileSync(join(scratch, 'brand.json'), serializeIconPack(brandSet));
  writeFileSync(join(root, 'sets/bad.json'), '{"format":"mapping-icons","icons":{}}');
  writeFileSync(join(root, 'sets/not-json.json'), '{');
  writeFileSync(join(root, 'bad.svg'), '<svg><script/></svg>');
  mcp = await connect([root], { args: ['--scratch', scratch] });
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('create_icon_pack', () => {
  it('converts a folder of SVG files and reports the pack as created', async () => {
    const project = fresh();
    const result = await plan(project, [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand', svg: 'svgs' },
    ]);
    expect(result.valid).toBe(true);
    expect(result.created?.[0]).toMatchObject({ kind: 'iconPack', id: 'brand' });
    expect(result.changes.iconPacks).toMatchObject({ created: 1 });
  });

  it('reads one .svg file, a scratch folder and a ready file from the roots or the scratch folder', async () => {
    const project = fresh();
    const result = await plan(project, [
      { op: 'create_icon_pack', id: 'one', name: 'One', svg: 'one.svg' },
      { op: 'create_icon_pack', id: 'scr', name: 'Scr', svg: 'svgs/icon-shapes.svg' },
      {
        op: 'create_icon_pack',
        id: 'fromroot',
        name: 'FromRoot',
        file: 'sets/brand.json',
      },
      {
        op: 'create_icon_pack',
        id: 'fromscratch',
        name: 'FromScratch',
        file: 'brand.json',
      },
    ]);
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('merges svg and file: the svg icon wins on a name clash', async () => {
    const dir = join(root, 'merge');
    mkdirSync(dir, { recursive: true });
    const clash = {
      ...brandSet,
      icons: { 'icon-flag': square, home: square },
    } as unknown as IconSet;
    writeFileSync(join(dir, 'clash.json'), serializeIconPack(clash));
    const project = fresh();
    const proposed = await propose(project, [
      {
        op: 'create_icon_pack',
        id: 'both',
        name: 'Both',
        svg: 'svgs/icon-flag.svg',
        file: 'merge/clash.json',
      },
    ]);
    const file = packFile(project, proposed.proposal.id, 'both');
    expect(iconNames(file)).toEqual(['home', 'icon-flag']);
    const parsed = parseIconsText(readFileSync(file, 'utf8'));
    if (!parsed.ok) throw new Error('invalid');
    // The svg's icon is not the placeholder square of the file.
    expect(parsed.set.icons['icon-flag']).not.toEqual(square);
  });

  it('needs `svg` or `file`: invalid-arguments', async () => {
    const result = await plan(fresh(), [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand' },
    ]);
    expect(codes(result)).toEqual(['invalid-arguments']);
  });

  it('refuses an id outside [a-z0-9][a-z0-9-]*: invalid-icon-pack', async () => {
    const result = await plan(fresh(), [
      { op: 'create_icon_pack', id: 'Bad_Id', name: 'Brand', svg: 'one.svg' },
    ]);
    expect(codes(result)).toEqual(['invalid-icon-pack']);
  });

  it('refuses an invalid or non-JSON file and an svg with no convertible file: invalid-icon-pack', async () => {
    const result = await plan(fresh(), [
      { op: 'create_icon_pack', id: 'a', name: 'A', file: 'sets/bad.json' },
      { op: 'create_icon_pack', id: 'b', name: 'B', file: 'sets/not-json.json' },
      { op: 'create_icon_pack', id: 'c', name: 'C', svg: 'bad.svg' },
    ]);
    expect(codes(result)).toEqual([
      'invalid-icon-pack',
      'invalid-icon-pack',
      'invalid-icon-pack',
    ]);
  });

  it('refuses paths that are not .svg or not inside the roots', async () => {
    const result = await plan(fresh(), [
      { op: 'create_icon_pack', id: 'a', name: 'A', svg: 'sets/brand.json' },
      { op: 'create_icon_pack', id: 'b', name: 'B', file: '../outside.json' },
    ]);
    expect(codes(result)).toEqual(['invalid-arguments', 'outside-roots']);
  });

  it('duplicate id or name (case-insensitive) is duplicate-icon-pack, against the project and the batch', async () => {
    const project = fresh({ brand: 'Brand' });
    const result = await plan(project, [
      { op: 'create_icon_pack', id: 'brand', name: 'Other', svg: 'one.svg' },
      { op: 'create_icon_pack', id: 'other', name: 'BRAND', svg: 'one.svg' },
      { op: 'create_icon_pack', id: 'x', name: 'X', svg: 'one.svg' },
      { op: 'create_icon_pack', id: 'x', name: 'Y', svg: 'one.svg' },
    ]);
    expect(codes(result)).toEqual([
      'duplicate-icon-pack',
      'duplicate-icon-pack',
      'duplicate-icon-pack',
    ]);
    expect(result.errors?.[0]?.message).toContain('brand');
  });

  it('plan_changes writes nothing', async () => {
    const project = fresh();
    await plan(project, [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand', svg: 'svgs' },
    ]);
    expect(existsSync(join(dirOf(project), 'proposals'))).toBe(false);
  });
});

describe('propose_changes with an icon pack', () => {
  it('writes the proposal and proposals/<id>/icons/<pack>.json as a valid mapping-icons file', async () => {
    const project = fresh();
    const proposed = await propose(project, [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand', svg: 'svgs' },
    ]);
    const file = packFile(project, proposed.proposal.id, 'brand');
    expect(iconNames(file)).toEqual(['icon-flag', 'icon-stroked']);
    expect(proposed.files).toMatchObject({
      iconPacks: [expect.stringContaining('brand')],
    });
    const stored = readProposal(dirOf(project), proposed.proposal.id);
    expect(
      stored.changes.some((c) => c.entity === 'iconPack' && c.kind === 'create'),
    ).toBe(true);
    // The project itself is untouched.
    expect(readProject(dirOf(project)).iconPacks ?? []).toEqual([]);
  });
});

describe('revise_proposal with an icon pack', () => {
  const revise = async (
    project: string,
    ref: string,
    args: Record<string, unknown>,
  ): Promise<void> => {
    ok(await mcp.call('revise_proposal', { project, ref, ...args }));
  };

  it('drops the pack file when the revision drops the change that creates the pack', async () => {
    const project = fresh();
    const proposed = await propose(project, [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand', svg: 'svgs' },
    ]);
    const file = packFile(project, proposed.proposal.id, 'brand');
    expect(existsSync(file)).toBe(true);
    await revise(project, proposed.proposal.ref, {
      drop: stored(project, proposed.proposal.id).map((c) => c.id),
    });
    expect(existsSync(file)).toBe(false);
  });

  it('rewrites the pack file when the revised batch changes the pack', async () => {
    const project = fresh();
    const proposed = await propose(project, [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand', svg: 'svgs/icon-flag.svg' },
    ]);
    const file = packFile(project, proposed.proposal.id, 'brand');
    expect(iconNames(file)).toEqual(['icon-flag']);
    await revise(project, proposed.proposal.ref, {
      operations: [
        { op: 'update_icon_pack', pack: 'brand', svg: 'svgs/icon-stroked.svg' },
      ],
    });
    expect(iconNames(file)).toEqual(['icon-flag', 'icon-stroked']);
  });

  it('writes the file of a pack a revision creates', async () => {
    const project = fresh();
    const proposed = await propose(project, [{ op: 'add_page', name: 'Second' }]);
    await revise(project, proposed.proposal.ref, {
      operations: [
        { op: 'create_icon_pack', id: 'late', name: 'Late', file: 'sets/brand.json' },
      ],
    });
    expect(iconNames(packFile(project, proposed.proposal.id, 'late'))).toEqual([
      'home',
      'star',
    ]);
  });
});

function stored(project: string, id: string) {
  return readProposal(dirOf(project), id).changes;
}

describe('update_icon_pack', () => {
  const brand = { brand: 'Brand' };

  it('renames, found by id or by name (case-insensitive)', async () => {
    const project = fresh(brand);
    const result = await plan(project, [
      { op: 'update_icon_pack', pack: 'brand', name: 'Marca' },
      { op: 'update_icon_pack', pack: 'MARCA', name: 'Marca 2' },
    ]);
    expect(result.errors ?? []).toEqual([]);
    expect(result.changes.iconPacks).toMatchObject({ updated: 1 });
  });

  it('adds and replaces icons from `svg`, and removes icons by name', async () => {
    const project = fresh(brand);
    const proposed = await propose(project, [
      {
        op: 'update_icon_pack',
        pack: 'brand',
        svg: 'svgs/icon-flag.svg',
        remove: ['star'],
      },
    ]);
    const stored = readProposal(dirOf(project), proposed.proposal.id);
    const fields = stored.changes
      .filter((c) => c.entity === 'iconPack')
      .map((c) => `${c.kind}:${c.field}`)
      .sort();
    expect(fields).toEqual(['update:icons.icon-flag', 'update:icons.star']);
  });

  it('refuses an unknown pack: unknown-icon-pack', async () => {
    const project = fresh(brand);
    const result = await plan(project, [
      { op: 'update_icon_pack', pack: 'nope', name: 'X' },
      { op: 'delete_icon_pack', pack: 'nope' },
    ]);
    expect(codes(result)).toEqual(['unknown-icon-pack', 'unknown-icon-pack']);
  });

  it('refuses a name another pack has: duplicate-icon-pack', async () => {
    const project = fresh({ brand: 'Brand', other: 'Other' });
    const result = await plan(project, [
      { op: 'update_icon_pack', pack: 'other', name: 'brand' },
    ]);
    expect(codes(result)).toEqual(['duplicate-icon-pack']);
  });

  it('passes unknown-pack-icon and invalid-icon-pack (it would empty the pack) through', async () => {
    const project = fresh(brand);
    const result = await plan(project, [
      { op: 'update_icon_pack', pack: 'brand', remove: ['missing'] },
      { op: 'update_icon_pack', pack: 'brand', remove: ['home', 'star'] },
    ]);
    expect(codes(result)).toEqual(['unknown-pack-icon', 'invalid-icon-pack']);
  });

  it('with nothing to change: nothing-to-change', async () => {
    const project = fresh(brand);
    const result = await plan(project, [{ op: 'update_icon_pack', pack: 'brand' }]);
    expect(codes(result)).toEqual(['nothing-to-change']);
  });

  it('a pack created earlier in the batch is usable by its id', async () => {
    const result = await plan(fresh(), [
      { op: 'create_icon_pack', id: 'brand', name: 'Brand', svg: 'one.svg' },
      { op: 'update_icon_pack', pack: 'brand', svg: 'svgs/icon-stroked.svg' },
      { op: 'update_icon_pack', pack: 'Brand', name: 'Marca' },
      { op: 'delete_icon_pack', pack: 'brand' },
    ]);
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
  });
});

describe('delete_icon_pack', () => {
  it('deletes the pack by id or name and proposes its removal', async () => {
    const project = fresh({ brand: 'Brand' });
    const proposed = await propose(project, [{ op: 'delete_icon_pack', pack: 'Brand' }]);
    const stored = readProposal(dirOf(project), proposed.proposal.id);
    expect(
      stored.changes.some((c) => c.entity === 'iconPack' && c.kind === 'remove'),
    ).toBe(true);
  });
});

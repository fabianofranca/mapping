import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';
import { encodePng, pixelAt, quadrants } from './images';
import { acceptAllAndApply, errorOf, ok, propose } from './proposalSupport';
import { connect, withFullDetail, type Connection } from './workspace';

// What the agent reads of a mirror container (stage #5513 MI5, decision 19), through the MCP: the rows
// `mirrorOf`/`mirrors`, the own-marking lists, and the composed drawings (the original's content under the
// mirror's own markings).

type Json = Record<string, unknown>;

let root: string;
let mcp: Connection;
const project = 'mirror-views';
let ids: Record<string, string>;
let pages: Json[];

const ui = SCREEN_LIBRARIES[0]!;

/** The rect of the original's button and of the mirror's own one (container pixels). */
const ORIGINAL_AT = { x: 20, y: 20 };
const OWN_AT = { x: 20, y: 200 };

const button = (as: string, container: string, at: { x: number; y: number }) => ({
  op: 'create_marking',
  as,
  container,
  rect: { ...at, width: 140, height: 44 },
  annotation: { type: 'ui/button', values: { label: 'Go' } },
});

/** A specialization with a platform, for `get_code_hints` (the screen library declares none). */
const KIT = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: 'kit',
  name: 'Kit',
  version: 1,
  platforms: [{ id: 'compose', name: 'Compose', language: 'kotlin' }],
  layers: [
    {
      id: 'notes',
      name: 'Notes',
      color: '#D32F2F',
      annotationTypes: [
        { id: 'note', name: 'Note', fields: [], code: { compose: { symbol: 'Note' } } },
      ],
    },
  ],
};

const note = (as: string, container: string) => ({
  op: 'create_marking',
  as,
  container,
  rect: { x: 250, y: 20, width: 60, height: 40 },
  annotation: { type: 'kit/note' },
});

const SETUP = [
  {
    op: 'add_container',
    as: '$base',
    name: 'Base',
    width: 360,
    height: 400,
    background: { $token: 'surface' },
  },
  { op: 'add_container', as: '$photo', name: 'Photo', file: 'photos/quad.png' },
  button('$bb', '$base', ORIGINAL_AT),
  button('$pb', '$photo', ORIGINAL_AT),
  { op: 'add_container', as: '$mbase', name: 'Base state', mirrorOf: '$base' },
  { op: 'add_container', as: '$mphoto', name: 'Photo state', mirrorOf: '$photo' },
  button('$mb', '$mbase', OWN_AT),
  button('$mp', '$mphoto', OWN_AT),
  note('$bn', '$base'),
  note('$mn', '$mbase'),
];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-mirror-views-'));
  mkdirSync(join(root, 'photos'));
  writeFileSync(join(root, 'photos', 'quad.png'), await encodePng(quadrants(360, 400)));
  mkdirSync(join(root, 'specializations'));
  cpSync(resolve(ui.dir), join(root, 'specializations', ui.id), { recursive: true });
  writeFileSync(join(root, 'specializations', 'kit.spec.json'), JSON.stringify(KIT));
  mcp = await connect([root]);
  const dir = join(root, 'projetos', project);
  ok(
    await mcp.call('create_project', {
      path: `projetos/${project}`,
      name: project,
      notes: false,
    }),
  );
  const applied = await propose(mcp, project, [
    { op: 'apply_specialization', file: `specializations/${ui.id}` },
    { op: 'apply_specialization', file: 'specializations/kit.spec.json' },
  ]);
  acceptAllAndApply(dir, applied.proposal.id);
  cpSync(join(root, 'specializations', ui.id), join(dir, 'specs', ui.id), {
    recursive: true,
    force: false,
  });
  const proposed = await propose(mcp, project, SETUP);
  expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
  acceptAllAndApply(dir, proposed.proposal.id);
  ids = Object.fromEntries(proposed.created.map((c) => [c.alias ?? '', c.ref!]));
  const detail = ok(await mcp.call<{ pages: Json[] }>('get_project', { project }));
  pages = detail.pages;
}, 60_000);

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

const call = async (name: string, args: Json): Promise<Json> =>
  ok(await mcp.call<Json>(name, { project, ...args }));

/** The pictures of a tool's answer, decoded, with the answer's JSON. */
async function draw(name: string, args: Json): Promise<{ json: Json; raster: Raster }> {
  const result = await mcp.client.callTool({
    name,
    arguments: withFullDetail(name, { project, ...args }),
  });
  const content = result.content as { type: string; text?: string; data?: string }[];
  expect(result.isError, content[0]!.text).not.toBe(true);
  const image = content.find((c) => c.type === 'image')!;
  return {
    json: JSON.parse(content[0]!.text!) as Json,
    raster: (await decodeImage(Buffer.from(image.data!, 'base64'))).raster,
  };
}

/** A pixel inside the button at `at`, left of its label. */
const inside = (raster: Raster, at: { x: number; y: number }, dx = 0, dy = 0) =>
  pixelAt(raster, at.x + 10 + dx, at.y + 22 + dy);

const mirrorOfBase = () => ({
  ref: ids.$base,
  name: 'Base',
  page: { id: expect.any(String), name: expect.any(String) },
});

describe('the rows of a mirror', () => {
  it('get_container says mirrorOf on a mirror and mirrors on the others', async () => {
    const mirror = await call('get_container', { ref: ids.$mbase });
    expect(mirror.mirrorOf).toEqual(mirrorOfBase());
    expect(mirror).not.toHaveProperty('mirrors');
    const original = await call('get_container', { ref: ids.$base });
    expect(original.mirrors).toEqual([
      { ref: ids.$mbase, name: 'Base state', page: pages[0] && expect.any(Object) },
    ]);
    expect(original).not.toHaveProperty('mirrorOf');
    const picked = await call('get_container', {
      ref: ids.$mbase,
      select: { mirrorOf: true },
    });
    expect(picked.mirrorOf).toEqual(mirrorOfBase());
  });

  it('get_project lists mirrorOf on a mirror only', async () => {
    const detail = await call('get_project', {});
    const rows = new Map((detail.containers as Json[]).map((c) => [c.ref as string, c]));
    expect(rows.get(ids.$mbase!)!.mirrorOf).toEqual(mirrorOfBase());
    expect(rows.get(ids.$base!)!).not.toHaveProperty('mirrorOf');
    expect(rows.get(ids.$base!)!).not.toHaveProperty('mirrors');
  });

  it('get_tree of a mirror gives its own markings with mirrorOf at the top', async () => {
    const tree = await call('get_tree', { ref: ids.$mbase });
    expect(tree.mirrorOf).toEqual(mirrorOfBase());
    expect((tree.trees as Json[]).map((t) => t.root)).toEqual([ids.$mb]);
    const inMarking = await call('get_tree', { ref: ids.$mb });
    expect(inMarking.mirrorOf).toEqual(mirrorOfBase());
    expect(await call('get_tree', { ref: ids.$base })).not.toHaveProperty('mirrorOf');
  });

  it('get_tree reads a mirror through operations and a proposal', async () => {
    const operations = [button('$more', ids.$mbase!, { x: 20, y: 280 })];
    const previewed = await call('get_tree', { ref: ids.$mbase, operations });
    expect(previewed.mirrorOf).toEqual(mirrorOfBase());
    expect((previewed.trees as Json[]).length).toBe(2);
    const proposed = await propose(mcp, project, operations);
    const read = await call('get_tree', {
      ref: ids.$mbase,
      proposal: proposed.proposal.id,
    });
    expect(read.mirrorOf).toEqual(mirrorOfBase());
    ok(await mcp.call('withdraw_proposal', { ref: proposed.proposal.ref }));
  });

  it('list_markings of a mirror gives its own markings with mirrorOf at the top', async () => {
    const list = await call('list_markings', { container: ids.$mbase });
    expect(list.mirrorOf).toEqual(mirrorOfBase());
    expect((list.markings as Json[]).map((m) => m.ref).sort()).toEqual(
      [ids.$mb, ids.$mn].sort(),
    );
    expect(await call('list_markings', { container: ids.$base })).not.toHaveProperty(
      'mirrorOf',
    );
  });

  it('get_code_hints of a marking of a mirror says mirrorOf', async () => {
    const hints = await call('get_code_hints', { ref: ids.$mn, platform: 'compose' });
    expect(hints.mirrorOf).toEqual(mirrorOfBase());
    expect(
      await call('get_code_hints', { ref: ids.$bn, platform: 'compose' }),
    ).not.toHaveProperty('mirrorOf');
  });
});

describe('the drawings of a mirror', () => {
  it('render_container composes the original content and the own marking', async () => {
    const original = await draw('render_container', { ref: ids.$base });
    const mirror = await draw('render_container', { ref: ids.$mbase });
    expect(inside(mirror.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    expect(inside(mirror.raster, OWN_AT)).toEqual(inside(original.raster, ORIGINAL_AT));
    expect(inside(mirror.raster, OWN_AT)).not.toEqual(inside(original.raster, OWN_AT));
  });

  it('render_container of a mirror of a screen with a file draws the file below', async () => {
    const original = await draw('render_container', { ref: ids.$photo });
    const mirror = await draw('render_container', { ref: ids.$mphoto });
    expect(pixelAt(mirror.raster, 300, 300)).toEqual(pixelAt(original.raster, 300, 300));
    expect(inside(mirror.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    expect(inside(mirror.raster, OWN_AT)).not.toEqual(inside(original.raster, OWN_AT));
  });

  it('render_marking of an own marking draws the original content under it', async () => {
    const original = await draw('render_container', { ref: ids.$base });
    const shot = await draw('render_marking', { ref: ids.$mb, padding: 200 });
    const region = shot.json.region as { x: number; y: number };
    const at = (p: { x: number; y: number }) => ({
      x: p.x - region.x,
      y: p.y - region.y,
    });
    expect(inside(shot.raster, at(OWN_AT))).toEqual(inside(original.raster, ORIGINAL_AT));
    expect(inside(shot.raster, at(ORIGINAL_AT))).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
  });

  it('get_marking_image shows the composed screen', async () => {
    const original = await draw('render_container', { ref: ids.$base });
    const shot = await draw('get_marking_image', { ref: ids.$mb, mode: 'context' });
    expect(inside(shot.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    const photo = await draw('get_marking_image', { ref: ids.$mp, mode: 'context' });
    const file = await draw('get_container_file', { ref: ids.$photo });
    expect(pixelAt(photo.raster, 300, 300)).toEqual(pixelAt(file.raster, 300, 300));
    expect(inside(photo.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    expect(photo.json.drawing).toBe('rendered');
  });

  it('get_container_file of a mirror returns the original file with mirrorOf', async () => {
    const file = await draw('get_container_file', { ref: ids.$photo });
    const mirror = await draw('get_container_file', { ref: ids.$mphoto });
    expect(mirror.json.ref).toBe(ids.$mphoto);
    expect(mirror.json.file).toBe(file.json.file);
    expect(mirror.json.mirrorOf).toMatchObject({ ref: ids.$photo, name: 'Photo' });
    expect(Buffer.from(mirror.raster.data).equals(Buffer.from(file.raster.data))).toBe(
      true,
    );
    const failure = errorOf(
      await mcp.call('get_container_file', { project, ref: ids.$mbase }),
    );
    expect(failure.code).toBe('container-without-file');
  });

  it('render_page composes the mirror on its page', async () => {
    const page = await draw('render_page', { page: 'Page 1', labels: false, zoom: 1 });
    const region = page.json.region as { x: number; y: number };
    const places = new Map(
      (page.json.containers as { ref: string; image: { x: number; y: number } }[]).map(
        (c) => [c.ref, c.image],
      ),
    );
    expect(region).toBeDefined();
    const base = places.get(ids.$base!)!;
    const mirror = places.get(ids.$mbase!)!;
    expect(inside(page.raster, ORIGINAL_AT, mirror.x, mirror.y)).toEqual(
      inside(page.raster, ORIGINAL_AT, base.x, base.y),
    );
    expect(inside(page.raster, OWN_AT, mirror.x, mirror.y)).toEqual(
      inside(page.raster, ORIGINAL_AT, base.x, base.y),
    );
  });

  it('render_container compares a mirror with its original', async () => {
    const compared = await mcp.client.callTool({
      name: 'render_container',
      arguments: { project, ref: ids.$mbase, compare: { ref: ids.$base } },
    });
    const content = compared.content as { type: string; text?: string }[];
    expect(compared.isError, content[0]!.text).not.toBe(true);
    const { regions } = (
      JSON.parse(content[0]!.text!) as { compare: { regions: Json[] } }
    ).compare;
    // Only the mirror's own markings differ: the original's content is the same on both sides.
    const touches = (r: Json) => {
      const rect = (r.rect ?? r) as { y: number };
      return rect.y < ORIGINAL_AT.y + 44;
    };
    expect(regions.length).toBeGreaterThan(0);
    expect(regions.filter(touches)).toEqual([]);
  });

  it('draws a mirror through operations and a proposal', async () => {
    const operations = [button('$more', ids.$mbase!, { x: 20, y: 280 })];
    const original = await draw('render_container', { ref: ids.$base });
    const previewed = await draw('render_container', { ref: ids.$mbase, operations });
    expect(inside(previewed.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    expect(inside(previewed.raster, { x: 20, y: 280 })).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    const marking = await draw('render_marking', {
      ref: '$more',
      operations,
      padding: 300,
    });
    expect(marking.raster.width).toBeGreaterThan(0);
    const proposed = await propose(mcp, project, operations);
    const read = await draw('render_container', {
      ref: ids.$mbase,
      proposal: proposed.proposal.id,
    });
    expect(inside(read.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
    const page = await draw('render_page', {
      page: 'Page 1',
      proposal: proposed.proposal.id,
      labels: false,
    });
    expect(page.raster.width).toBeGreaterThan(0);
    ok(await mcp.call('withdraw_proposal', { ref: proposed.proposal.ref }));
  });

  it('a mirror of a container made in the same batch draws the original content', async () => {
    const operations = [
      { op: 'add_container', as: '$late', name: 'Late', mirrorOf: ids.$base },
    ];
    const original = await draw('render_container', { ref: ids.$base });
    const late = await draw('render_container', { ref: '$late', project, operations });
    expect(inside(late.raster, ORIGINAL_AT)).toEqual(
      inside(original.raster, ORIGINAL_AT),
    );
  });
});

describe('audit_container of a mirror', () => {
  it('audits only its own markings, over the original background', async () => {
    const original = await call('audit_container', { ref: ids.$base });
    const mirror = await call('audit_container', { ref: ids.$mbase });
    const refsOf = (a: Json) =>
      (a.findings as { markings: { ref: string }[] }[]).flatMap((f) =>
        f.markings.map((m) => m.ref),
      );
    expect(refsOf(mirror)).not.toContain(ids.$bb);
    expect(refsOf(original)).not.toContain(ids.$mb);
    expect((mirror.skipped as { reason: string }[]).map((s) => s.reason)).not.toContain(
      'backdrop-unknown',
    );
    const preview = await call('audit_container', {
      ref: ids.$mbase,
      operations: [button('$more', ids.$mbase!, { x: 20, y: 280 })],
    });
    expect(refsOf(preview)).not.toContain(ids.$bb);
  });
});

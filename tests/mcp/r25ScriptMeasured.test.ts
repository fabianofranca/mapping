import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { Project } from '../../src/model';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Raster } from '../../mcp/image/raster';
import { buildR25Library } from '../support/r25Libraries';
import { acceptAllAndApply, hashOf, propose, readProject } from './proposalSupport';
import {
  root,
  client,
  call,
  connection,
  validate,
  readJson,
  snapshot,
  decodeReply,
  probe,
  startR25Server,
  stopR25Server,
  type Doc,
} from './r25ScriptSupport';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

// R25.61 to R25.97a of the manual script R25 as tests: the measured import, FX2 to FX4, EX3, MF2, MF5, g3 and g3b.
// Split from r25Script.test.ts (stage #4717); the shared helpers live in r25ScriptSupport.ts.

beforeAll(startR25Server, 60_000);

afterAll(stopR25Server);

const g1Node = (
  type: string,
  classes: string[],
  rect: [number, number, number, number],
  label?: string,
  children: Doc[] = [],
): Doc => ({
  type,
  classes,
  rect: { x: rect[0], y: rect[1], width: rect[2], height: rect[3] },
  ...(label ? { props: { label } } : {}),
  children,
});

/** What R25.59 measures from `pagina.html` (the 6 nodes), written by hand: the script's input to R25.61. */
const g1Tree = (): Doc =>
  g1Node('main', ['page'], [0, 0, 400, 300], undefined, [
    g1Node('div', ['card'], [20, 20, 360, 180], undefined, [
      g1Node('button', ['btn-primary'], [36, 36, 120, 40], 'Salvar'),
      g1Node('button', ['btn-primary'], [172, 36, 120, 40], 'Cancelar'),
    ]),
    g1Node('div', ['x-mysterious'], [20, 220, 360, 60], undefined, [
      g1Node('button', ['btn-primary'], [36, 230, 120, 40], 'Ajuda'),
    ]),
  ]);

/** R25.60: the root with the other five nodes in pre-order as direct children, none with children. */
const g1FlatTree = (): Doc => {
  const tree = g1Tree();
  const flat: Doc[] = [];
  const walk = (node: Doc): void => {
    for (const child of node['children'] as Doc[]) {
      flat.push({ ...child, children: [] });
      walk(child);
    }
  };
  walk(tree);
  return { ...tree, children: flat };
};

describe('R25.61 to R25.66: the measured import (CF11)', () => {
  let dir = '';
  let pageRef = '';
  let proposalId = '';
  const batch = (): unknown[] => [
    { op: 'apply_specialization', file: 'measured' },
    {
      op: 'add_container',
      as: '$page',
      name: 'Page',
      width: 400,
      height: 300,
      background: '#FFFFFF',
    },
    {
      op: 'import_measured',
      container: '$page',
      system: 'dom',
      file: 'measured-tree.json',
    },
    {
      op: 'add_container',
      as: '$double',
      name: 'Double',
      width: 900,
      height: 600,
      background: '#FFFFFF',
    },
    {
      op: 'import_measured',
      container: '$double',
      system: 'dom',
      file: 'measured-tree.json',
      offset: { x: 100, y: 50 },
      scale: 2,
    },
    {
      op: 'add_container',
      as: '$flat',
      name: 'Flat',
      width: 400,
      height: 300,
      background: '#FFFFFF',
    },
    {
      op: 'import_measured',
      container: '$flat',
      system: 'dom',
      file: 'measured-flat.json',
    },
  ];

  beforeAll(() => {
    buildR25Library(root, 'measured');
    writeFileSync(join(root, 'measured-tree.json'), JSON.stringify(g1Tree(), null, 2));
    writeFileSync(
      join(root, 'measured-flat.json'),
      JSON.stringify(g1FlatTree(), null, 2),
    );
  });

  it('R25.61 — the import_measured batch', async () => {
    const created = await call('create_project', {
      path: 'medido-tela',
      name: 'Measured',
    });
    expect(created.isError, JSON.stringify(created.data)).toBe(false);
    dir = join(root, 'medido-tela');
    const before = readJson(join(dir, 'mapping.json'));
    const proposed = await call('propose_changes', {
      project: 'medido-tela',
      title: 'Measured layout',
      operations: batch(),
    });
    expect(proposed.isError, JSON.stringify(proposed.data)).toBe(false);
    const data = proposed.data;
    expect(data['valid']).toBe(true);
    expect(data['errors'] ?? []).toEqual([]);
    expect(data['proposal'].id).toBeTruthy();
    proposalId = data['proposal'].id as string;
    expect(
      (data['issues']?.new ?? []).flatMap((n: Doc) =>
        n['issues'].map((i: Doc) => i['code']),
      ),
    ).not.toContain('component-overflow');
    const lines = (data['summary'] as string[]).filter((l) =>
      /^\d+\. Import measured layout "dom": 4 marking\(s\) created$/.test(l),
    );
    expect(lines).toHaveLength(3);
    const warnings = (data['warnings'] ?? []) as { code: string; message: string }[];
    expect(warnings).toHaveLength(12);
    expect(warnings.every((w) => w.code === 'ignored-argument')).toBe(true);
    const withoutType = warnings.filter((w) =>
      /node without an annotation type/.test(w.message),
    );
    expect(withoutType).toHaveLength(6);
    expect(withoutType.filter((w) => w.message.includes('main'))).toHaveLength(3);
    expect(withoutType.filter((w) => w.message.includes('x-mysterious'))).toHaveLength(3);
    const size = warnings.filter((w) =>
      /the `rect` gave only the position: its width and height \(.*\) were ignored, the size of a materialized marking is its materialization's \(.*\); none of its axes is resizable/.test(
        w.message,
      ),
    );
    expect(size).toHaveLength(6);
    const text = size.map((w) => w.message).join('\n');
    expect(text.match(/\(360×180\)/g)).toHaveLength(2);
    expect(text.match(/\(720×360\)/g)).toHaveLength(1);
    expect(text.match(/\(240×80\)/g)).toHaveLength(3);
    expect(text.match(/\(320×160\)/g)).toHaveLength(3);
    expect(text.match(/\(120×40\)/g)).toHaveLength(3);
    // The proposal does not write the project.
    const after = readJson(join(dir, 'mapping.json'));
    expect(after).toEqual(before);
    expect(after['containers']).toEqual([]);
    expect(after['markings']).toEqual([]);
  });
  /** R25.62's state on disk: the proposal accepted and applied the way the app does. */
  let applied: Project | null = null;
  const apply = (): Project => {
    if (applied) return applied;
    applied = acceptAllAndApply(dir, proposalId);
    // The app writes the package into `specs/`; the proposal carries it.
    cpSync(join(dir, 'proposals', proposalId, 'specs'), join(dir, 'specs'), {
      recursive: true,
      force: false,
    });
    return applied;
  };
  const byName = (project: Project, container: string) => {
    const c = project.containers.find((i) => i.name === container)!;
    const markings = project.markings.filter((m) => m.containerId === c.id);
    const named = (name: string) => {
      const found = markings.find((m) => {
        const a = project.annotations.find((x) => x.markingId === m.id);
        const label = (a?.values as Doc | null)?.['label'];
        return label === name || (name === 'Card' && a?.type?.typeId === 'card');
      });
      expect(found, `${container} ${name}`).toBeDefined();
      return found!;
    };
    return { c, markings, named };
  };

  it('R25.63 — offset, scale and membership by geometry', () => {
    const project = apply();
    expect(project.containers.map((c) => c.name)).toEqual(['Page', 'Double', 'Flat']);
    const rects = {
      Page: { Card: [20, 20], Salvar: [36, 36], Cancelar: [172, 36], Ajuda: [36, 230] },
      Flat: { Card: [20, 20], Salvar: [36, 36], Cancelar: [172, 36], Ajuda: [36, 230] },
      Double: {
        Card: [140, 90],
        Salvar: [172, 122],
        Cancelar: [444, 122],
        Ajuda: [172, 510],
      },
    } as const;
    const sizes = {
      Card: [320, 160],
      Salvar: [120, 40],
      Cancelar: [120, 40],
      Ajuda: [120, 40],
    };
    for (const name of ['Page', 'Double', 'Flat'] as const) {
      const { markings, named } = byName(project, name);
      expect(markings, name).toHaveLength(4);
      for (const part of ['Card', 'Salvar', 'Cancelar', 'Ajuda'] as const) {
        const [x, y] = rects[name][part];
        const [width, height] = sizes[part];
        expect(named(part).rect, `${name} ${part}`).toEqual({ x, y, width, height });
      }
      const card = named('Card');
      expect(card.parentId, `${name} card`).toBeNull();
      expect(named('Ajuda').parentId, `${name} Ajuda`).toBeNull();
      expect(named('Salvar').parentId, `${name} Salvar`).toBe(card.id);
      // In Double the Cancelar (x 444 to 564) goes past the card's right edge (460): loose.
      if (name === 'Double') expect(named('Cancelar').parentId).toBeNull();
      else expect(named('Cancelar').parentId, `${name} Cancelar`).toBe(card.id);
    }
  });

  describe('with medido-tela applied', () => {
    const overflowTree = (label: string, width: number, height: number): Doc => ({
      type: 'button',
      classes: ['btn-primary'],
      rect: { x: 100, y: 250, width, height },
      props: { label },
    });
    const importOp = (container: string, extra: Doc): Doc => ({
      op: 'import_measured',
      container,
      system: 'dom',
      ...extra,
    });

    it('R25.65 — the drawing proof holds for the import', async () => {
      apply();
      const project = await call('get_project', { project: 'medido-tela' });
      pageRef = (project.data['containers'] as Doc[]).find((c) => c['name'] === 'Page')![
        'ref'
      ] as string;
      const hash = hashOf(join(dir, 'mapping.json'));
      const revision = readJson(join(dir, 'mapping.json'))['revision'];
      const plan = (tree: Doc) =>
        call('plan_changes', {
          project: 'medido-tela',
          operations: [importOp(pageRef, { tree })],
        });
      const first = await plan(overflowTree('Confirmar pagamento agora', 160, 40));
      expect(first.isError, JSON.stringify(first.data)).toBe(false);
      expect(first.data['valid']).toBe(true);
      const warnings = (first.data['warnings'] ?? []) as {
        code: string;
        message: string;
      }[];
      // The engine's "content larger than the box" of the overflowing button reaches the batch too (C1, decision 21).
      expect(warnings.map((w) => w.code).sort()).toEqual([
        'ignored-argument',
        'layout-warning',
      ]);
      const ignored = warnings.find((w) => w.code === 'ignored-argument')!;
      expect(ignored.message).toContain('the `rect` gave only the position');
      expect(ignored.message).toContain('(160×40) were ignored');
      expect(ignored.message).toContain("materialization's (120×40)");
      const created = (first.data['issues']?.new ?? []) as {
        issues: { code: string; kind?: string; node?: string; missing?: number }[];
      }[];
      const overflow = created
        .flatMap((n) => n.issues)
        .filter((i) => i.code === 'component-overflow');
      expect(overflow).toHaveLength(1);
      expect(overflow[0]).toMatchObject({ kind: 'content', node: 'button' });
      // The label wraps inside the space it gets (C1), so what is missing is height, not the old width.
      expect(overflow[0]!.missing).toBeGreaterThan(0);
      expect(overflow[0]!.missing).toBeLessThan(120);
      for (const [width, height] of [
        [240, 40],
        [60, 20],
      ] as const) {
        const second = await plan(overflowTree('Salvar', width, height));
        expect(second.isError, JSON.stringify(second.data)).toBe(false);
        const w = (second.data['warnings'] ?? []) as { code: string; message: string }[];
        expect(w).toHaveLength(1);
        expect(w[0]!.code).toBe('ignored-argument');
        expect(w[0]!.message).toContain(`(${width}×${height}) were ignored`);
        expect(w[0]!.message).toContain("materialization's (120×40)");
        const codes = (
          (second.data['issues']?.new ?? []) as { issues: { code: string }[] }[]
        ).flatMap((n) => n.issues.map((i) => i.code));
        expect(codes).not.toContain('component-overflow');
      }
      expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
      expect(readJson(join(dir, 'mapping.json'))['revision']).toBe(revision);
    });

    it('R25.66 — the import_measured refusals', async () => {
      apply();
      const hash = hashOf(join(dir, 'mapping.json'));
      const before = snapshot(dir);
      const outside = join(mkdtempSync(join(tmpdir(), 'g1-fora-')), 'fora.json');
      writeFileSync(outside, JSON.stringify(g1Tree()));
      const plan = (op: Doc) =>
        call('plan_changes', {
          project: 'medido-tela',
          operations: [importOp('Page', op)],
        });
      const tree = { type: 'button', rect: { x: 0, y: 0, width: 10, height: 10 } };
      const a = await plan({ system: 'zzz', tree });
      expect(a.data['valid']).toBe(false);
      expect(a.data['errors'][0]).toMatchObject({
        code: 'invalid-arguments',
        message: expect.stringContaining('zzz'),
      });
      for (const extra of [{}, { tree, file: 'measured-tree.json' }]) {
        const r = await plan(extra);
        expect(r.data['valid']).toBe(false);
        expect(r.data['errors'][0].code).toBe('invalid-arguments');
        expect(r.data['errors'][0].message).toMatch(/tree.*file|file.*tree/);
      }
      const d = await plan({ file: outside });
      expect(d.data['valid']).toBe(false);
      expect(d.data['errors'][0].code).toBe('outside-roots');
      const e = await plan({ tree: { type: 'button' } });
      expect(e.data['valid']).toBe(false);
      expect(e.data['errors'][0].code).toBe('invalid-arguments');
      expect(e.data['errors'][0].message).toContain('rect');
      const f = await client.callTool({
        name: 'plan_changes',
        arguments: {
          project: 'medido-tela',
          operations: [importOp('Page', { file: 'measured-tree.json', scale: 0 })],
        },
      });
      expect(f.isError).toBe(true);
      expect(JSON.stringify(f.content)).toMatch(/scale/);
      expect(JSON.stringify(f.content)).toMatch(/expected number to be >0/);
      expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
      expect(snapshot(dir)).toEqual(before);
    });
  });
});

/** The script's `tinta` over a raster: the box of the pixels within `fuzz`% of `hex` (8-connected parts of `area`+ pixels). */
function g1Ink(
  raster: Raster,
  hex: string,
  { fuzz = 6, area = 300 }: { fuzz?: number; area?: number } = {},
): { x: number; y: number; width: number; height: number } | null {
  const tolerance = Math.round(fuzz * 2.55);
  const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const { width, height, data } = raster;
  const near = new Uint8Array(width * height);
  for (let i = 0; i < near.length; i++)
    near[i] = want.every((v, k) => Math.abs(data[i * 4 + k]! - v) <= tolerance) ? 1 : 0;
  const seen = new Uint8Array(width * height);
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let start = 0; start < near.length; start++) {
    if (!near[start] || seen[start]) continue;
    const stack = [start];
    const members: number[] = [];
    seen[start] = 1;
    while (stack.length > 0) {
      const p = stack.pop()!;
      members.push(p);
      const px = p % width;
      const py = (p - px) / width;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (near[q] && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
    }
    if (members.length < area) continue;
    for (const p of members) {
      const px = p % width;
      const py = (p - px) / width;
      box = box
        ? {
            x0: Math.min(box.x0, px),
            y0: Math.min(box.y0, py),
            x1: Math.max(box.x1, px),
            y1: Math.max(box.y1, py),
          }
        : { x0: px, y0: py, x1: px, y1: py };
    }
  }
  return box
    ? { x: box.x0, y: box.y0, width: box.x1 - box.x0 + 1, height: box.y1 - box.y0 + 1 }
    : null;
}

/** `convert -crop WxH+X+Y`. */
function g1Crop(
  raster: Raster,
  x: number,
  y: number,
  width: number,
  height: number,
): Raster {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * raster.width + x) * 4;
    out.set(raster.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data: out };
}

/** The fiel-cap / fiel-fx project: the library applied, one container and the Card at (20, y), as the app leaves it. */
async function g1BuildCard(
  library: 'm3-cap' | 'm3-fx',
  project: string,
  container: { width: number; height: number },
  at: { x: number; y: number },
  size: { width: number; height: number },
): Promise<{ dir: string; markingRef: string }> {
  buildR25Library(root, library);
  expect((await call('create_project', { path: project, name: project })).isError).toBe(
    false,
  );
  const dir = join(root, project);
  const proposed = await propose(connection, project, [
    { op: 'apply_specialization', file: library },
    { op: 'add_container', name: 'Screens', ...container, background: '#FFFFFF' },
    {
      op: 'create_marking',
      container: 'Screens',
      rect: { ...at, ...size },
      annotation: { type: 'material3-compose/card' },
    },
  ]);
  acceptAllAndApply(dir, proposed.proposal.id);
  cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
    recursive: true,
    force: false,
  });
  const markings = await call('list_markings', { project });
  return { dir, markingRef: markings.data['markings'][0].ref as string };
}

describe('R25.67 to R25.69: the strip with two labels (FX2)', () => {
  it('R25.67 — the strip with two labels validates', async () => {
    const dir = buildR25Library(root, 'm3-cap');
    const { data, errors } = await validate('m3-cap');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    const card = readJson(join(dir, 'components/card.json'));
    expect(card['formatVersion']).toBe(4);
    expect(
      (card['template'].children as Doc[]).map((c) => c['font'].verticalAlign),
    ).toEqual(['middle', 'cap-middle']);
  });

  it('R25.69 — cap-middle in the MCP PNG, zoom 1 and 4.2', async () => {
    const { dir, markingRef } = await g1BuildCard(
      'm3-cap',
      'fiel-cap',
      { width: 300, height: 100 },
      { x: 20, y: 30 },
      { width: 220, height: 40 },
    );
    const hash = hashOf(join(dir, 'mapping.json'));
    const render = async (zoom: number) => {
      const reply = await call('render_marking', {
        project: 'fiel-cap',
        ref: markingRef,
        padding: 0,
        zoom,
      });
      expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
      return decodeReply(reply);
    };
    const center = (raster: Raster, x: number, w: number, h: number, name: string) => {
      const ink = g1Ink(g1Crop(raster, x, 0, w, h), '#000000', { area: 4 });
      expect(ink, name).not.toBeNull();
      return ink!.y + ink!.height / 2;
    };
    const k1 = await render(1);
    expect([k1.width, k1.height]).toEqual([220, 40]);
    const k42 = await render(4.2);
    expect([k42.width, k42.height]).toEqual([924, 168]);
    const right1 = center(k1, 120, 100, 40, 'k1 right');
    const right42 = center(k42, 504, 420, 168, 'k42 right');
    expect(Math.abs(right1 - 20), `k1 right center ${right1}`).toBeLessThanOrEqual(1);
    expect(Math.abs(right42 - 84), `k42 right center ${right42}`).toBeLessThanOrEqual(1);
    const left42 = center(k42, 0, 420, 168, 'k42 left');
    expect(Math.abs(left42 - 84), `k42 left center ${left42}`).toBeLessThanOrEqual(1.5);
    expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
  });
});

describe('R25.71 and R25.73: the format 4 keys in the PNG (FX3 and FX4)', () => {
  it('R25.71 — the library with the format 4 keys validates', async () => {
    const dir = buildR25Library(root, 'm3-fx');
    const { data, errors } = await validate('m3-fx');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    const text = readFileSync(join(dir, 'components/card.json'), 'utf8');
    expect(JSON.parse(text)['formatVersion']).toBe(4);
    for (const key of [
      '"offset": 4',
      '"wrap": "none"',
      '"$token": "primary"',
      '"alpha": 0.5',
      '"space-evenly"',
      '"reverse": true',
    ])
      expect(text, key).toContain(key);
  });

  it('R25.73 — the keys in the MCP PNG', async () => {
    const { dir, markingRef } = await g1BuildCard(
      'm3-fx',
      'fiel-fx',
      { width: 340, height: 160 },
      { x: 20, y: 20 },
      { width: 300, height: 120 },
    );
    const hash = hashOf(join(dir, 'mapping.json'));
    const reply = await call('render_marking', {
      project: 'fiel-fx',
      ref: markingRef,
      padding: 0,
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    const fx1 = await decodeReply(reply);
    expect([fx1.width, fx1.height]).toEqual([300, 120]);
    for (const [u, v, hex] of [
      [25, 45, '000000'],
      [28, 45, 'FFFFFF'],
      [32, 45, 'E0E0E0'],
      [31, 86, 'FFFFFF'],
      [167, 85, '1976D2'],
      [223, 85, 'D32F2F'],
    ] as const)
      expect(probe(fx1, 0, 1, u, v).hex, `(${u}, ${v})`).toBe(hex);
    const alpha = probe(fx1, 0, 1, 60, 97);
    for (const [channel, want] of [
      [alpha.r, 0xb3],
      [alpha.g, 0xa7],
      [alpha.b, 0xd1],
    ] as const)
      expect(
        Math.abs(channel - want),
        'primary at alpha 0.5 over white',
      ).toBeLessThanOrEqual(1);
    const ink = g1Ink(g1Crop(fx1, 140, 10, 160, 40), '#000000', { fuzz: 55, area: 1 });
    expect(ink).not.toBeNull();
    expect(ink!.x + ink!.width).toBeLessThanOrEqual(51);
    expect(ink!.x + ink!.width).toBeGreaterThanOrEqual(48);
    expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
  });
});
// AT7-END g1

// AT7-BEGIN g3
/** `tinta`: the box (x, y, width, height) of the pixels within `fuzz`% of `hex` in a crop, ignoring components under `area` px. */
function g3Ink(
  raster: Raster,
  crop: { x: number; y: number; w: number; h: number },
  hex: string,
  fuzz: number,
  area = 4,
): { x: number; y: number; width: number; height: number } | null {
  const tolerance = Math.round(fuzz * 2.55);
  const want = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const near = new Uint8Array(crop.w * crop.h);
  for (let y = 0; y < crop.h; y++)
    for (let x = 0; x < crop.w; x++) {
      const i = ((crop.y + y) * raster.width + crop.x + x) * 4;
      near[y * crop.w + x] = want.every(
        (v, k) => Math.abs(raster.data[i + k]! - v) <= tolerance,
      )
        ? 1
        : 0;
    }
  const seen = new Uint8Array(near.length);
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let start = 0; start < near.length; start++) {
    if (!near[start] || seen[start]) continue;
    const stack = [start];
    seen[start] = 1;
    const members: number[] = [];
    while (stack.length > 0) {
      const q = stack.pop()!;
      members.push(q);
      const qx = q % crop.w;
      const qy = (q - qx) / crop.w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = qx + dx;
          const ny = qy + dy;
          if (nx < 0 || ny < 0 || nx >= crop.w || ny >= crop.h) continue;
          const n = ny * crop.w + nx;
          if (near[n] && !seen[n]) {
            seen[n] = 1;
            stack.push(n);
          }
        }
    }
    if (members.length < area) continue;
    for (const q of members) {
      const qx = q % crop.w;
      const qy = (q - qx) / crop.w;
      box = box
        ? {
            x0: Math.min(box.x0, qx),
            y0: Math.min(box.y0, qy),
            x1: Math.max(box.x1, qx),
            y1: Math.max(box.y1, qy),
          }
        : { x0: qx, y0: qy, x1: qx, y1: qy };
    }
  }
  return box
    ? { x: box.x0, y: box.y0, width: box.x1 - box.x0 + 1, height: box.y1 - box.y0 + 1 }
    : null;
}

/** `convert -crop` of the units rectangle at `int(units * zoom)`, as a crop for `g3Ink`. */
const g3Crop = (zoom: number, u: number, v: number, wu: number, hu: number) => ({
  x: Math.trunc(u * zoom),
  y: Math.trunc(v * zoom),
  w: Math.trunc(wu * zoom),
  h: Math.trunc(hu * zoom),
});

describe('g3: MC0 to MC3 through the MCP (the fiel project)', () => {
  let dir = '';
  let buttonRef = '';
  let buttonAnnotation = '';
  let dividerRef = '';
  const containerRefs: Record<string, string> = {};

  beforeAll(async () => {
    buildR25Library(root, 'm3-fiel');
    expect(
      (await call('create_project', { path: 'fiel-g3', name: 'fiel-g3' })).isError,
    ).toBe(false);
    dir = join(root, 'fiel-g3');
    const piece = (container: string, rect: Doc, type: string, values?: Doc) => ({
      op: 'create_marking',
      container,
      rect,
      annotation: { type: `material3-compose/${type}`, ...(values ? { values } : {}) },
    });
    const container = (name: string, width: number, height: number) => ({
      op: 'add_container',
      name,
      width,
      height,
      background: name === 'Screens' ? '#DDEEFF' : '#FFFFFF',
    });
    const proposed = await propose(connection, 'fiel-g3', [
      { op: 'apply_specialization', file: 'm3-fiel' },
      container('Screens', 560, 540),
      piece('Screens', { x: 20, y: 20, width: 140, height: 140 }, 'divider'),
      container('Cuts', 140, 50),
      piece('Cuts', { x: 0, y: 0, width: 140, height: 50 }, 'badge'),
      container('Base', 140, 80),
      piece('Base', { x: 0, y: 0, width: 140, height: 80 }, 'snackbar'),
      container('Lines', 440, 100),
      piece('Lines', { x: 0, y: 0, width: 140, height: 100 }, 'top-app-bar', {
        composable: 'TopAppBar',
      }),
      piece('Lines', { x: 150, y: 0, width: 140, height: 100 }, 'top-app-bar', {
        composable: 'CenterAlignedTopAppBar',
      }),
      piece('Lines', { x: 300, y: 0, width: 140, height: 100 }, 'top-app-bar', {
        composable: 'MediumTopAppBar',
      }),
      container('Fit', 300, 200),
      piece('Fit', { x: 20, y: 20, width: 120, height: 40 }, 'button'),
    ]);
    acceptAllAndApply(dir, proposed.proposal.id);
    cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
      recursive: true,
      force: false,
    });
    const project = await call('get_project', { project: 'fiel-g3' });
    for (const c of project.data['containers'] as Doc[])
      containerRefs[c['name'] as string] = c['ref'] as string;
    const markings = (await call('list_markings', { project: 'fiel-g3' })).data[
      'markings'
    ] as Doc[];
    buttonRef = markings.find((m) => m['component'] === 'material3-compose/button')![
      'ref'
    ] as string;
    dividerRef = markings.find((m) => m['component'] === 'material3-compose/divider')![
      'ref'
    ] as string;
    const button = await call('get_marking', { project: 'fiel-g3', ref: buttonRef });
    buttonAnnotation = button.data['layers'][0]['annotations'][0]['ref'] as string;
  }, 120_000);

  const render = async (name: string, zoom: number): Promise<Raster> => {
    const reply = await call('render_container', {
      project: 'fiel-g3',
      ref: containerRefs[name],
      zoom,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    return decodeReply(reply);
  };

  it('R25.92 — the cut text and cap-middle in the MCP PNG, equal to the app', async () => {
    const hash = hashOf(join(dir, 'mapping.json'));
    // The app (R25.91) reads X 32.24, Y 13.79 and H 21.03 units in the same box.
    const app = { x: 32.24, y: 13.79, h: 21.03 };
    for (const zoom of [1, 4]) {
      const png = await render('Cuts', zoom);
      const blue = g3Ink(png, g3Crop(zoom, 0, 25, 60, 14), '#0D47A1', 40, 4 * zoom);
      const red = g3Ink(png, g3Crop(zoom, 90, 0, 40, 50), '#B71C1C', 20, 4 * zoom);
      expect(blue, `the short line at zoom ${zoom}`).not.toBeNull();
      expect(red, `the red text at zoom ${zoom}`).not.toBeNull();
      const X = blue!.x / zoom;
      const H = red!.height / zoom;
      const Y = red!.y / zoom;
      expect(X).toBeGreaterThanOrEqual(30.5);
      expect(X).toBeLessThanOrEqual(33.5);
      expect(H).toBeGreaterThanOrEqual(18.5);
      expect(H).toBeLessThanOrEqual(21.5);
      expect(Y).toBeGreaterThanOrEqual(12.5);
      expect(Y).toBeLessThanOrEqual(15.5);
      // Against the app: X and Y within 1 unit, H within 1.5 (zoom 1), or 1 (zoom 4).
      expect(Math.abs(X - app.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(Y - app.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(H - app.h)).toBeLessThanOrEqual(zoom === 1 ? 1.5 : 1);
    }
    expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
  });

  it('R25.94 — the baseline in the MCP PNG at zoom 1 and 4.2, equal to the app', async () => {
    const hash = hashOf(join(dir, 'mapping.json'));
    // The app (R25.93) reads the feet at 30.12 (red), 21.85 (blue) and 21.64 (green) in these crops.
    const app = { red: 30.12, blue: 21.85, green: 21.64 };
    for (const zoom of [1, 4.2]) {
      const png = await render('Base', zoom);
      const red = g3Ink(png, g3Crop(zoom, 10, 0, 40, 60), '#B71C1C', 6, 4 * zoom);
      const blue = g3Ink(png, g3Crop(zoom, 70, 10, 60, 40), '#0D47A1', 6, 4 * zoom);
      const green = g3Ink(png, g3Crop(zoom, 70, 10, 60, 40), '#1B5E20', 6, 4 * zoom);
      expect(red, `the red H at zoom ${zoom}`).not.toBeNull();
      expect(blue, `the blue H at zoom ${zoom}`).not.toBeNull();
      expect(green, `the green H at zoom ${zoom}`).not.toBeNull();
      const foot = (b: { y: number; height: number }) => (b.y + b.height) / zoom;
      expect(foot(red!)).toBeGreaterThanOrEqual(29.5);
      expect(foot(red!)).toBeLessThanOrEqual(30.5);
      expect(Math.abs(foot(blue!) - foot(green!))).toBeLessThanOrEqual(1);
      expect(Math.abs(foot(red!) - app.red)).toBeLessThanOrEqual(1);
      expect(Math.abs(foot(blue!) - app.blue)).toBeLessThanOrEqual(1);
      expect(Math.abs(foot(green!) - app.green)).toBeLessThanOrEqual(1);
    }
    expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
  });

  it('R25.97a — fit_marking and the old arrange_marking in the MCP', async () => {
    const hash = hashOf(join(dir, 'mapping.json'));
    const revision = readJson(join(dir, 'mapping.json'))['revision'];
    const plan = async (operations: unknown[]) => {
      const reply = await call('plan_changes', { project: 'fiel-g3', operations });
      expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
      expect(reply.data['valid']).toBe(true);
      return reply.data;
    };
    // (a) the Label goes to H and the Button stays 120x40.
    const a = await plan([
      {
        op: 'update_annotation',
        annotation: buttonAnnotation,
        values: { contentText: 'H' },
      },
      { op: 'fit_marking', marking: buttonRef },
    ]);
    expect(a['summary'][0]).toMatch(/fields contentText/);
    expect(a['summary'][1]).toMatch(
      /is already the size of its materialization \(120×40 px at \(20, 20\)\): nothing changes/,
    );
    // (b) a create with no rect gets 120×N, N >= 80, and fit_marking changes nothing.
    const b = await plan([
      {
        op: 'create_marking',
        container: 'Fit',
        annotation: {
          type: 'material3-compose/button',
          values: { contentText: Array.from({ length: 20 }, () => 'H').join(' ') },
        },
        as: '$new',
      },
      { op: 'fit_marking', marking: '$new' },
    ]);
    const created = /\(x \d+, y \d+, 120×(\d+), initial size of the component\)/.exec(
      b['summary'][0],
    );
    expect(created, b['summary'][0]).not.toBeNull();
    expect(Number(created![1])).toBeGreaterThanOrEqual(80);
    expect(b['summary'][1]).toMatch(
      new RegExp(
        `is already the size of its materialization \\(120×${created![1]} px at .*\\): nothing changes`,
      ),
    );
    // (c) the Screens Divider: also nothing changes (140×140).
    const c = await plan([{ op: 'fit_marking', marking: dividerRef }]);
    expect(c['summary'][0]).toMatch(
      /is already the size of its materialization \(140×140 px at .*\): nothing changes/,
    );
    // (d) arrange_marking: valid, nothing changes, and a deprecated-op warning.
    const d = await plan([{ op: 'arrange_marking', marking: dividerRef }]);
    expect(d['summary'][0]).toMatch(
      /is already arranged: nothing changes, the layout is continuous/,
    );
    const deprecated = (d['warnings'] as Doc[]).filter(
      (w) => w['code'] === 'deprecated-op',
    );
    expect(deprecated).toHaveLength(1);
    expect(deprecated[0]!['message']).toMatch(
      /the layout is continuous: Arrange is no longer needed/,
    );
    // Disk: nothing changes (plan_changes writes nothing).
    expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
    expect(readJson(join(dir, 'mapping.json'))['revision']).toBe(revision);
  });
});
// AT7-END g3

// AT7-BEGIN g4
// R25.99 to R25.107 (CF12: the aligned overlay and the slot's `clip`), through the MCP in process.

/** The project `name` the app step leaves: the library applied, `Screens` and the Card added, accepted. */
async function g2bBuild(
  name: string,
  spec: string,
): Promise<{ dir: string; screensRef: string }> {
  expect((await call('create_project', { path: name, name })).isError).toBe(false);
  const dir = join(root, name);
  const proposed = await propose(connection, name, [
    { op: 'apply_specialization', file: spec },
    {
      op: 'add_container',
      name: 'Screens',
      width: 340,
      height: 160,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      container: 'Screens',
      rect: { x: 20, y: 20, width: 300, height: 120 },
      annotation: { type: 'material3-compose/card' },
    },
  ]);
  expect(proposed.valid).toBe(true);
  acceptAllAndApply(dir, proposed.proposal.id);
  cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
    recursive: true,
    force: false,
  });
  const project = await g2bProject(name);
  const screens = (project['containers'] as Doc[]).find((c) => c['name'] === 'Screens')!;
  return { dir, screensRef: screens['ref'] as string };
}

/** `get_project`: one `material3-compose/card` marking at (20, 20), 300 x 120, in the container `Screens`. */
async function g2bProject(name: string): Promise<Doc> {
  const reply = await call('get_project', { project: name });
  expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
  return reply.data;
}

function g2bCheckDisk(dir: string): void {
  const project = readProject(dir);
  expect(project.markings).toHaveLength(1);
  expect(project.markings[0]!.rect).toEqual({ x: 20, y: 20, width: 300, height: 120 });
  expect(project.annotations).toHaveLength(1);
  expect(project.annotations[0]!.markingId).toBe(project.markings[0]!.id);
  expect(project.annotations[0]!.type).toMatchObject({ typeId: 'card' });
}

async function g2bRender(project: string, ref: string): Promise<Raster> {
  const reply = await call('render_container', { project, ref, zoom: 1 });
  expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
  const png = await decodeReply(reply);
  expect([png.width, png.height]).toEqual([340, 160]);
  return png;
}

const g2bAt = (png: Raster, u: number, v: number): string => probe(png, 20, 1, u, v).hex;

const g2bBox = (
  png: Raster,
  hex: string,
  options: { fuzz?: number; area?: number } = {},
) => {
  const ink = g1Ink(png, hex, options);
  expect(ink, `ink of ${hex}`).not.toBeNull();
  return ink!;
};

function g2bWithin(value: number, expected: number, tolerance: number): void {
  expect(Math.abs(value - expected), `${value} vs ${expected}`).toBeLessThanOrEqual(
    tolerance,
  );
}

describe('R25.75 to R25.77: the rotated rectangle (EX3)', () => {
  let dir = '';
  let screensRef = '';

  it('R25.75 — the library with $size and rotation validates', async () => {
    const lib = buildR25Library(root, 'm3-rot');
    const { data, errors } = await validate('m3-rot');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    const text = readFileSync(join(lib, 'components', 'card.json'), 'utf8');
    expect(text).toContain('$size');
    expect(text).toContain('$mul');
    expect(text).toContain('"rotation": 45');
    ({ dir, screensRef } = await g2bBuild('fiel-rot', 'm3-rot'));
  }, 120_000);

  it('R25.77 — the bar and the rotated box in the MCPs PNG', async () => {
    const before = snapshot(dir);
    const project = await g2bProject('fiel-rot');
    expect(project['containers']).toHaveLength(1);
    g2bCheckDisk(dir);
    const png = await g2bRender('fiel-rot', screensRef);
    expect(g2bAt(png, 100, 25)).toBe('1976D2');
    expect(g2bAt(png, 172, 25)).toBe('FFFFFF');
    expect(g2bAt(png, 230, 70)).toBe('D32F2F');
    expect(g2bAt(png, 244, 84)).toBe('D32F2F');
    expect(g2bAt(png, 201, 61)).toBe('FFFFFF');
    const bar = g2bBox(png, '#1976D2');
    g2bWithin(bar.width, 150, 1);
    g2bWithin(bar.height, 10, 1);
    g2bWithin(bar.x, 40, 1);
    g2bWithin(bar.y, 40, 1);
    const red = g2bBox(png, '#D32F2F', { fuzz: 15 });
    expect(red.width).toBeGreaterThanOrEqual(56);
    expect(red.width).toBeLessThanOrEqual(59);
    expect(red.height).toBeGreaterThanOrEqual(56);
    expect(red.height).toBeLessThanOrEqual(59);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.79 and R25.81: the shadows list and stroke.gap (MF2)', () => {
  let dir = '';
  let screensRef = '';

  it('R25.79 — the library with the shadows in a list validates', async () => {
    buildR25Library(root, 'm3-sombras');
    const { data, errors } = await validate('m3-sombras');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    ({ dir, screensRef } = await g2bBuild('fiel-sombras', 'm3-sombras'));
  }, 120_000);

  it('R25.81 — the shadows and the gap in the MCPs PNG', async () => {
    const before = snapshot(dir);
    const project = await g2bProject('fiel-sombras');
    expect(project['containers']).toHaveLength(1);
    g2bCheckDisk(dir);
    const png = await g2bRender('fiel-sombras', screensRef);
    expect(g2bAt(png, 35, 40)).toBe('FFFFFF');
    expect(g2bAt(png, 36, 40)).toBe('1976D2');
    expect(g2bAt(png, 70, 62)).toBe('1976D2');
    expect(g2bAt(png, 70, 40)).toBe('FFEB3B');
    const dark = probe(png, 20, 1, 70, 66);
    expect([dark.r, dark.b]).toEqual([dark.g, dark.g]);
    expect(dark.g).toBeLessThan(80);
    const light = probe(png, 20, 1, 70, 72);
    expect([light.r, light.b]).toEqual([light.g, light.g]);
    expect(light.g).toBeGreaterThanOrEqual(0xf0);
    expect(g2bAt(png, 70, 76)).toBe('FFFFFF');
    expect(g2bAt(png, 164, 31)).toBe('D32F2F');
    expect(g2bAt(png, 166, 31)).toBe('FFFFFF');
    expect(g2bAt(png, 168, 31)).toBe('FFFFFF');
    expect(g2bAt(png, 250, 31)).toBe('D32F2F');
    expect(g2bAt(png, 150, 30)).toBe('FFFFFF');
    expect(g2bAt(png, 150, 60)).toBe('D32F2F');
    expect(g2bAt(png, 269, 89)).toBe('FFFFFF');
    const blue = g2bBox(png, '#1976D2');
    g2bWithin(blue.width, 68, 1);
    g2bWithin(blue.height, 48, 1);
    g2bWithin(blue.x, 56, 1);
    g2bWithin(blue.y, 36, 1);
    const red = g2bBox(png, '#D32F2F');
    g2bWithin(red.width, 120, 1);
    g2bWithin(red.height, 60, 1);
    g2bWithin(red.x, 170, 1);
    g2bWithin(red.y, 50, 1);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.89: the composite color and the paragraph (MF5)', () => {
  it('R25.89 — the composite color and the paragraph in the MCPs PNG', async () => {
    buildR25Library(root, 'm3-just');
    const { dir, screensRef } = await g2bBuild('fiel-just', 'm3-just');
    const before = snapshot(dir);
    const project = await g2bProject('fiel-just');
    expect(project['containers']).toHaveLength(1);
    g2bCheckDisk(dir);
    const png = await g2bRender('fiel-just', screensRef);
    const veil = probe(png, 20, 1, 230, 40);
    expect(veil.hex).toBe('B3A7D1');
    expect(veil.a).toBe(255);
    const translucent = probe(png, 20, 1, 230, 70);
    for (const [k, want] of [0x34, 0x28, 0x52].entries())
      g2bWithin([translucent.r, translucent.g, translucent.b][k]!, want, 2);
    const red = g2bBox(png, '#D32F2F', { area: 1 });
    g2bWithin(red.height, 40, 2);
    expect(red.width).toBeGreaterThanOrEqual(117);
    expect(red.width).toBeLessThanOrEqual(121);
    expect(snapshot(dir)).toEqual(before);
  }, 120_000);
});
// AT7-END g2b

// AT7-BEGIN g3b
describe('g3b: MC2 top app bar heights through the MCP (the fiel project)', () => {
  it('R25.96 — the top app bar heights in the MCP PNG, equal to the app', async () => {
    buildR25Library(root, 'm3-fiel');
    expect(
      (await call('create_project', { path: 'fiel-g3b', name: 'fiel-g3b' })).isError,
    ).toBe(false);
    const dir = join(root, 'fiel-g3b');
    const bar = (x: number, composable: string) => ({
      op: 'create_marking',
      container: 'Lines',
      rect: { x, y: 0, width: 140, height: 100 },
      annotation: { type: 'material3-compose/top-app-bar', values: { composable } },
    });
    const proposed = await propose(connection, 'fiel-g3b', [
      { op: 'apply_specialization', file: 'm3-fiel' },
      {
        op: 'add_container',
        name: 'Lines',
        width: 440,
        height: 100,
        background: '#FFFFFF',
      },
      bar(0, 'TopAppBar'),
      bar(150, 'CenterAlignedTopAppBar'),
      bar(300, 'MediumTopAppBar'),
    ]);
    acceptAllAndApply(dir, proposed.proposal.id);
    cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
      recursive: true,
      force: false,
    });
    const project = await call('get_project', { project: 'fiel-g3b' });
    const lines = (project.data['containers'] as Doc[]).find(
      (c) => c['name'] === 'Lines',
    )!;
    const hash = hashOf(join(dir, 'mapping.json'));
    const revision = readJson(join(dir, 'mapping.json'))['revision'];
    const reply = await call('render_container', {
      project: 'fiel-g3b',
      ref: lines['ref'],
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    const png = await decodeReply(reply);
    // The app (R25.95) measures 48, 68 and 88 units for 1, 2 and 3 lines.
    const app = [48, 68, 88];
    [0, 150, 300].forEach((u, i) => {
      const box = g3Ink(png, g3Crop(1, u, 0, 140, 100), '#B71C1C', 20, 4);
      expect(box, `red box at ${u}`).not.toBeNull();
      const h = box!.height / 1;
      expect(h).toBeGreaterThanOrEqual(app[i]! - 1);
      expect(h).toBeLessThanOrEqual(app[i]! + 1);
      expect(Math.abs(h - app[i]!)).toBeLessThanOrEqual(1);
    });
    // Disk: mapping.json does not change by rendering.
    expect(hashOf(join(dir, 'mapping.json'))).toBe(hash);
    expect(readJson(join(dir, 'mapping.json'))['revision']).toBe(revision);
    const markings = readJson(join(dir, 'mapping.json'))['markings'] as Doc[];
    expect(markings).toHaveLength(3);
  }, 120_000);
});
// AT7-END g3b

// AT7-BEGIN g6b
// R25.121, R25.122, R25.131 and R25.133 (stage #4525, phase AT7, group g6b): the whole Expected of the VL1
// build and error steps and of the `hug` chip library, on the MCP surface.

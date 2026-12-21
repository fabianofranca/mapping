import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Raster } from '../../mcp/image/raster';
import { buildR25Library } from '../support/r25Libraries';
import { acceptAllAndApply, hashOf, propose, readProject } from './proposalSupport';
import {
  root,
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
  type ToolReply,
  type Issue,
} from './r25ScriptSupport';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

// R25.99 to R25.119 of the manual script R25 as tests: CF12 to CF14.
// Split from r25Script.test.ts (stage #4717); the shared helpers live in r25ScriptSupport.ts.

beforeAll(startR25Server, 60_000);

afterAll(stopR25Server);

/** The library folder of a built R25 library, rewritten (`formatVersion`, size) the way the script's `node -e` does. */
const g4Edit = (file: string, change: (doc: Doc) => void): void => {
  const doc = readJson(file);
  change(doc);
  writeFileSync(file, JSON.stringify(doc));
};

/** The ink box (width and height) of the pixels within `tolerance` of `hex` (the script's `tinta`, no speck filter needed). */
function g4Ink(
  raster: Raster,
  hex: string,
  rect: { x: number; y: number; width: number; height: number },
  tolerance = 16,
): { width: number; height: number } | null {
  const want = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = rect.y; y < rect.y + rect.height; y++)
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const i = (y * raster.width + x) * 4;
      if (want.every((v, k) => Math.abs(raster.data[i + k]! - v) <= tolerance)) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  return maxX < 0 ? null : { width: maxX - minX + 1, height: maxY - minY + 1 };
}

describe('R25.99 to R25.107: the aligned overlay and the slot clip (CF12)', () => {
  const g4Dir = (): string => join(root, 'fiel-alinh');
  const g4Revision = (dir: string): number =>
    readJson(join(dir, 'mapping.json'))['revision'];
  let alignRef = '';
  let cutRef = '';
  let looseRef = '';

  it('R25.99 — the library of the aligned overlay and the clip validates', async () => {
    const dir = buildR25Library(root, 'm3-alinh');
    const reply = await validate('m3-alinh');
    expect(reply.data['valid']).toBe(true);
    expect(reply.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(reply.data['warnings'])).toEqual([]);
    for (const id of ['card', 'box', 'lazy-column', 'spacer'])
      expect(readJson(join(dir, 'components', `${id}.json`))['formatVersion'], id).toBe(
        4,
      );
    expect(readFileSync(join(dir, 'components', 'card.json'), 'utf8')).toMatch(
      /"formatVersion":\s*4/,
    );
  });

  // The project R25.100 leaves in the app (Align with the Card) and R25.103's Cut and Loose, built through a proposal.
  const g4Build = async (): Promise<void> => {
    expect(
      (await call('create_project', { path: 'fiel-alinh', name: 'fiel-alinh' })).isError,
    ).toBe(false);
    const dir = g4Dir();
    const container = (name: string, width: number, height: number) => ({
      op: 'add_container',
      name,
      width,
      height,
      background: '#FFFFFF',
    });
    const inContainer = (
      name: string,
      type: string,
      x: number,
      y: number,
      as?: string,
    ) => ({
      op: 'create_marking',
      container: name,
      rect: { x, y, width: 1, height: 1 },
      annotation: { type: `material3-compose/${type}` },
      ...(as ? { as } : {}),
    });
    const spacer = (parent: string, x: number, y: number, as: string) => ({
      op: 'create_marking',
      inside: parent,
      rect: { x, y, width: 1, height: 1 },
      annotation: { type: 'material3-compose/spacer' },
      as,
    });
    // The app sets the child's X and Y in Details after adding it: the same, as an `update_marking`.
    const place = (marking: string, x: number, y: number) => [
      {
        op: 'update_marking',
        marking,
        rect: { x, y, width: 120, height: 40 },
      },
    ];
    const proposed = await propose(connection, 'fiel-alinh', [
      { op: 'apply_specialization', file: 'm3-alinh' },
      container('Align', 150, 200),
      inContainer('Align', 'card', 0, 0),
      container('Cut', 300, 240),
      inContainer('Cut', 'box', 20, 20, '$box'),
      spacer('$box', 100, 60, '$cs1'),
      spacer('$box', 40, 110, '$cs2'),
      ...place('$cs1', 100, 60),
      ...place('$cs2', 40, 110),
      container('Loose', 300, 240),
      inContainer('Loose', 'lazy-column', 20, 20, '$col'),
      spacer('$col', 100, 60, '$ls1'),
      spacer('$col', 40, 110, '$ls2'),
      ...place('$ls1', 100, 60),
      ...place('$ls2', 40, 110),
    ]);
    acceptAllAndApply(dir, proposed.proposal.id);
    cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
      recursive: true,
      force: false,
    });
    const project = await call('get_project', { project: 'fiel-alinh' });
    const refs = new Map<string, string>(
      (project.data['containers'] as { name: string; ref: string }[]).map((c) => [
        c.name,
        c.ref,
      ]),
    );
    alignRef = refs.get('Align')!;
    cutRef = refs.get('Cut')!;
    looseRef = refs.get('Loose')!;
  };

  beforeAll(async () => {
    buildR25Library(root, 'm3-alinh');
    await g4Build();
  }, 120_000);

  it('the Align, Cut and Loose project built here matches what R25.100 and R25.103 leave on disk', async () => {
    const project = readProject(g4Dir());
    const align = project.markings.filter(
      (m) => m.rect.width === 150 && m.rect.height === 200,
    );
    expect(align).toHaveLength(1);
    expect(align[0]!.rect).toEqual({ x: 0, y: 0, width: 150, height: 200 });
    expect(alignRef).toMatch(/^mapping:\/\/fiel-alinh\/i\//);
    const spacers = project.markings.filter((m) => m.parentId !== null);
    expect(spacers.map((m) => m.rect)).toEqual([
      { x: 100, y: 60, width: 120, height: 40 },
      { x: 40, y: 110, width: 120, height: 40 },
      { x: 100, y: 60, width: 120, height: 40 },
      { x: 40, y: 110, width: 120, height: 40 },
    ]);
  });

  it('R25.101 — none aligned at the nine points and stretch, in the MCP PNG', async () => {
    const hash = hashOf(join(g4Dir(), 'mapping.json'));
    const revision = g4Revision(g4Dir());
    const reply = await call('render_container', {
      project: 'fiel-alinh',
      ref: alignRef,
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data).toMatchObject({ width: 150, height: 200, zoom: 1 });
    const png = await decodeReply(reply);
    const at = (u: number, v: number) => probe(png, 0, 1, u, v).hex;
    for (const [u, v] of [
      [5, 5],
      [75, 5],
      [145, 5],
      [5, 75],
      [75, 75],
      [145, 75],
      [5, 145],
      [75, 145],
      [145, 145],
    ] as const)
      expect(at(u, v), `mark at ${u},${v}`).toBe('B3261E');
    for (const [u, v] of [
      [55, 55],
      [105, 5],
      [5, 55],
    ] as const)
      expect(at(u, v), `no ink at ${u},${v}`).toBe('ECEFF1');
    for (const [u, v] of [
      [25, 175],
      [2, 152],
      [48, 198],
      [95, 175],
      [91, 152],
      [99, 198],
      [105, 155],
    ] as const)
      expect(at(u, v), `blue at ${u},${v}`).toBe('1565C0');
    for (const [u, v] of [
      [65, 175],
      [105, 175],
      [125, 155],
      [115, 175],
    ] as const)
      expect(at(u, v), `no blue at ${u},${v}`).toBe('ECEFF1');
    expect(g4Revision(g4Dir())).toBe(revision);
    expect(hashOf(join(g4Dir(), 'mapping.json'))).toBe(hash);
  });

  it('R25.104 — the slot clip in the MCP PNG', async () => {
    const hash = hashOf(join(g4Dir(), 'mapping.json'));
    const orange = { x: 0, y: 60, width: 300, height: 40 };
    const shots: [string, string, number, string][] = [
      ['Cut', cutRef, 100, 'ECEFF1'],
      ['Loose', looseRef, 120, 'E65100'],
    ];
    for (const [name, ref, width, tail] of shots) {
      const reply = await call('render_container', {
        project: 'fiel-alinh',
        ref,
        zoom: 1,
      });
      expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
      const png = await decodeReply(reply);
      const at = (u: number, v: number) => probe(png, 0, 1, u, v).hex;
      expect(at(60, 50), `${name} (60, 50)`).toBe('B0BEC5');
      expect(at(150, 80), `${name} (150, 80)`).toBe('E65100');
      expect(at(190, 80), `${name} (190, 80)`).toBe('E65100');
      expect(at(210, 80), `${name} (210, 80)`).toBe(tail);
      expect(at(100, 130), `${name} (100, 130)`).toBe(tail);
      const ink = g4Ink(png, 'E65100', orange);
      expect(ink, `${name} orange ink`).not.toBeNull();
      expect(Math.abs(ink!.width - width), `${name} W`).toBeLessThanOrEqual(1);
    }
    expect(hashOf(join(g4Dir(), 'mapping.json'))).toBe(hash);
  });

  const g4Cards = (width: number) => [
    {
      op: 'add_container',
      name: 'Screens',
      width: 300,
      height: 260,
      background: '#FFFFFF',
    },
    ...[
      { x: 10, y: 10, width, height: 200 },
      { x: 140, y: 10, width: 150, height: 200 },
    ].map((rect) => ({
      op: 'create_marking',
      container: 'Screens',
      rect,
      annotation: { type: 'material3-compose/card' },
    })),
  ];
  type G4Item = { annotation: string; issues: Doc[] };
  const g4New = (reply: ToolReply): G4Item[] =>
    (reply.data['issues']?.new ?? []) as G4Item[];

  it('R25.106 — the Cards are as wide as their content: no component-overflow', async () => {
    const hash = hashOf(join(g4Dir(), 'mapping.json'));
    const revision = g4Revision(g4Dir());
    const reply = await call('plan_changes', {
      project: 'fiel-alinh',
      operations: g4Cards(120),
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data['valid']).toBe(true);
    const summary = reply.data['summary'] as string[];
    const cardLines = summary.filter((l) => /\b150×200\b/.test(l));
    expect(cardLines.some((l) => l.includes('x 10, y 10'))).toBe(true);
    expect(cardLines.some((l) => l.includes('x 140, y 10'))).toBe(true);
    expect(summary.join('\n')).not.toMatch(/120×200/);
    const warnings = (reply.data['warnings'] ?? []) as {
      code: string;
      message: string;
    }[];
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ code: 'ignored-argument' });
    expect(warnings[0]!.message).toContain('(120×200)');
    expect((warnings[0] as unknown as Doc)['op']).toBe(1);
    const items = g4New(reply);
    expect(items).toHaveLength(2);
    for (const item of items)
      expect(
        item.issues.map((i) => i['code']),
        'only the empty title',
      ).toEqual(['required-empty']);
    expect(JSON.stringify(reply.data['issues'])).not.toContain('component-overflow');
    expect(g4Revision(g4Dir())).toBe(revision);
    expect(hashOf(join(g4Dir(), 'mapping.json'))).toBe(hash);
  });

  it('R25.106a — a narrower component: component-overflow on the 120 x 200 Card', async () => {
    cpSync(join(root, 'm3-alinh'), join(root, 'm3-alinh-120'), { recursive: true });
    g4Edit(join(root, 'm3-alinh-120', 'components', 'card.json'), (c) => {
      c['size'].width = 120;
    });
    expect(
      (await call('create_project', { path: 'fiel-alinh120', name: 'fiel-alinh120' }))
        .isError,
    ).toBe(false);
    const reply = await call('plan_changes', {
      project: 'fiel-alinh120',
      operations: [{ op: 'apply_specialization', file: 'm3-alinh-120' }, ...g4Cards(120)],
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data['valid']).toBe(true);
    const summary = reply.data['summary'] as string[];
    expect(summary.filter((l) => l.includes('120×200'))).toHaveLength(2);
    const items = g4New(reply);
    expect(items).toHaveLength(2);
    for (const item of items) {
      const overflow = item.issues.filter((i) => i['code'] === 'component-overflow');
      expect(overflow, JSON.stringify(item)).toHaveLength(1);
      expect(overflow[0]).toMatchObject({ kind: 'content', missing: 30 });
      expect(overflow[0]).not.toHaveProperty('approximate');
    }
    expect(g4Revision(join(root, 'fiel-alinh120'))).toBe(0);
  });

  it('R25.107 — version 3 refuses the new keys', async () => {
    const dir = buildR25Library(root, 'm3-alinh');
    const before = snapshot(dir);
    buildR25Library(root, 'm3-alinh-v3');
    const old = await validate('m3-alinh-v3');
    expect(old.data['valid']).toBe(false);
    const allowed = old.errors.filter((e) =>
      e.message.includes('only allowed with formatVersion 4'),
    );
    const hit = (file: string, path: string): boolean =>
      allowed.some((e) => e.file === file && e.path === path);
    expect(hit('components/card.json', 'template.children[0].layout.align')).toBe(true);
    expect(hit('components/card.json', 'template.children[0].layout.justify')).toBe(true);
    expect(hit('components/box.json', 'template.children[0].clip')).toBe(true);
    expect(hit('components/lazy-column.json', 'template.children[0].clip')).toBe(true);
    expect(allowed.some((e) => e.file === 'components/spacer.json')).toBe(false);
    expect(old.errors.some((e) => e.file === 'components/spacer.json')).toBe(false);
    expect(snapshot(dir)).toEqual(before);
  });
});
// AT7-END g4

// AT7-BEGIN g5
// R25.108 to R25.119 (CF13: grid and weights; CF14: intrinsic sizes), through the MCP in process.

/** The ink box of the pixels within `tolerance` of `hex` inside `rect` (the script's `tinta`). */
function g5Ink(
  raster: Raster,
  hex: string,
  rect: { x: number; y: number; width: number; height: number },
  tolerance = 16,
): { x: number; y: number; width: number; height: number } | null {
  const want = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = rect.y; y < rect.y + rect.height; y++)
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const i = (y * raster.width + x) * 4;
      if (want.every((v, k) => Math.abs(raster.data[i + k]! - v) <= tolerance)) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  return maxX < 0
    ? null
    : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Runs of `hex` along the row `y`: the middle-of-the-image scan the script asks for. */
function g5Runs(
  raster: Raster,
  hex: string,
  y: number,
  tolerance = 16,
): { x: number; width: number }[] {
  const want = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const runs: { x: number; width: number }[] = [];
  let start = -1;
  for (let x = 0; x <= raster.width; x++) {
    const i = (y * raster.width + x) * 4;
    const on =
      x < raster.width &&
      want.every((v, k) => Math.abs(raster.data[i + k]! - v) <= tolerance);
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      runs.push({ x: start, width: x - start });
      start = -1;
    }
  }
  return runs;
}

const g5Hex = (png: Raster, u: number, v: number): string => probe(png, 0, 1, u, v).hex;

async function g5Render(
  project: string,
  ref: string,
): Promise<{ data: Doc; png: Raster }> {
  const reply = await call('render_container', { project, ref, zoom: 1 });
  expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
  return { data: reply.data, png: await decodeReply(reply) };
}

describe('R25.108 to R25.116: the grid and weights library (CF13)', () => {
  const dir = (): string => join(root, 'fiel-grade');
  const refs = new Map<string, string>();

  const build = async (): Promise<void> => {
    buildR25Library(root, 'm3-grade');
    expect(
      (await call('create_project', { path: 'fiel-grade', name: 'fiel-grade' })).isError,
    ).toBe(false);
    const container = (name: string, width: number, height: number) => ({
      op: 'add_container',
      name,
      width,
      height,
      background: '#FFFFFF',
    });
    const put = (
      name: string,
      type: string,
      width: number,
      height: number,
      extra = {},
    ) => ({
      op: 'create_marking',
      container: name,
      rect: { x: 0, y: 0, width, height },
      annotation: { type: `material3-compose/${type}`, ...extra },
    });
    const proposed = await propose(connection, 'fiel-grade', [
      { op: 'apply_specialization', file: 'm3-grade' },
      container('Grid', 160, 100),
      put('Grid', 'card', 160, 100),
      container('Adaptive', 400, 76),
      put('Adaptive', 'box', 400, 76),
      container('Weights', 200, 30),
      put('Weights', 'lazy-column', 200, 30),
      container('Segments', 300, 60),
      put('Segments', 'navigation-bar', 300, 60, {
        values: { items: [{ label: 'A' }, { label: 'BBBBBBBB' }, { label: 'CC' }] },
      }),
    ]);
    acceptAllAndApply(dir(), proposed.proposal.id);
    cpSync(
      join(dir(), 'proposals', proposed.proposal.id, 'specs'),
      join(dir(), 'specs'),
      {
        recursive: true,
        force: false,
      },
    );
    const project = await call('get_project', { project: 'fiel-grade' });
    for (const c of project.data['containers'] as { name: string; ref: string }[])
      refs.set(c.name, c.ref);
  };

  it('R25.108 — the grid and weights library builds and validates', async () => {
    const lib = buildR25Library(root, 'm3-grade');
    const { data, errors } = await validate('m3-grade');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    for (const id of ['card', 'box', 'lazy-column', 'navigation-bar'])
      expect(readJson(join(lib, 'components', `${id}.json`))['formatVersion'], id).toBe(
        4,
      );
  });

  beforeAll(async () => {
    await build();
  }, 120_000);

  it('the fiel-grade project built here holds the four markings the app leaves', () => {
    const project = readProject(dir());
    const rects = project.markings.map((m) => m.rect);
    expect(rects).toHaveLength(4);
    expect(rects).toEqual(
      expect.arrayContaining([
        { x: 0, y: 0, width: 160, height: 100 },
        { x: 0, y: 0, width: 400, height: 76 },
        { x: 0, y: 0, width: 200, height: 30 },
        { x: 0, y: 0, width: 300, height: 60 },
      ]),
    );
  });

  it('R25.110 — the 3-column grid with span 2 and a hole, in the MCP PNG', async () => {
    const hash = hashOf(join(dir(), 'mapping.json'));
    const revision = readJson(join(dir(), 'mapping.json'))['revision'];
    const { data, png } = await g5Render('fiel-grade', refs.get('Grid')!);
    expect(data).toMatchObject({ width: 160, height: 100, zoom: 1 });
    const expected: [number, number, string][] = [
      [55, 20, 'B3261E'],
      [99, 20, 'B3261E'],
      [101, 20, 'ECEFF1'],
      [105, 20, 'ECEFF1'],
      [130, 20, '1565C0'],
      [55, 35, 'ECEFF1'],
      [55, 50, '1B5E20'],
      [130, 50, 'ECEFF1'],
      [105, 50, 'ECEFF1'],
      [55, 80, 'E65100'],
      [105, 80, 'ECEFF1'],
      [130, 80, '4A148C'],
      [55, 95, 'ECEFF1'],
    ];
    for (const [u, v, hex] of expected)
      expect(g5Hex(png, u, v), `(${u}, ${v})`).toBe(hex);
    expect(readJson(join(dir(), 'mapping.json'))['revision']).toBe(revision);
    expect(hashOf(join(dir(), 'mapping.json'))).toBe(hash);
  });

  it('R25.111 — the adaptive minColumnWidth grid, in the MCP PNG', async () => {
    const hash = hashOf(join(dir(), 'mapping.json'));
    const { data, png } = await g5Render('fiel-grade', refs.get('Adaptive')!);
    expect(data).toMatchObject({ width: 400, height: 76, zoom: 1 });
    const expected: [number, number, string][] = [
      [64, 10, '1565C0'],
      [200, 10, '1565C0'],
      [340, 10, '1565C0'],
      [127, 10, '1565C0'],
      [129, 10, 'ECEFF1'],
      [132, 10, 'ECEFF1'],
      [268, 10, 'ECEFF1'],
      [64, 38, '1565C0'],
      [64, 24, 'ECEFF1'],
      [64, 66, '1565C0'],
      [200, 66, 'ECEFF1'],
      [340, 66, 'ECEFF1'],
    ];
    for (const [u, v, hex] of expected)
      expect(g5Hex(png, u, v), `(${u}, ${v})`).toBe(hex);
    expect(hashOf(join(dir(), 'mapping.json'))).toBe(hash);
  });

  it('R25.112 — weights 1, 2 and 1, in the MCP PNG', async () => {
    const hash = hashOf(join(dir(), 'mapping.json'));
    const { data, png } = await g5Render('fiel-grade', refs.get('Weights')!);
    expect(data).toMatchObject({ width: 200, height: 30, zoom: 1 });
    const expected: [number, string][] = [
      [25, 'B3261E'],
      [47, 'B3261E'],
      [53, '1565C0'],
      [100, '1565C0'],
      [147, '1565C0'],
      [153, '1B5E20'],
      [175, '1B5E20'],
    ];
    for (const [u, hex] of expected) expect(g5Hex(png, u, 15), `x ${u}`).toBe(hex);
    expect(hashOf(join(dir(), 'mapping.json'))).toBe(hash);
  });

  it('R25.113 — equal segments by the widest label, in the MCP PNG', async () => {
    const hash = hashOf(join(dir(), 'mapping.json'));
    const { data, png } = await g5Render('fiel-grade', refs.get('Segments')!);
    expect(data).toMatchObject({ width: 300, height: 60 });
    const runs = g5Runs(png, '4FC3F7', 30, 15);
    expect(runs).toHaveLength(3);
    const [a, b, c] = runs as [(typeof runs)[0], (typeof runs)[0], (typeof runs)[0]];
    expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.width - c.width)).toBeLessThanOrEqual(1);
    const ink = g5Ink(png, '4FC3F7', { x: 0, y: 0, width: 300, height: 60 }, 15);
    expect(ink).not.toBeNull();
    // The widest label plus the padding of 4 on each side: well above the narrow labels' own widths.
    expect(a.width).toBeGreaterThan(40);
    expect(Math.abs(a.x - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.x - (a.x + a.width + 4))).toBeLessThanOrEqual(1);
    expect(Math.abs(c.x - (b.x + b.width + 4))).toBeLessThanOrEqual(1);
    expect(c.x + c.width).toBeLessThanOrEqual(290);
    // The three segments share one height.
    const heights = [a, b, c].map(
      (r) =>
        g5Ink(png, '4FC3F7', { x: r.x, y: 0, width: r.width, height: 60 }, 15)!.height,
    );
    expect(new Set(heights).size).toBe(1);
    expect(hashOf(join(dir(), 'mapping.json'))).toBe(hash);
  });

  it('R25.115 — the validation messages', async () => {
    const lib = buildR25Library(root, 'm3-grade-erro');
    const before = snapshot(buildR25Library(root, 'm3-grade'));
    const { data, errors } = await validate('m3-grade-erro');
    expect(data['valid']).toBe(false);
    const where = (e: Issue) => `${e.file ?? ''} ${e.path}: ${e.message}`;
    const lines = errors.map(where);
    expect(errors).toHaveLength(5);
    const has = (file: string, message: string) =>
      expect(
        errors.filter((e) => (e.file ?? '').endsWith(file) && e.message === message),
        lines.join('\n'),
      ).toHaveLength(1);
    has(
      'components/card.json',
      'layout: give exactly one of columns, minColumnWidth, columnWidth, rows, minRowHeight and rowHeight',
    );
    has('components/lazy-column.json', 'span: only valid on a child of a grid layout');
    has(
      'components/lazy-column.json',
      'weight: only valid on a fill child on the main axis of a row or column',
    );
    has(
      'components/navigation-bar.json',
      'repeat.layout: does not combine with direction or gap',
    );
    has('components/navigation-bar.json', 'distribute: not valid with a grid layout');
    expect(errors.filter((e) => (e.file ?? '').endsWith('box.json'))).toEqual([]);
    expect(existsSync(lib)).toBe(true);
    expect(snapshot(join(root, 'm3-grade'))).toEqual(before);
  });

  it('R25.116 — version 3 refuses the new keys', async () => {
    buildR25Library(root, 'm3-grade-v3');
    const before = snapshot(buildR25Library(root, 'm3-grade'));
    const { data, errors } = await validate('m3-grade-v3');
    expect(data['valid']).toBe(false);
    const msg = 'only allowed with formatVersion 4';
    const refused = errors.filter((e) => e.message.includes(msg));
    const lines = refused.map((e) => `${e.file ?? ''} ${e.path}`).join('\n');
    const at = (file: string, path: RegExp) =>
      expect(
        refused.some((e) => (e.file ?? '').endsWith(file) && path.test(e.path)),
        `${file} ${path}\n${lines}`,
      ).toBe(true);
    at('components/card.json', /template\.layout(\.type|\.columns)?$/);
    at('components/box.json', /template\.layout(\.type|\.minColumnWidth)?$/);
    at('components/navigation-bar.json', /repeat.*layout(\.type|\.columns)?$|layout/);
    at('components/card.json', /template\.children\[0\]\.span$/);
    at('components/lazy-column.json', /template\.children\[0\]\.weight$/);
    for (const file of ['card', 'box', 'lazy-column', 'navigation-bar'])
      expect(
        refused.some((e) => (e.file ?? '').endsWith(`components/${file}.json`)),
        file,
      ).toBe(true);
    expect(snapshot(join(root, 'm3-grade'))).toEqual(before);
  });
});

describe('R25.117 to R25.119: intrinsic sizes (CF14)', () => {
  const dir = (): string => join(root, 'fiel-intr');
  const refs = new Map<string, string>();
  let columnRef = '';

  it('R25.117 — the intrinsic-size library validates and version 3 refuses', async () => {
    const lib = buildR25Library(root, 'm3-intr');
    const ok = await validate('m3-intr');
    expect(ok.data['valid']).toBe(true);
    expect(ok.errors).toEqual([]);
    const warnings = withoutFieldOnlyInCode((ok.data['warnings'] ?? []) as Issue[]);
    expect(warnings).toHaveLength(3);
    for (const w of warnings) {
      expect(w.message).toMatch(
        /type "box".*content larger than the box: window \(approximate\)/,
      );
    }
    expect(warnings.filter((w) => (w.file ?? '') === 'components/box.json')).toHaveLength(
      1,
    );
    for (const id of ['card', 'box', 'lazy-column'])
      expect(readJson(join(lib, 'components', `${id}.json`))['formatVersion'], id).toBe(
        4,
      );
    expect(readJson(join(lib, 'components', 'lazy-column.json'))['sizing']['width']).toBe(
      'max-content',
    );
    const before = snapshot(lib);
    buildR25Library(root, 'm3-intr-v3');
    const v3 = await validate('m3-intr-v3');
    expect(v3.data['valid']).toBe(false);
    const msg = 'only allowed with formatVersion 4';
    const refused = v3.errors.filter((e) => e.message.includes(msg));
    const lines = refused.map((e) => `${e.file ?? ''} ${e.path}`).join('\n');
    const at = (file: string, path: RegExp) =>
      expect(
        refused.some((e) => (e.file ?? '').endsWith(file) && path.test(e.path)),
        `${file} ${path}\n${lines}`,
      ).toBe(true);
    at('components/card.json', /template\.children\[0\]\.width$/);
    at('components/card.json', /template\.children\[1\]\.width$/);
    at('components/box.json', /template\.children\[0\]\.children\[0\]\.width$/);
    at('components/box.json', /layout\.wrap$/);
    at('components/lazy-column.json', /sizing\.width$/);
    expect(snapshot(lib)).toEqual(before);
  });

  beforeAll(async () => {
    buildR25Library(root, 'm3-intr');
    expect(
      (await call('create_project', { path: 'fiel-intr', name: 'fiel-intr' })).isError,
    ).toBe(false);
    const container = (name: string, width: number, height: number) => ({
      op: 'add_container',
      name,
      width,
      height,
      background: '#FFFFFF',
    });
    const put = (
      name: string,
      type: string,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => ({
      op: 'create_marking',
      container: name,
      rect: { x, y, width: w, height: h },
      annotation: { type: `material3-compose/${type}` },
    });
    const proposed = await propose(connection, 'fiel-intr', [
      { op: 'apply_specialization', file: 'm3-intr' },
      container('Card', 300, 80),
      put('Card', 'card', 0, 0, 300, 80),
      container('Box', 340, 70),
      put('Box', 'box', 0, 0, 340, 70),
      container('Column', 400, 100),
      put('Column', 'lazy-column', 10, 10, 134, 32),
    ]);
    acceptAllAndApply(dir(), proposed.proposal.id);
    cpSync(
      join(dir(), 'proposals', proposed.proposal.id, 'specs'),
      join(dir(), 'specs'),
      {
        recursive: true,
        force: false,
      },
    );
    const project = await call('get_project', { project: 'fiel-intr' });
    for (const c of project.data['containers'] as { name: string; ref: string }[])
      refs.set(c.name, c.ref);
    const markings = await call('list_markings', { project: 'fiel-intr' });
    const column = (markings.data['markings'] as Doc[]).find(
      (m) => m['container'] === 'Column',
    );
    expect(column).toBeDefined();
    columnRef = column!['ref'] as string;
  }, 120_000);

  it('R25.119 — min-content, max-content and the sizing in the MCP', async () => {
    const hash = hashOf(join(dir(), 'mapping.json'));
    const card = await g5Render('fiel-intr', refs.get('Card')!);
    expect(card.data).toMatchObject({ width: 300, zoom: 1 });
    const area = { x: 0, y: 0, width: 300, height: 80 };
    const cyan = g5Ink(card.png, '4FC3F7', area, 20)!;
    const orange = g5Ink(card.png, 'FFB74D', area, 20)!;
    expect(cyan).not.toBeNull();
    expect(orange).not.toBeNull();
    expect(Math.abs(cyan.width - orange.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(cyan.height - 36)).toBeLessThanOrEqual(2);
    expect(Math.abs(orange.height - 12)).toBeLessThanOrEqual(2);
    expect(Math.abs(cyan.height - 3 * orange.height)).toBeLessThanOrEqual(2 * 3);
    expect(Math.abs(cyan.x - 10)).toBeLessThanOrEqual(2);
    expect(Math.abs(orange.x - (cyan.x + cyan.width + 10))).toBeLessThanOrEqual(2);

    const box = await g5Render('fiel-intr', refs.get('Box')!);
    expect(box.data).toMatchObject({ width: 340, zoom: 1 });
    const bars = [
      ['B3261E', 0],
      ['1565C0', 110],
      ['1B5E20', 220],
    ] as const;
    const area2 = { x: 0, y: 0, width: 340, height: 70 };
    for (const [hex, x] of bars)
      expect(g5Ink(box.png, hex, area2), hex).toEqual({
        x,
        y: 0,
        width: 100,
        height: 20,
      });
    // The lane (320x20+0+0): its own fill shows only in the two gaps of 10, the bars cover the rest.
    const gaps = g5Ink(box.png, 'ECEFF1', area2)!;
    expect(gaps).toEqual({ x: 100, y: 0, width: 120, height: 20 });
    expect(g5Hex(box.png, 105, 10)).toBe('ECEFF1');
    expect(g5Hex(box.png, 215, 10)).toBe('ECEFF1');
    expect(g5Hex(box.png, 319, 10)).toBe('1B5E20');
    expect(g5Hex(box.png, 321, 10)).toBe('FFFFFF');
    expect(g5Hex(box.png, 5, 25)).toBe('FFFFFF');

    const plan = await call('plan_changes', {
      project: 'fiel-intr',
      operations: [{ op: 'fit_marking', marking: columnRef }],
    });
    expect(plan.isError, JSON.stringify(plan.data)).toBe(false);
    expect(plan.data['valid']).toBe(true);
    const summary = (plan.data['summary'] as string[]).join('\n');
    const fit =
      /is already the size of its materialization \((\d+)×(\d+) px at \(10, 10\)\): nothing changes|Fit the marking.*?(\d+)×(\d+) px/s.exec(
        summary,
      );
    expect(fit, summary).not.toBeNull();
    const w = Number(fit![1] ?? fit![3]);
    const h = Number(fit![2] ?? fit![4]);
    expect(Math.abs(w - 134)).toBeLessThanOrEqual(3);
    expect(h).toBe(32);
    expect(hashOf(join(dir(), 'mapping.json'))).toBe(hash);
  });
});
// AT7-END g5

// AT7-BEGIN g6
// R25.124 to R25.135 (stage #4525, phase AT7, group g6): the NODE steps of VL1 (`m3-let`), the test tooltip
// (`m3-ancora`) and the `fill` label in a `hug` frame (`m3-hug`, `m3-hug2`).

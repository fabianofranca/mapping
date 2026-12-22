import { cpSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildR25Library } from '../support/r25Libraries';
import { acceptAllAndApply, propose, readProject } from './proposalSupport';
import {
  root,
  call,
  connection,
  validate,
  readJson,
  snapshot,
  decodeReply,
  probe,
  g6Build,
  g6Ink,
  g6Box,
  g6Near,
  g6bRead,
  g6bOthers,
  startR25Server,
  stopR25Server,
  type Doc,
  type ToolReply,
  type Issue,
} from './r25ScriptSupport';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

// R25.126 to R25.135 of the manual script R25 as tests: R3's tooltip and $anchor.*, the chip hug library, HC5.
// Split from r25Script.test.ts (stage #4717); the shared helpers live in r25ScriptSupport.ts.

// The cases build the R25 library and plan through the MCP: under coverage, idle, on 4 CPUs (2026-12-14)
// R25.135 takes 17.3 s, R25.131 14.7 s and R25.134 9.9 s, so a loaded CI runner passes the 30 s default
// (R25.135 failed with "Test timed out in 30000ms" in 5 CI runs, #5247). 90 s is R25.130's own limit.
vi.setConfig({ testTimeout: 90_000 });

beforeAll(startR25Server, 60_000);

afterAll(stopR25Server);

describe('R25.126 to R25.130: the test tooltip and the $anchor.* (R3)', () => {
  let ancoraDir = '';
  let screenRef = '';
  let anchorProject = '';
  const SIDES = ['top', 'bottom', 'start', 'end'] as const;

  it('R25.126 — build and validate the test tooltip', async () => {
    ancoraDir = buildR25Library(root, 'm3-ancora');
    const { data, errors } = await validate('m3-ancora');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    // the warnings are only the `card` type's fields that the test drawing does not use
    const warnings = withoutFieldOnlyInCode(data['warnings'] as Issue[]);
    expect(warnings.length).toBeGreaterThan(0);
    for (const w of warnings) expect(w.message).toMatch(/not used|unused|does not use/i);
    const got = await call('get_component', {
      path: 'm3-ancora',
      type: 'card',
      include: ['component'],
    });
    expect(got.isError, JSON.stringify(got.data)).toBe(false);
    const component = got.data['component'] as Doc;
    expect(component['anchor']).toEqual({
      side: 'top',
      align: 'center',
      offset: { main: 8, cross: 0 },
    });
    const text = JSON.stringify(component['template']);
    for (const field of ['$anchor.side', '$anchor.x', '$anchor.y'])
      expect(text).toContain(`"${field}"`);
    // Disk
    const card = readJson(join(ancoraDir, 'components/card.json'));
    expect(card['formatVersion']).toBe(4);
    expect(card['anchor']).toBeDefined();
    const original = join('libraries', 'material3-compose', 'components');
    const others = readdirSync(join(ancoraDir, 'components')).filter(
      (f) => f !== 'card.json',
    );
    expect(others).toHaveLength(59);
    for (const file of others)
      expect(readFileSync(join(ancoraDir, 'components', file), 'utf8'), file).toBe(
        readFileSync(join(original, file), 'utf8'),
      );
  });

  it('R25.127 — project, target and the four tooltips', async () => {
    const created = await call('create_project', {
      path: 'fiel-ancora',
      name: 'Faithful anchor',
      root: 'design/mapeamentos',
    });
    // the in-process server has a single root: the `root` argument names the app's, so fall back without it
    const made = created.isError
      ? await call('create_project', { path: 'fiel-ancora', name: 'Faithful anchor' })
      : created;
    expect(made.isError, JSON.stringify(made.data)).toBe(false);
    anchorProject = 'fiel-ancora';
    const dir = join(root, anchorProject);
    const proposed = await propose(connection, anchorProject, [
      { op: 'apply_specialization', file: 'm3-ancora/material3-compose.spec.json' },
      {
        op: 'add_container',
        name: 'Screen',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        container: 'Screen',
        name: 'Target',
        as: '$target',
        rect: { x: 180, y: 130, width: 40, height: 40 },
      },
      ...(
        [
          ['Top', 'top'],
          ['Bottom', 'bottom'],
          ['Left', 'start'],
          ['Right', 'end'],
        ] as const
      ).map(([name, side]) => ({
        op: 'create_marking',
        container: 'Screen',
        name,
        annotation: { type: 'material3-compose/card' },
        anchor: { to: '$target', side },
      })),
    ]);
    // Client
    expect(proposed.valid).toBe(true);
    expect(proposed.created.filter((c) => c.kind === 'marking')).toHaveLength(5);
    expect(proposed.errors ?? []).toEqual([]);
    expect(JSON.stringify(proposed)).not.toContain('component-overflow');
    acceptAllAndApply(dir, proposed.proposal.id);
    cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
      recursive: true,
      force: false,
    });
    // Disk
    const project = readProject(dir);
    const byName = (name: string) => project.markings.find((m) => m.name === name)!;
    const target = byName('Target');
    expect(target.rect).toEqual({ x: 180, y: 130, width: 40, height: 40 });
    expect((target as Doc)['anchor'] ?? null).toBeNull();
    const expected: Record<string, [number, number, string]> = {
      Top: [160, 82, 'top'],
      Bottom: [160, 178, 'bottom'],
      Left: [92, 130, 'start'],
      Right: [228, 130, 'end'],
    };
    for (const [name, [x, y, side]] of Object.entries(expected)) {
      const marking = byName(name) as Doc;
      expect(marking['rect'], name).toEqual({ x, y, width: 80, height: 40 });
      expect(marking['anchor'], name).toEqual({ to: target.id, side });
    }
    for (const m of project.markings) expect((m as Doc)['parentId'] ?? null).toBeNull();
    const projectData = await call('get_project', { project: anchorProject });
    screenRef = (projectData.data['containers'] as Doc[]).find(
      (c) => c['name'] === 'Screen',
    )!['ref'] as string;
  });

  it('R25.128 — the arrow on the four sides, in the MCPs PNG', async () => {
    const dir = join(root, anchorProject);
    const before = snapshot(dir);
    const reply = await call('render_container', {
      project: anchorProject,
      ref: screenRef,
      zoom: 1,
      drawingMode: 'light',
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([400, 300]);
    const at = (x: number, y: number) => probe(png, 0, 1, x, y).hex;
    // arrows
    expect(at(200, 118)).toBe('E65100'); // Top
    expect(at(200, 182)).toBe('E65100'); // Bottom
    expect(at(168, 150)).toBe('E65100'); // Left
    expect(at(232, 150)).toBe('E65100'); // Right
    // bodies
    expect(at(170, 100)).toBe('1565C0');
    expect(at(200, 200)).toBe('1565C0');
    expect(at(110, 150)).toBe('1565C0');
    expect(at(270, 150)).toBe('1565C0');
    // only one arrow per tooltip
    expect(at(200, 86)).toBe('1565C0');
    expect(at(200, 214)).toBe('1565C0');
    // the background and the target
    expect(at(50, 50)).toBe('FFFFFF');
    expect(at(200, 150)).toBe('FFFFFF');
    expect(snapshot(dir)).toEqual(before);
    expect(SIDES).toHaveLength(4);
  });

  it('R25.130 — the version and name errors', async () => {
    const before = snapshot(ancoraDir);
    const v3 = buildR25Library(root, 'm3-ancora-v3');
    expect(v3).toContain('m3-ancora-v3');
    const bad = await validate('m3-ancora-v3');
    expect(bad.data['valid']).toBe(false);
    expect(bad.errors).toHaveLength(13);
    expect(bad.errors.every((e) => e.file === 'components/card.json')).toBe(true);
    expect(
      bad.errors.every((e) => e.message.includes('only allowed with formatVersion 4')),
    ).toBe(true);
    const paths = bad.errors.map((e) => e.path);
    expect(paths).toContain('anchor');
    expect(paths).toContain('template.children[0].anchors.left');
    expect(paths).toContain('template.children[0].anchors.top');
    expect(paths.some((p) => /\$switch/.test(p))).toBe(true);
    expect(paths.some((p) => /\$sub/.test(p))).toBe(true);
    expect(paths.some((p) => /\$field/.test(p))).toBe(true);

    buildR25Library(root, 'm3-ancora-nome');
    const nome = await validate('m3-ancora-nome');
    expect(nome.data['valid']).toBe(false);
    expect(nome.errors.every((e) => e.file === 'components/card.json')).toBe(true);
    const lines = nome.errors.map((e) => `${e.path}: ${e.message}`);
    expect(lines.some((l) => l.includes('field does not exist: $anchor.foo'))).toBe(true);
    expect(lines).toContain(
      'anchor.align: expected one of: start, center, end, corner-start, corner-end',
    );

    const original = await validate('m3-ancora');
    expect(original.data['valid']).toBe(true);
    expect(snapshot(ancoraDir)).toEqual(before);
  }, 90_000);
});

describe('R25.134 to R25.135: a fill label in a hug frame (HC5)', () => {
  const noRect = (container: string, name: string, values: Doc) => ({
    op: 'create_marking',
    container,
    name,
    annotation: { type: 'material3-compose/chip', values },
  });
  const sizes = (reply: ToolReply): string[] =>
    (reply.data['summary'] as string[]).map((line) => /(\d+×\d+)/.exec(line)?.[1] ?? '');
  const LONG = 'a'.repeat(40);

  it('R25.134 — the label inside the chip, in the MCPs PNG', async () => {
    buildR25Library(root, 'm3-hug');
    const labels = ['Ok', 'Settings', LONG];
    // the widths the app step leaves on disk, here from the creation without a rect (the MCP's measurer)
    const build = async (ops: unknown[]) =>
      g6Build('fiel-hug', 'm3-hug', [
        {
          op: 'add_container',
          name: 'Hug',
          width: 400,
          height: 200,
          background: '#FFFFFF',
        },
        ...ops,
      ]);
    const planned = await build(
      labels.map((l, i) => noRect('Hug', ['Short', 'Medium', 'Long'][i]!, { label: l })),
    );
    const placed = readProject(planned.dir).markings;
    expect(placed.map((m) => m.rect.width)).toEqual([96, 108, 136]);
    const dir = planned.dir;
    // the app places them at (20, 10), (20, 60) and (20, 110): the batch's own positions are moved there
    // with a `rect` of the same size (only a position)
    const listed = await call('list_markings', { project: 'fiel-hug' });
    const moved = await propose(
      connection,
      'fiel-hug',
      placed.map((m, i) => ({
        op: 'update_marking',
        marking: (listed.data['markings'] as Doc[]).find((x) => x['name'] === m.name)![
          'ref'
        ],
        rect: { x: 20, y: 10 + 50 * i, width: m.rect.width, height: 40 },
      })),
    );
    acceptAllAndApply(dir, moved.proposal.id);
    const hugRef = (planned.refs['containers'] as Doc[])[0]!['ref'] as string;
    const before = snapshot(dir);
    const reply = await call('render_container', {
      project: 'fiel-hug',
      ref: hugRef,
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([400, 200]);
    const rects = ['Short', 'Medium', 'Long'].map(
      (n) => readProject(dir).markings.find((m) => m.name === n)!.rect,
    );
    expect(rects.map((r) => r.y)).toEqual([10, 60, 110]);
    // Boxes: as wide as each marking's rect
    rects.forEach((rect, i) => {
      const box = g6Box(png, 10 + 50 * i);
      expect(box).toMatchObject({ w: rect.width, h: 40, x: 20, y: 0 });
    });
    // Label ink
    const ink = [10, 60, 110].map((y) => g6Ink(png, 64, y, 112, 40)!);
    const want = [
      { w: 16, h: 10, x: 1, y: 15 },
      { w: 49, h: 13, x: 1, y: 15 },
      { w: 73, h: 8, x: 1, y: 17 },
    ];
    ink.forEach((box, i) => {
      for (const k of ['w', 'h', 'x', 'y'] as const) g6Near(box[k], want[i]![k], 3);
    });
    expect(ink[2]!.x + ink[2]!.w).toBeLessThanOrEqual(80); // cut: inside the chip
    expect(snapshot(dir)).toEqual(before);
  });

  it('R25.135 — two fill labels side by side: none cut (the two case)', async () => {
    buildR25Library(root, 'm3-hug2');
    const pairs = [
      ['Ok', 'Ok'],
      ['Open', 'Edit'],
      ['Settings', 'Ok'],
    ] as const;
    expect(
      (await call('create_project', { path: 'fiel-hug2', name: 'fiel-hug2' })).isError,
    ).toBe(false);
    const dir0 = join(root, 'fiel-hug2');
    // Plan
    const operations = [
      { op: 'apply_specialization', file: 'm3-hug2' },
      {
        op: 'add_container',
        name: 'Two',
        width: 400,
        height: 200,
        background: '#FFFFFF',
      },
      ...pairs.map(([label, leadingIconContentDescription], i) =>
        noRect('Two', `Chip ${i}`, { label, leadingIconContentDescription }),
      ),
    ];
    const plan = await call('plan_changes', { project: 'fiel-hug2', operations });
    expect(plan.data['valid']).toBe(true);
    const created = (plan.data['summary'] as string[]).filter((line) =>
      line.includes('initial size of the component'),
    );
    expect(created).toHaveLength(3);
    expect(sizes({ ...plan, data: { summary: created } })).toEqual([
      '98×40',
      '130×40',
      '136×40',
    ]);
    expect(readJson(join(dir0, 'mapping.json'))['revision']).toBe(0);
    // The project the app step leaves: the three chips at the planned widths
    const proposed = await propose(connection, 'fiel-hug2', operations);
    acceptAllAndApply(dir0, proposed.proposal.id);
    cpSync(join(dir0, 'proposals', proposed.proposal.id, 'specs'), join(dir0, 'specs'), {
      recursive: true,
      force: false,
    });
    const chips = readProject(dir0).markings;
    const widths = [98, 130, 136];
    expect(chips.map((m) => m.rect.width)).toEqual(widths);
    expect(chips.every((m) => m.rect.height === 40)).toBe(true);
    // the app places them at (20, 10), (20, 60), (20, 110); here the batch gives its own positions, so
    // re-place them to the step's rows before drawing (a `rect` of the same size is only a position)
    const listed = await call('list_markings', { project: 'fiel-hug2' });
    const refOf = (name: string) =>
      (listed.data['markings'] as Doc[]).find((m) => m['name'] === name)![
        'ref'
      ] as string;
    const move = await propose(
      connection,
      'fiel-hug2',
      chips.map((m, i) => ({
        op: 'update_marking',
        marking: refOf(m.name!),
        rect: { x: 20, y: 10 + 50 * i, width: widths[i]!, height: 40 },
      })),
    );
    acceptAllAndApply(dir0, move.proposal.id);
    const project = await call('get_project', { project: 'fiel-hug2' });
    const twoRef = (project.data['containers'] as Doc[])[0]!['ref'] as string;
    const before = snapshot(dir0);
    const reply = await call('render_container', {
      project: 'fiel-hug2',
      ref: twoRef,
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([400, 200]);
    [10, 60, 110].forEach((y, i) => {
      expect(g6Box(png, y)).toMatchObject({ w: widths[i]!, h: 40, x: 20, y: 0 });
    });
    const label = (i: number, second: boolean) => {
      const L = Math.floor((widths[i]! - 64) / 2);
      return g6Ink(png, second ? 72 + L : 64, 10 + 50 * i, L, 40)!;
    };
    g6Near(label(0, false).w, 16, 3);
    g6Near(label(0, true).w, 16, 3);
    g6Near(label(1, false).w, 32, 3);
    g6Near(label(1, true).w, 22, 3);
    g6Near(label(2, false).w, 32, 3); // Settings cut at the 136 cap (its content is 49)
    expect(label(2, false).w).toBeLessThan(49);
    g6Near(label(2, true).w, 16, 3); // Ok whole
    expect(snapshot(dir0)).toEqual(before);
  });
});
// AT7-END g6

// AT7-BEGIN g2b
// R25.75, R25.77, R25.79, R25.81 and R25.89 (stage #4525, phase AT7, group g2b): the libraries `m3-rot`, `m3-sombras`
// and `m3-just` and their PNGs through the MCP, in the project the app step leaves (`Screens` of 340 x 160 and the Card
// at (20, 20), 300 x 120).

describe('R25.131 and R25.133: the chip hug library and the MCP numbers', () => {
  const HUG_WARNING = {
    file: 'material3-compose.spec.json',
    path: 'layers[2].annotationTypes[7].fields[4]',
    severity: 'warning',
  };

  it('R25.131 — build and validate m3-hug and m3-hug2', async () => {
    const tokens = buildR25Library(root, 'm3-tokens');
    const dir = buildR25Library(root, 'm3-hug');
    buildR25Library(root, 'm3-hug2');
    for (const id of ['m3-hug', 'm3-hug2']) {
      const reply = await call('validate_library', { path: id });
      expect(reply.isError, id).toBe(false);
      expect(reply.data['valid'], id).toBe(true);
      expect(reply.data['errors'], id).toEqual([]);
      expect(reply.data['summary'], id).toMatchObject({ types: 61, components: 60 });
      // The test drawing of `m3-hug2` also draws the chip's `leadingIconContentDescription` (a `codeOnly` field since F1 of
      // #5492): that `library.codeOnlyDrawn` is the fixture's, not what this step checks.
      const warnings = withoutFieldOnlyInCode(reply.data['warnings'] as Issue[]).filter(
        (w) => !w.message.includes('is marked codeOnly but the drawing'),
      );
      expect(warnings, id).toHaveLength(1);
      expect(warnings[0], id).toMatchObject(HUG_WARNING);
      expect(warnings[0]!.message).toContain('"interaction"');
      expect(warnings[0]!.message).toContain('not used by the drawing');
      expect(JSON.stringify(reply.data), id).not.toMatch(/fill inside hug/);
    }
    const got = await call('get_component', {
      path: 'm3-hug',
      type: 'chip',
      include: ['component'],
    });
    expect(got.isError, JSON.stringify(got.data)).toBe(false);
    const component = got.data['component'] as Doc;
    expect(component['formatVersion']).toBe(4);
    expect(component['sizing']).toEqual({ width: 'hug' });
    expect(component['minSize']).toEqual({ width: 96, height: 40 });
    const template = component['template'] as Doc;
    expect(template['minWidth']).toBe(96);
    expect(template['maxWidth']).toBe(136);
    expect(template['layout'].type).toBe('row');
    const labels = (template['children'] as Doc[]).filter((c) => c['type'] === 'text');
    expect(labels).toHaveLength(1);
    expect(labels[0]!['width']).toBe('fill');
    // Disk
    const chip = g6bRead(dir, 'chip.json');
    expect(chip['formatVersion']).toBe(4);
    expect(chip['sizing']).toEqual({ width: 'hug' });
    expect(chip['template'].children.find((c: Doc) => c['type'] === 'text').width).toBe(
      'fill',
    );
    expect(g6bOthers(dir, 'chip.json')).toEqual(g6bOthers(tokens, 'chip.json'));
    expect(Object.keys(g6bOthers(dir, 'chip.json'))).toHaveLength(59);
  });

  it('R25.133 — fit_marking and the creation without rect, the same numbers in the MCP', async () => {
    buildR25Library(root, 'm3-hug');
    const labels = ['Ok', 'Settings', 'a'.repeat(40)];
    const names = ['Short', 'Medium', 'Long'];
    // the fiel-hug project as the app leaves it after R25.132, built through a proposal
    const built = await g6Build('fiel-hug-g6b', 'm3-hug', [
      {
        op: 'add_container',
        name: 'Hug',
        width: 400,
        height: 200,
        background: '#FFFFFF',
      },
      ...labels.map((label, i) => ({
        op: 'create_marking',
        container: 'Hug',
        name: names[i],
        annotation: { type: 'material3-compose/chip', values: { label } },
      })),
    ]);
    const listed0 = await call('list_markings', { project: 'fiel-hug-g6b' });
    const placed = readProject(built.dir).markings;
    const moved = await propose(
      connection,
      'fiel-hug-g6b',
      placed.map((m) => ({
        op: 'update_marking',
        marking: (listed0.data['markings'] as Doc[]).find((x) => x['name'] === m.name)![
          'ref'
        ],
        rect: {
          x: 20,
          y: 10 + 50 * names.indexOf(m.name ?? ''),
          width: m.rect.width,
          height: 40,
        },
      })),
    );
    acceptAllAndApply(built.dir, moved.proposal.id);
    expect(placed).toHaveLength(3);
    const rects = names.map(
      (n) => readProject(built.dir).markings.find((m) => m.name === n)!.rect,
    );
    expect(rects.map((r) => [r.x, r.y, r.width, r.height])).toEqual([
      [20, 10, 96, 40],
      [20, 60, 108, 40],
      [20, 110, 136, 40],
    ]);

    const listed = await call('list_markings', { project: 'fiel-hug-g6b' });
    const ref = (name: string) =>
      (listed.data['markings'] as Doc[]).find((m) => m['name'] === name)![
        'ref'
      ] as string;
    const before = snapshot(built.dir);
    const revisionBefore = readProject(built.dir).revision;
    const operations = [
      ...names.map((n) => ({ op: 'fit_marking', marking: ref(n) })),
      ...labels.map((label, i) => ({
        op: 'create_marking',
        container: 'Hug',
        name: ['New short', 'New medium', 'New long'][i],
        annotation: { type: 'material3-compose/chip', values: { label } },
      })),
    ];
    const plan = await call('plan_changes', { project: 'fiel-hug-g6b', operations });
    expect(plan.isError, JSON.stringify(plan.data)).toBe(false);
    expect(plan.data['valid']).toBe(true);
    expect(plan.data['errors'] ?? []).toEqual([]);
    expect(plan.data['revision']).toBe(revisionBefore);
    const summary = plan.data['summary'] as string[];
    const fits = summary.filter((l) =>
      /already the size of its materialization|Fit the marking/.test(l),
    );
    expect(fits).toHaveLength(3);
    const fit = (name: string) => fits.find((l) => l.includes(`"Hug › ${name}"`))!;
    expect(fit('Short')).toContain(
      'is already the size of its materialization (96×40 px at (20, 10)): nothing changes',
    );
    expect(fit('Long')).toContain(
      'is already the size of its materialization (136×40 px at (20, 110)): nothing changes',
    );
    expect(fit('Medium')).toMatch(
      /is already the size of its materialization \(108×40 px at \(20, 60\)\): nothing changes|to its materialization: 108×40 px at \(20, 60\) → (105|106|107|109|110|111)×40 px/,
    );
    const created = summary.filter((l) => l.includes('initial size of the component'));
    expect(created).toHaveLength(3);
    expect(created.map((l) => /(\d+×\d+)/.exec(l)?.[1])).toEqual([
      '96×40',
      '108×40',
      '136×40',
    ]);
    created.forEach((line, i) =>
      expect(line).toContain(['New short', 'New medium', 'New long'][i]!),
    );
    // Disk: a plan writes nothing
    expect(snapshot(built.dir)).toEqual(before);
    expect(readProject(built.dir).revision).toBe(revisionBefore);
  });
});
// AT7-END g6b

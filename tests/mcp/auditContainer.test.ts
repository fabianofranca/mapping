import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DESIGN_CHECKS } from '../../src/model/design/audit';
import { MUST_SHOULD_SENTENCE } from '../../src/model/design/guideText';
import {
  SCREEN_LIBRARIES,
  retargetPatterns,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { acceptAllAndApply, errorOf, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// `audit_container` (stage #3587, DA5, decisions 18, 19, 21 and 24), through the MCP as an agent uses it: the
// audit of a container on disk, of a batch (`operationsFile`, with `$alias`), of an open proposal and of a batch over
// a proposal, in the modes of the library, on both shared test libraries.

type Json = Record<string, unknown>;

interface Marking {
  ref: string;
  name: string;
  alias?: string;
  provisional?: true;
}

interface Finding {
  check: string;
  rule: string;
  severity: 'must' | 'should';
  markings: Marking[];
  annotation?: string;
  measured: Json;
  expected: Json;
  basis?: string;
  drawingModes?: Record<string, string>[];
  message: string;
  hint: string;
}

interface Skip {
  check: string;
  rule: string;
  reason: string;
  message: string;
  spec?: string;
  libraryReason?: string;
}

interface Audit {
  ref: string;
  name: string;
  alias?: string;
  provisional?: true;
  preview?: { proposal?: string; operations?: number; revision: number };
  size: { width: number; height: number };
  density: number;
  classes: Record<string, string>;
  library: { spec: string | null; basis: Record<string, string> };
  drawingModes: Record<string, string>[];
  counts: { must: number; should: number; checks: Record<string, number> };
  findings: Finding[];
  more: number;
  skipped: Skip[];
  hint: string;
}

let root: string;
let mcp: Connection;
let counter = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-audit-container-'));
  mkdirSync(join(root, 'specializations'));
  mkdirSync(join(root, 'batches'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

const audit = async (args: Json): Promise<Audit> =>
  ok(await mcp.call<Audit>('audit_container', args));

const failure = async (args: Json) => errorOf(await mcp.call('audit_container', args));

const readOps = (file: string): unknown[] =>
  JSON.parse(readFileSync(file, 'utf8')) as unknown[];

/** Writes a batch inside the root and returns its absolute path (`operationsFile`). */
function batchFile(ops: unknown[]): string {
  const file = join(root, 'batches', `batch-${++counter}.json`);
  writeFileSync(file, JSON.stringify(ops));
  return file;
}

/** A new project with the library applied (the package files copied next to the spec, as the session does). */
async function projectWith(lib: ScreenLibrary): Promise<{ name: string; dir: string }> {
  const name = `audit-${++counter}`;
  ok(await mcp.call('create_project', { path: `projetos/${name}`, name, notes: false }));
  const proposed = await propose(mcp, name, [
    { op: 'apply_specialization', file: `specializations/${lib.id}` },
  ]);
  expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
  const dir = join(root, 'projetos', name);
  acceptAllAndApply(dir, proposed.proposal.id);
  cpSync(join(root, 'specializations', lib.id), join(dir, 'specs', lib.id), {
    recursive: true,
    force: false,
  });
  return { name, dir };
}

/** A project with the library applied and the Team screen applied: the containers it created, by reference. */
async function teamProject(
  lib: ScreenLibrary,
): Promise<{ name: string; containers: string[] }> {
  const { name, dir } = await projectWith(lib);
  const proposed = await propose(mcp, name, readOps(lib.screens.team));
  expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
  acceptAllAndApply(dir, proposed.proposal.id);
  return {
    name,
    containers: proposed.created.filter((c) => c.kind === 'container').map((c) => c.ref!),
  };
}

const countByCheck = (findings: readonly { check: string }[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.check] = (counts[f.check] ?? 0) + 1;
  return counts;
};

const CODES = DESIGN_CHECKS.map((c) => c.code);
const NINE = CODES.slice(0, 9);

describe.each(SCREEN_LIBRARIES)('audit_container on the Team screen of $id', (lib) => {
  const rich = lib.id === 'ui';

  it('answers with the shape of decision 18 and the sentence of decision 21', async () => {
    const { name, containers } = await teamProject(lib);
    const a = await audit({ ref: containers[0], project: name });
    expect(Object.keys(a).sort()).toEqual(
      [
        'classes',
        'counts',
        'density',
        'drawingModes',
        'findings',
        'hint',
        'library',
        'more',
        'name',
        'ref',
        'size',
        'skipped',
      ].sort(),
    );
    expect(a.ref).toBe(containers[0]);
    expect(a.name).toBe('Team');
    expect(a.size).toEqual({ width: lib.id === 'ui' ? 360 : 1280, height: 800 });
    expect(a.density).toBe(1);
    expect(a.library.spec).toBe(lib.id);
    expect(Object.keys(a.library.basis).sort()).toEqual([
      'actions.primary',
      'spacing.scale',
      'spacing.screenMargin',
      'typography.roles',
    ]);
    expect(a.hint).toBe(MUST_SHOULD_SENTENCE);
    expect(a.more).toBe(0);
    expect(a.preview).toBeUndefined();
  });

  it(
    rich
      ? 'gives no finding of the nine checks, reading both modes of the library'
      : 'gives the pinned list of findings of its crowded edges',
    async () => {
      const { name, containers } = await teamProject(lib);
      const a = await audit({ ref: containers[0], project: name });
      if (rich) {
        expect(a.findings.filter((f) => NINE.includes(f.check))).toEqual([]);
        expect(a.counts).toEqual({ must: 0, should: 0, checks: {} });
        expect(a.drawingModes).toEqual([{ theme: 'light' }, { theme: 'dark' }]);
        expect(a.skipped).toEqual([]);
        expect(a.library.basis['spacing.scale']).toBe('declared');
        return;
      }
      // The small gray copy the library's own component draws is also drawn alone: it is the library's.
      expect(countByCheck(a.findings)).toEqual({
        'contrast-low': 4,
        'spacing-proximity': 1,
        'edge-crowded': 7,
      });
      // `must` before `should`, then the order of the checks.
      expect(a.findings.map((f) => f.severity)).toEqual([
        ...Array(4).fill('must'),
        ...Array(8).fill('should'),
      ]);
      expect(a.counts).toEqual({
        must: 4,
        should: 8,
        checks: {
          'spacing-proximity': 1,
          'edge-crowded': 7,
          'contrast-low': 4,
        },
      });
      expect(a.drawingModes).toEqual([{}]);
      const edge = a.findings.find((f) => f.check === 'edge-crowded')!;
      expect(edge.rule).toBe('spacing.screen-margin');
      expect(edge.measured).toMatchObject({ distance: 8 });
      expect(edge.expected).toEqual({ margin: 24 });
      expect(edge.basis).toBe('default');
      expect(edge.markings[0]!.ref).toMatch(/^mapping:\/\//);
      expect(typeof edge.markings[0]!.name).toBe('string');
      expect(a.library.basis['spacing.screenMargin']).toBe('default');
    },
  );
});

describe('audit_container on disk, called twice', () => {
  it('gives the same answer from the memo, and a pinned mode or a narrowed list is its own entry', async () => {
    const lib = SCREEN_LIBRARIES[0]!;
    const { name, containers } = await teamProject(lib);
    const first = await audit({ ref: containers[0], project: name });
    const second = await audit({ ref: containers[0], project: name });
    expect(second).toEqual(first);
    const dark = await audit({ ref: containers[0], project: name, drawingMode: 'dark' });
    expect(dark.drawingModes).toEqual([{ theme: 'dark' }]);
    const narrowed = await audit({
      ref: containers[0],
      project: name,
      checks: ['edge-crowded'],
    });
    expect(narrowed.drawingModes).toEqual([{ theme: 'light' }]);
    expect(await audit({ ref: containers[0], project: name })).toEqual(first);
    // `checks: []` and no `checks` are different questions: an empty list runs no check at all.
    const none = await audit({ ref: containers[0], project: name, checks: [] });
    expect(none.skipped).toEqual([]);
    expect(none.counts).toEqual({ must: 0, should: 0, checks: {} });
    expect(await audit({ ref: containers[0], project: name })).toEqual(first);
  });
});

describe.each(SCREEN_LIBRARIES)('audit_container on a design batch of $id', (lib) => {
  const rich = lib.id === 'ui';

  it('audits the batch through operationsFile with a $alias, writing nothing', async () => {
    const { name, dir } = await projectWith(lib);
    const before = readFileSync(join(dir, 'mapping.json'), 'utf8');
    const a = await audit({
      ref: '$spacing',
      project: name,
      operationsFile: batchFile(readOps(lib.screens.design)),
    });
    expect(readFileSync(join(dir, 'mapping.json'), 'utf8')).toBe(before);
    expect(a.alias).toBe('$spacing');
    expect(a.provisional).toBe(true);
    expect(a.preview).toMatchObject({ operations: expect.any(Number) });
    expect(a.name).toBe('Team — spacing');
    expect(a.library.spec).toBe(lib.id);
    expect(countByCheck(a.findings.filter((f) => NINE.includes(f.check)))).toEqual({
      'spacing-off-scale': 1,
      'spacing-inconsistent': 1,
      'spacing-proximity': 1,
      'edge-crowded': 1,
      'alignment-near-miss': 1,
      'primary-action-count': 1,
    });
    for (const f of a.findings) {
      expect(f.markings.length).toBeGreaterThan(0);
      for (const m of f.markings) {
        expect(m.provisional).toBe(true);
        expect(m.ref).toMatch(/^mapping:\/\//);
      }
      expect(typeof f.message).toBe('string');
      expect(typeof f.hint).toBe('string');
    }
    const off = a.findings.find((f) => f.check === 'spacing-off-scale')!;
    expect(off.measured).toEqual({ gap: rich ? 10 : 4, axis: 'vertical', count: 1 });
    expect(off.basis).toBe(rich ? 'declared' : 'components');
    expect(off.markings.map((m) => m.alias)).toEqual(['$s_off_a', '$s_off_b']);
    expect(a.counts.should).toBeGreaterThanOrEqual(6);
  });

  it('gives the text findings of the text container, and the contrast one lists the modes it fails in', async () => {
    const { name } = await projectWith(lib);
    const a = await audit({
      ref: '$text',
      project: name,
      operationsFile: batchFile(readOps(lib.screens.design)),
    });
    const contrast = a.findings.filter((f) => f.check === 'contrast-low');
    expect(contrast).toHaveLength(1);
    expect(contrast[0]!.severity).toBe('must');
    expect(contrast[0]!.drawingModes).toEqual(
      rich ? [{ theme: 'light' }, { theme: 'dark' }] : [{}],
    );
    expect(a.findings[0]!.check).toBe('contrast-low');
    expect(a.drawingModes).toEqual(rich ? [{ theme: 'light' }, { theme: 'dark' }] : [{}]);
  });

  it('audits an open proposal, and a batch over it', async () => {
    const { name, dir } = await projectWith(lib);
    const proposed = await propose(mcp, name, readOps(lib.screens.design));
    expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
    const spacing = proposed.created.find((c) => c.kind === 'container')!.ref!;
    const before = readFileSync(join(dir, 'mapping.json'), 'utf8');
    const viaProposal = await audit({
      ref: spacing,
      project: name,
      proposal: proposed.proposal.ref,
    });
    expect(viaProposal.preview).toMatchObject({ proposal: proposed.proposal.ref });
    expect(viaProposal.provisional).toBeUndefined();
    expect(
      countByCheck(viaProposal.findings.filter((f) => NINE.includes(f.check))),
    ).toMatchObject({
      'spacing-off-scale': 1,
      'edge-crowded': 1,
    });
    // A batch over the proposal: one more container, cited by its alias.
    const over = await audit({
      ref: '$extra',
      proposal: proposed.proposal.ref,
      operationsFile: batchFile([
        {
          op: 'add_container',
          as: '$extra',
          name: 'Extra',
          width: 360,
          height: 400,
          background: '#FFFFFF',
        },
      ]),
    });
    expect(over.alias).toBe('$extra');
    expect(over.provisional).toBe(true);
    expect(over.skipped.map((s) => s.reason)).toContain('no-instances');
    expect(readFileSync(join(dir, 'mapping.json'), 'utf8')).toBe(before);
  });
});

describe('audit_container, modes, checks and limit (rich library)', () => {
  const lib = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

  it('reads a pinned mode alone, as a render with drawingMode does', async () => {
    const { name } = await projectWith(lib);
    const file = batchFile(readOps(lib.screens.design));
    const dark = await audit({
      ref: '$text',
      project: name,
      operationsFile: file,
      drawingMode: 'dark',
    });
    expect(dark.drawingModes).toEqual([{ theme: 'dark' }]);
    const asMap = await audit({
      ref: '$text',
      project: name,
      operationsFile: file,
      drawingMode: { theme: 'dark' },
    });
    expect(asMap.drawingModes).toEqual([{ theme: 'dark' }]);
    expect(asMap.findings.map((f) => f.check)).toEqual(dark.findings.map((f) => f.check));
    const err = await failure({
      ref: '$text',
      project: name,
      operationsFile: file,
      drawingMode: 'neon',
    });
    expect(err.code).toBe('invalid-arguments');
    expect(err).toHaveProperty('drawingAxes');
  });

  it('narrows the audit with checks, and an unknown code lists the twelve', async () => {
    const { name } = await projectWith(lib);
    const file = batchFile(readOps(lib.screens.design));
    const a = await audit({
      ref: '$spacing',
      project: name,
      operationsFile: file,
      checks: ['edge-crowded'],
    });
    expect(a.findings.map((f) => f.check)).toEqual(['edge-crowded']);
    expect(a.counts).toEqual({ must: 0, should: 1, checks: { 'edge-crowded': 1 } });
    const err = await failure({
      ref: '$spacing',
      project: name,
      operationsFile: file,
      checks: ['edge-crowded', 'nope'],
    });
    expect(err.code).toBe('invalid-arguments');
    expect(err.message).toContain('nope');
    expect(err.checks).toEqual(CODES);
    expect(CODES).toHaveLength(14);
  });

  it('cuts the findings at limit and counts the rest in more, with counts over every finding', async () => {
    const { name } = await projectWith(lib);
    const file = batchFile(readOps(lib.screens.design));
    const all = await audit({ ref: '$spacing', project: name, operationsFile: file });
    expect(all.findings.length).toBeGreaterThan(2);
    const some = await audit({
      ref: '$spacing',
      project: name,
      operationsFile: file,
      limit: 2,
    });
    // A preview mints new ids on every call, so the findings are compared by what they say, not by reference.
    const shape = (list: Finding[]) =>
      list.map((f) => [f.check, f.measured, f.markings.map((m) => m.alias)]);
    expect(shape(some.findings)).toEqual(shape(all.findings.slice(0, 2)));
    expect(some.more).toBe(all.findings.length - 2);
    expect(some.counts).toEqual(all.counts);
    for (const limit of [0, 201, 1.5]) {
      const err = await failure({
        ref: '$spacing',
        project: name,
        operationsFile: file,
        limit,
      });
      expect(err.code).toBe('invalid-arguments');
    }
  });

  it('answers with the skip of a library that turned a rule off, with its reason', async () => {
    const copy = join(root, 'specializations', 'ui-off');
    cpSync(resolve(lib.dir), copy, { recursive: true });
    const specFile = join(copy, lib.specFile);
    const spec = JSON.parse(readFileSync(specFile, 'utf8')) as Json;
    spec.id = 'ui-off';
    const design = spec.design as { rules: Json[] };
    design.rules.push({
      overrides: 'alignment.near-miss',
      off: true,
      reason: 'the grid is optical',
    });
    writeFileSync(specFile, JSON.stringify(spec, null, 2));
    retargetPatterns(copy, lib.id, 'ui-off');
    const name = `audit-${++counter}`;
    ok(
      await mcp.call('create_project', { path: `projetos/${name}`, name, notes: false }),
    );
    const proposed = await propose(mcp, name, [
      { op: 'apply_specialization', file: 'specializations/ui-off' },
    ]);
    const dir = join(root, 'projetos', name);
    acceptAllAndApply(dir, proposed.proposal.id);
    cpSync(copy, join(dir, 'specs', 'ui-off'), { recursive: true, force: false });
    const ops = readOps(lib.screens.design).map((op) =>
      JSON.stringify(op).replaceAll('ui/', 'ui-off/'),
    );
    const a = await audit({
      ref: '$spacing',
      project: name,
      operationsFile: batchFile(ops.map((o) => JSON.parse(o) as unknown)),
    });
    const skip = a.skipped.find((s) => s.check === 'alignment-near-miss')!;
    expect(skip).toMatchObject({
      rule: 'alignment.near-miss',
      reason: 'off',
      spec: 'ui-off',
      libraryReason: 'the grid is optical',
    });
    expect(a.findings.some((f) => f.check === 'alignment-near-miss')).toBe(false);
  });
});

describe('audit_container, the inputs it refuses', () => {
  const lib = SCREEN_LIBRARIES[0]!;

  it('answers a container with no instance with empty findings and the no-instances skip', async () => {
    const { name } = await projectWith(lib);
    const a = await audit({
      ref: '$empty',
      project: name,
      operationsFile: batchFile([
        {
          op: 'add_container',
          as: '$empty',
          name: 'Empty',
          width: 100,
          height: 100,
          background: '#FFFFFF',
        },
      ]),
    });
    expect(a.findings).toEqual([]);
    expect(a.counts).toEqual({ must: 0, should: 0, checks: {} });
    expect(a.skipped).toHaveLength(14);
    expect(new Set(a.skipped.map((s) => s.reason))).toEqual(new Set(['no-instances']));
    expect(a.skipped.map((s) => s.check)).toEqual(CODES);
  });

  it('refuses a marking reference with the error render_container gives', async () => {
    const { name, dir } = await projectWith(lib);
    const proposed = await propose(mcp, name, readOps(lib.screens.team));
    acceptAllAndApply(dir, proposed.proposal.id);
    const marking = proposed.created.find((c) => c.kind === 'marking')!.ref!;
    const err = await failure({ ref: marking, project: name });
    const render = errorOf(
      await mcp.call('render_container', { ref: marking, project: name }),
    );
    expect(err.code).toBe(render.code);
    expect(err.message).toBe(render.message);
  });

  it('refuses without a project or reference the same way render_container does', async () => {
    const err = await failure({ ref: 'mapping://nope/i/00000000' });
    const render = errorOf(
      await mcp.call('render_container', { ref: 'mapping://nope/i/00000000' }),
    );
    expect(err.code).toBe(render.code);
  });
});

describe('audit_container, the overlap check (stage #3637, C1)', () => {
  const lib = SCREEN_LIBRARIES[0]!;

  /** A batch with two buttons in one container, the second starting `dx` pixels right of the first. */
  const twoButtons = (dx: number): unknown[] => [
    {
      op: 'add_container',
      as: '$ov',
      name: 'Overlap',
      width: 360,
      height: 800,
      background: '#FFFFFF',
    },
    ...['$o_a', '$o_b'].map((as, i) => ({
      op: 'create_marking',
      as,
      container: '$ov',
      rect: { x: 16 + i * dx, y: 16 + i * 20, width: 120, height: 40 },
      annotation: { type: 'ui/button', values: { label: i === 0 ? 'Invite' : 'Remove' } },
    })),
  ];

  it('lists the pair of an overlapping batch, in drawing order, with the intersection and the rule', async () => {
    const { name } = await projectWith(lib);
    const a = await audit({
      ref: '$ov',
      project: name,
      operationsFile: batchFile(twoButtons(80)),
      checks: ['overlap'],
    });
    expect(a.counts).toEqual({ must: 0, should: 1, checks: { overlap: 1 } });
    const [f] = a.findings;
    expect(f).toMatchObject({
      check: 'overlap',
      rule: 'layout.no-overlap',
      severity: 'should',
      expected: { max: 1 },
    });
    expect(f!.markings.map((m) => m.alias)).toEqual(['$o_a', '$o_b']);
    const { width, height } = f!.measured as { width: number; height: number };
    expect(width).toBeGreaterThan(1);
    expect(height).toBeGreaterThan(1);
    expect(f!.message).toContain(`${width} x ${height}`);
  });

  it('gives nothing for two buttons far apart, and lists the rule in the guidance with its audit code', async () => {
    const { name } = await projectWith(lib);
    const a = await audit({
      ref: '$ov',
      project: name,
      operationsFile: batchFile(twoButtons(400)),
      checks: ['overlap'],
    });
    expect(a.findings).toEqual([]);
    const guidance = ok(
      await mcp.call<{ rule: { id: string; audit: string[]; severity: string } }>(
        'get_design_guidance',
        { ruleId: 'layout.no-overlap' },
      ),
    );
    expect(guidance.rule).toMatchObject({
      id: 'layout.no-overlap',
      severity: 'should',
      audit: ['overlap'],
    });
  });
});

describe('audit_container, the parts-contrast check (stage #3637, C2)', () => {
  const lib = SCREEN_LIBRARIES[0]!;

  /** A batch with one `ui/text-field` in a container of the given background. */
  const field = (background: string): unknown[] => [
    {
      op: 'add_container',
      as: '$pc',
      name: 'Field',
      width: 360,
      height: 200,
      background,
    },
    {
      op: 'create_marking',
      as: '$pc_f',
      container: '$pc',
      rect: { x: 16, y: 16, width: 328, height: 72 },
      annotation: { type: 'ui/text-field', values: { label: 'Name' } },
    },
  ];

  it('lists a field whose border is close to the background, with the ratio and the part', async () => {
    const { name } = await projectWith(lib);
    const a = await audit({
      ref: '$pc',
      project: name,
      operationsFile: batchFile(field('#7C8090')),
      checks: ['contrast-parts-low'],
    });
    expect(a.counts).toEqual({ must: 1, should: 0, checks: { 'contrast-parts-low': 1 } });
    const [f] = a.findings;
    expect(f).toMatchObject({
      check: 'contrast-parts-low',
      rule: 'color.non-text-contrast',
      severity: 'must',
      expected: { min: 3 },
    });
    expect(f!.markings.map((m) => m.alias)).toEqual(['$pc_f']);
    const measured = f!.measured as { ratio: number; part: string; color: string };
    expect(measured.part).toBe('border');
    expect(measured.ratio).toBeLessThan(3);
    expect(f!.message).toContain(`${measured.ratio}:1`);
    expect(f!.drawingModes).toBeDefined();
  });

  it('gives nothing for the same field on a white background', async () => {
    const { name } = await projectWith(lib);
    const a = await audit({
      ref: '$pc',
      project: name,
      operationsFile: batchFile(field('#FFFFFF')),
      checks: ['contrast-parts-low'],
    });
    expect(a.findings).toEqual([]);
  });
});

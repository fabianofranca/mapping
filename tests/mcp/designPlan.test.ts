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
import { proposalFilePath } from '../../src/model';
import {
  SCREEN_LIBRARIES,
  readOperations,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { acceptAllAndApply, ok, propose, readProposal } from './proposalSupport';
import { connect, type Connection } from './workspace';

// The `design` key of `plan_changes`, `propose_changes` and `revise_proposal` (stage #3587, DA6, decisions 20 to 22): the
// new design findings of the containers a batch changed, on both shared libraries. The audit itself is tested on its
// own (`tests/model/design/audit/`, `auditContainer.test.ts`); here is what the batch path shows of it.

interface DesignItem {
  check: string;
  rule: string;
  severity: string;
  markings: { ref: string; name: string }[];
  message: string;
  hint: string;
}
interface Design {
  must: number;
  should: number;
  checks: Record<string, number>;
  items: DesignItem[];
  more: number;
  existing: number;
  containers: string[];
  skipped: number;
  library?: { container: string; entries?: { spec: string; type: string }[] }[];
  hint: string;
}
interface Plan {
  valid: boolean;
  errors?: { code: string; message: string }[];
  issues: { new: { issues: { code: string }[] }[] };
  warnings?: { code: string; message: string; [key: string]: unknown }[];
  design?: Design;
}

let root: string;
let offRoot: string;
let mcp: Connection;
let off: Connection;
let counter = 0;

const SENTENCE =
  '`must`: fix it, or explain in the rationale why you kept it. `should`: fix it or explain it when it matters. Neither blocks a proposal.';

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-design-plan-'));
  mkdirSync(join(root, 'specializations'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
  // The same `ui` library with the contrast rule turned off, with a reason (decision 5 of #3587).
  offRoot = mkdtempSync(join(tmpdir(), 'mapping-design-plan-off-'));
  mkdirSync(join(offRoot, 'specializations'));
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
  cpSync(resolve(ui.dir), join(offRoot, 'specializations', 'ui'), { recursive: true });
  const specPath = join(offRoot, 'specializations', 'ui', ui.specFile);
  const spec = JSON.parse(readFileSync(specPath, 'utf8')) as {
    design: { rules: unknown[] };
  };
  spec.design.rules.push({
    overrides: 'color.text-contrast',
    off: true,
    reason: 'The test library draws its own contrast.',
  });
  writeFileSync(specPath, JSON.stringify(spec, null, 2));
  off = await connect([offRoot]);
});

afterAll(async () => {
  await mcp?.close();
  await off?.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(offRoot, { recursive: true, force: true });
});

async function newProject(
  connection: Connection = mcp,
  base: string = root,
): Promise<{ name: string; dir: string }> {
  const name = `design-${++counter}`;
  ok(await connection.call('create_project', { path: `projetos/${name}`, name }));
  return { name, dir: join(base, 'projetos', name) };
}

const batchOf = (lib: ScreenLibrary, file: string) => [
  { op: 'apply_specialization', file: `specializations/${lib.id}` },
  ...readOperations(file),
];

async function plan(
  project: string,
  operations: unknown[],
  connection: Connection = mcp,
): Promise<Plan> {
  return ok(await connection.call<Plan>('plan_changes', { project, operations }));
}

const CHECK_ORDER = [
  'spacing-off-scale',
  'spacing-inconsistent',
  'spacing-proximity',
  'edge-crowded',
  'alignment-near-miss',
  'primary-action-count',
  'contrast-low',
  'text-too-small',
  'type-scale',
];
const ACCESSIBILITY = [
  'touch-target-small',
  'touch-target-overlap',
  'accessible-label-missing',
];

describe.each(SCREEN_LIBRARIES)(
  'the design key of the plan, on the shared library $id',
  (lib: ScreenLibrary) => {
    const rich = lib.id === 'ui';

    it('the design batch gives the key: its must first, five items and the rest counted', async () => {
      const { name } = await newProject();
      const planned = await plan(name, batchOf(lib, lib.screens.design));
      expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
      const design = planned.design!;
      expect(design).toBeDefined();
      expect(design.must).toBe(1);
      expect(design.should).toBe(6);
      expect(design.checks).toEqual({
        'spacing-off-scale': 1,
        'spacing-inconsistent': 1,
        'spacing-proximity': 1,
        'edge-crowded': 1,
        'alignment-near-miss': 1,
        'primary-action-count': 1,
        'contrast-low': 1,
      });
      // The first five in the order of decision 6: the `must`, then the `should` in the order of the checks.
      expect(design.items.map((i) => i.check)).toEqual([
        'contrast-low',
        'spacing-off-scale',
        'spacing-inconsistent',
        'spacing-proximity',
        'edge-crowded',
      ]);
      expect(design.items.map((i) => i.severity)).toEqual([
        'must',
        'should',
        'should',
        'should',
        'should',
      ]);
      expect(design.more).toBe(design.must + design.should - 5);
      expect(design.existing).toBe(0);
      // The shape of `audit_container`: the rule, the markings as references with names, the numbers and a hint.
      const [first] = design.items;
      expect(first!.rule).toBe('color.text-contrast');
      expect(first!.markings[0]!.ref).toMatch(/^mapping:\/\/[^/]+\/m\/[0-9a-f]+$/);
      expect(typeof first!.markings[0]!.name).toBe('string');
      expect(first!.message).toContain('contrast');
      expect(first!.hint.length).toBeGreaterThan(0);
      expect(design.hint).toBe(
        `${SENTENCE} \`audit_container\` gives the full list and what was skipped.`,
      );
    });

    it('a batch over two containers lists both, and counts what the library skipped', async () => {
      const { name } = await newProject();
      const design = (await plan(name, batchOf(lib, lib.screens.design))).design!;
      // The small text the bare library's own component draws is the library's: the instance alone has it too.
      expect(design.containers).toHaveLength(2);
      for (const ref of design.containers)
        expect(ref).toMatch(/^mapping:\/\/[^/]+\/i\/[0-9a-f]+$/);
      // A bare library does not declare its type roles: the role part of `type-scale` is skipped in each container.
      expect(design.skipped).toBe(rich ? 0 : 3);
    });

    it('is a top-level key: the warnings and the issues keep their entries', async () => {
      const { name } = await newProject();
      const planned = await plan(name, batchOf(lib, lib.screens.design));
      expect(planned.design).toBeDefined();
      // No design finding goes into `warnings`, and none of the accessibility codes goes into the key.
      const codes = (planned.warnings ?? []).map((w) => w.code);
      for (const check of CHECK_ORDER) expect(codes).not.toContain(check);
      for (const item of planned.design!.items) {
        expect(ACCESSIBILITY).not.toContain(item.check);
      }
      expect(
        Object.keys(planned.design!.checks).every((c) => CHECK_ORDER.includes(c)),
      ).toBe(true);
    });

    it('a Team screen that is clean gives no key on the rich library and its observed findings on the bare one', async () => {
      const { name } = await newProject();
      const planned = await plan(name, batchOf(lib, lib.screens.team));
      expect(planned.valid).toBe(true);
      if (rich) {
        expect('design' in planned).toBe(false);
        return;
      }
      // `blocks` declares nothing: its 8-unit padding sits inside a 24-unit default margin and its small gray copy is
      // below the contrast and the size the guide asks for. Read and judged right in `designAuditFixtures.test.ts`.
      const design = planned.design!;
      expect(design.must).toBe(6);
      expect(design.should).toBe(24);
      expect(design.checks).toEqual({
        'edge-crowded': 23,
        'spacing-proximity': 1,
        'contrast-low': 6,
      });
      expect(design.items).toHaveLength(5);
      expect(design.items.every((i) => i.severity === 'must')).toBe(true);
      // `more` counts items: the equal findings of a container are one item (decision 28 of #4002).
      expect(design.more).toBe(10);
      expect(design.containers).toHaveLength(4);
      // What the instance drawn alone also has is the library's: the key never lists it.
      expect(design).not.toHaveProperty('library');
    });

    it('a second batch over a project that already has the findings gives no key, and one that adds a finding gives only that one', async () => {
      const { name, dir } = await newProject();
      const proposed = await propose(mcp, name, batchOf(lib, lib.screens.design));
      expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
      acceptAllAndApply(dir, proposed.proposal.id);
      // What the app does with a library package it applies: the folder lands in the project's `specs/`.
      cpSync(resolve(lib.dir), join(dir, 'specs', lib.id), { recursive: true });

      const listed = ok(
        await mcp.call<{ markings: { ref: string; name: string | null }[] }>(
          'list_markings',
          { project: name, container: 'Team — text' },
        ),
      );
      expect(listed.markings.length).toBeGreaterThan(0);
      // A rename touches the container and its finding stays as it was: nothing new.
      const renamed = await plan(name, [
        { op: 'update_marking', marking: listed.markings[0]!.ref, name: 'Renamed' },
      ]);
      expect(renamed.valid).toBe(true);
      expect('design' in renamed).toBe(false);

      // A second text of the background's own color adds one finding; the old one is counted, not listed.
      const added = await plan(name, [
        {
          op: 'create_marking',
          container: 'Team — text',
          annotation: rich
            ? { type: 'ui/text', values: { text: 'Another one', role: 'body' } }
            : { type: 'blocks/copy', values: { words: 'Another one', scale: 'normal' } },
          rect: { x: 24, y: rich ? 118 : 110, width: 300, height: rich ? 24 : 16 },
        },
      ]);
      expect(added.valid, JSON.stringify(added.errors)).toBe(true);
      const design = added.design!;
      expect(design.must).toBe(1);
      expect(design.should).toBe(0);
      expect(design.checks).toEqual({ 'contrast-low': 1 });
      expect(design.items).toHaveLength(1);
      expect(design.items[0]!.markings[0]!.name).not.toBe(listed.markings[0]!.name);
      expect(design.existing).toBe(1);
      expect(design.more).toBe(0);
      expect(design.containers).toHaveLength(1);
    });
  },
);

describe('the design key and the rest of the library', () => {
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

  it('a library that turns the contrast rule off gives no contrast finding, and the key counts the should ones', async () => {
    const { name } = await newProject(off, offRoot);
    const planned = await plan(name, batchOf(ui, ui.screens.design), off);
    expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
    const design = planned.design!;
    expect(design.must).toBe(0);
    expect(design.should).toBe(6);
    expect(Object.keys(design.checks)).not.toContain('contrast-low');
    // The skipped check is counted: one entry in the container that holds the text.
    expect(design.skipped).toBeGreaterThan(0);
  });

  it('a project of observation markings never gets the key', async () => {
    const { name } = await newProject();
    const planned = await plan(name, [
      {
        op: 'add_container',
        as: '$page',
        name: 'Page',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        container: '$page',
        rect: { x: 8, y: 8, width: 100, height: 40 },
        name: 'One',
      },
      {
        op: 'create_marking',
        container: '$page',
        rect: { x: 12, y: 60, width: 100, height: 40 },
        name: 'Two',
      },
    ]);
    expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
    expect('design' in planned).toBe(false);
  });

  it('gives no item for an instance the library draws the same way alone, in a mode other than the effective one (3.1 of #5465)', async () => {
    // Three default spacers on a white container: the spacer draws a pale text in `dark` only, and so does its copy drawn alone.
    const lib = mkdtempSync(join(tmpdir(), 'mapping-design-plan-m3-'));
    cpSync(
      resolve('libraries/material3-compose'),
      join(lib, 'specializations', 'material3-compose'),
      {
        recursive: true,
      },
    );
    const m3 = await connect([lib]);
    try {
      ok(await m3.call('create_project', { path: 'projetos/m3', name: 'm3' }));
      const spacer = (y: number) => ({
        op: 'create_marking',
        container: '$s',
        rect: { x: 16, y, width: 200, height: 40 },
        annotation: { type: 'material3-compose/spacer' },
      });
      const operations = [
        { op: 'apply_specialization', file: 'specializations/material3-compose' },
        {
          op: 'add_container',
          as: '$s',
          name: 'Probe',
          width: 360,
          height: 800,
          background: { $token: 'background' },
        },
        spacer(16),
        spacer(100),
        spacer(200),
      ];
      const planned = await plan('m3', operations, m3);
      expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
      expect(planned.design?.items ?? []).toEqual([]);
      // A literal `#FFFFFF` is a background the agent chose and does not follow the dark mode: the pale text is its finding (#5492, B1).
      const literal = operations.map((o) =>
        o.op === 'add_container' ? { ...o, background: '#FFFFFF' } : o,
      );
      const onWhite = await plan('m3', literal, m3);
      expect(onWhite.design?.items?.map((i) => i.check)).toEqual(['contrast-low']);
      // `audit_container` reads the same container over the proposal: the library's own contrast is not its finding either (3.3).
      const proposed = ok(
        await m3.call<{
          aliases: Record<string, { ref: string }>;
          proposal: { ref: string };
        }>('propose_changes', {
          project: 'm3',
          operations,
          title: 'Library probe',
        }),
      );
      const audit = ok(
        await m3.call<{ findings: { check: string }[]; counts: { must: number } }>(
          'audit_container',
          {
            project: 'm3',
            ref: proposed.aliases['$s']!.ref,
            proposal: proposed.proposal.ref,
          },
        ),
      );
      expect(audit.findings.filter((f) => f.check === 'contrast-low')).toEqual([]);
      expect(audit.counts.must).toBe(0);
    } finally {
      await m3.close();
      rmSync(lib, { recursive: true, force: true });
    }
  });

  it('propose_changes returns the key and writes the proposal all the same, a must finding included', async () => {
    const { name, dir } = await newProject();
    const operations = batchOf(ui, ui.screens.design);
    const planned = await plan(name, operations);
    const proposed = await propose(mcp, name, operations);
    expect(proposed.valid).toBe(true);
    expect(proposed.proposed).toBe(true);
    const design = (proposed as unknown as { design?: Design }).design!;
    // The same report: the two tools return the same key (the ids of the created items differ between runs).
    const shape = (d: Design) => ({
      ...d,
      containers: d.containers.length,
      items: d.items.map((i) => [i.check, i.rule, i.severity, i.message.length > 0]),
    });
    expect(shape(design)).toEqual(shape(planned.design!));
    expect(design.must).toBe(1);
    // Nothing reads the key: the proposal is on disk with the changes of the batch and no design data.
    const file = join(dir, proposalFilePath(proposed.proposal.id));
    const stored = readProposal(dir, proposed.proposal.id);
    expect(stored.changes.length).toBeGreaterThan(0);
    expect(readFileSync(file, 'utf8')).not.toContain('contrast-low');
    expect(proposed.errors).toBeUndefined();
  });

  it('revise_proposal copies the key into its view next to the warnings, against the project it starts from', async () => {
    const { name, dir } = await newProject();
    // The library is already in the project (a revision cannot bring a package), as the app leaves it after Apply.
    const library = await propose(mcp, name, [
      { op: 'apply_specialization', file: 'specializations/ui' },
    ]);
    acceptAllAndApply(dir, library.proposal.id);
    cpSync(resolve(ui.dir), join(dir, 'specs', 'ui'), { recursive: true });
    const first = await propose(mcp, name, readOperations(ui.screens.team));
    expect(first.valid, JSON.stringify(first.errors)).toBe(true);
    const revised = ok(
      await mcp.call<{ revised: boolean; design?: Design; warnings?: unknown[] }>(
        'revise_proposal',
        {
          project: name,
          ref: first.proposal.ref,
          operations: [
            {
              op: 'add_container',
              as: '$text',
              name: 'Team \u2014 text',
              width: 360,
              height: 200,
              background: { $token: 'on-surface' },
            },
            {
              op: 'create_marking',
              container: '$text',
              annotation: {
                type: 'ui/text',
                values: { text: 'Same color', role: 'body' },
              },
              rect: { x: 16, y: 72, width: 328, height: 24 },
            },
          ],
        },
      ),
    );
    expect(revised.revised).toBe(true);
    expect(revised.design!.must).toBe(1);
    expect(revised.design!.checks).toEqual({ 'contrast-low': 1 });
    expect(revised.design!.hint).toContain('audit_container');
    // A revision with a must finding is written all the same: the proposal on disk holds the new container.
    const stored = readProposal(dir, first.proposal.id);
    expect(
      stored.changes.some(
        (c) =>
          c.entity === 'image' &&
          (c.to as { name?: string } | null)?.name === 'Team \u2014 text',
      ),
    ).toBe(true);
  });
});

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeImage } from '../../mcp/image/codecs';
import {
  SCREEN_LIBRARIES,
  readOperations,
  readSpecJson,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { acceptAllAndApply, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// The shared test libraries of stage #3584 through the MCP, as an agent uses them: the reads by `path` on
// the folder (not applied), the Team screen planned from an empty project with `apply_specialization`
// first, drawn, proposed with its states as linked variants, and the two batches of decision 13 (the
// overflow and the known finding). The reuse contract is in `tests/fixtures/screen-libraries/README.md`.

let root: string;
let mcp: Connection;
let counter = 0;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-screen-libraries-'));
  mkdirSync(join(root, 'specializations'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

async function newProject(): Promise<{ name: string; dir: string }> {
  const name = `screens-${++counter}`;
  ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
  return { name, dir: join(root, 'projetos', name) };
}

/** The batch with `apply_specialization` first, as whoever starts from an empty project writes it. */
const batchOf = (lib: ScreenLibrary, file: string) => [
  { op: 'apply_specialization', file: `specializations/${lib.id}` },
  ...readOperations(file),
];

interface Plan {
  valid: boolean;
  errors?: { code: string; message: string }[];
  issues: { new: { issues: { code: string }[] }[] };
  warnings?: { code: string; message: string }[];
  design?: { must: number; should: number };
}

async function plan(project: string, operations: unknown[]): Promise<Plan> {
  return ok(await mcp.call<Plan>('plan_changes', { project, operations }));
}

const issueCodes = (p: Plan): string[] =>
  p.issues.new.flatMap((a) => a.issues.map((i) => i.code));

describe.each(SCREEN_LIBRARIES)(
  'the shared library $id through the MCP',
  (lib: ScreenLibrary) => {
    const path = `specializations/${lib.id}`;

    it('validate_library on the folder not applied: valid, no errors, no warnings', async () => {
      const result = ok(
        await mcp.call<{ valid: boolean; errors: unknown[]; warnings: unknown[] }>(
          'validate_library',
          { path },
        ),
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
    });

    it('list_components and get_component read the folder by path', async () => {
      const list = ok(
        await mcp.call<{ count: number; components: { type: string }[] }>(
          'list_components',
          {
            path,
          },
        ),
      );
      expect(list.count).toBeGreaterThan(0);
      expect(list.components.map((c) => c.type)).toContain(lib.rootType);
      const root_ = ok(
        await mcp.call<{ type: string; componentPath: string; component: unknown }>(
          'get_component',
          { path, type: lib.rootType, include: ['component'] },
        ),
      );
      expect(root_.type).toBe(lib.rootType);
      expect(root_.component).toBeDefined();
    });

    it('validate_library counts the types that declare usage; get_component shows it as written (stage #3588)', async () => {
      const validated = ok(
        await mcp.call<{ spec: Record<string, unknown> }>('validate_library', { path }),
      );
      expect(validated.spec.usage).toBe(lib.id === 'ui' ? 27 : 0);
      const button = ok(
        await mcp.call<Record<string, unknown>>('get_component', {
          path,
          type: lib.id === 'ui' ? 'button' : 'action',
        }),
      );
      if (lib.id === 'ui') {
        expect(button.usage).toMatchObject({
          emphasis: { field: 'variant', high: ['primary'], low: ['ghost'] },
          related: ['floating-action', 'icon-button', 'link'],
        });
      } else {
        expect('usage' in button).toBe(false);
      }
    });

    it('validate_library shows the number of screen patterns the library lists (stage #3591)', async () => {
      const validated = ok(
        await mcp.call<{ valid: boolean; spec: Record<string, unknown> }>(
          'validate_library',
          { path },
        ),
      );
      expect(validated.valid).toBe(true);
      expect(validated.spec.patterns).toBe(lib.id === 'ui' ? 2 : 0);
    });

    it('the proposal carries the patterns folder and the key as written, for the app to copy (stage #3591)', async () => {
      const { name, dir } = await newProject();
      const proposed = await propose(mcp, name, batchOf(lib, lib.screens.team));
      expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
      const copy = join(dir, 'proposals', proposed.proposal.id, 'specs', lib.id);
      const written = JSON.parse(readFileSync(join(copy, lib.specFile), 'utf8')) as {
        patterns?: unknown;
      };
      expect(written.patterns).toEqual(readSpecJson(lib).patterns);
      const folder = join(copy, 'patterns');
      const files = existsSync(folder) ? readdirSync(folder).sort() : [];
      expect(files).toEqual(
        lib.id === 'ui'
          ? ['ui-team-list-wide.json', 'ui-team-list.json', 'ui-team-list.md']
          : [],
      );
      for (const file of files)
        expect(readFileSync(join(folder, file), 'utf8')).toBe(
          readFileSync(join(lib.dir, 'patterns', file), 'utf8'),
        );
    });

    it('get_library_document reads the two documents of the rich library, and only they', async () => {
      const read = (document: string) =>
        mcp.call<{ doc?: string; error?: { code: string } }>('get_library_document', {
          path,
          document,
        });
      if (lib.nature === 'rich') {
        for (const document of ['conventions', 'content']) {
          const result = ok(await read(document));
          expect(result.doc).toContain('#');
        }
      } else {
        // The bare library has no library document: the read says so and offers nothing else.
        const missing = await read('conventions');
        expect(missing.isError).toBe(true);
        const body = missing.data as { error: { code: string; available?: unknown[] } };
        expect(body.error.code).toBe('not-found');
        expect(body.error.available ?? []).toEqual([]);
      }
    });

    it('Team, planned from an empty project: no error and no component-overflow', async () => {
      const { name } = await newProject();
      const planned = await plan(name, batchOf(lib, lib.screens.team));
      expect(planned.errors ?? []).toEqual([]);
      expect(planned.valid).toBe(true);
      expect(issueCodes(planned)).not.toContain('component-overflow');
      expect(planned.issues.new).toEqual([]);
      expect(planned.warnings ?? []).toEqual([]);
      // Stage #3587, decision 27: the clean Team of the rich library has no design finding; the bare one is pinned as
      // observed in `designAuditFixtures.test.ts` (8-unit padding in a 24-unit margin, small gray copy), so it has the key.
      if (lib.nature === 'rich') expect('design' in planned).toBe(false);
      else expect(planned.design?.must).toBeGreaterThan(0);
    });

    it('Team is proposed with its four containers in one variantGroup', async () => {
      const { name, dir } = await newProject();
      const proposed = await propose(mcp, name, batchOf(lib, lib.screens.team));
      expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
      const created = proposed.created.filter((c) => c.kind === 'container');
      expect(created).toHaveLength(4);
      const saved = acceptAllAndApply(dir, proposed.proposal.id);
      expect(saved.containers.map((c) => c.name)).toEqual([
        'Team',
        'Team — empty',
        'Team — loading',
        'Team — error',
      ]);
      const groups = new Set(saved.containers.map((c) => c.variantGroup));
      expect(groups.size).toBe(1);
      expect([...groups][0]).toBeDefined();
    });

    it('render_container of the batch returns an image', async () => {
      const { name } = await newProject();
      const operations = batchOf(lib, lib.screens.team);
      // A bare library declares no drawing axis, so it has no mode to name.
      const modes = lib.nature === 'rich' ? ['light', 'dark'] : [undefined];
      const backgrounds: number[][] = [];
      for (const drawingMode of modes) {
        const result = await mcp.client.callTool({
          name: 'render_container',
          arguments: {
            project: name,
            ref: '$team',
            operations,
            ...(drawingMode === undefined ? {} : { drawingMode }),
          },
        });
        const content = result.content as { type: string; data?: string }[];
        expect(result.isError, JSON.stringify(content)).not.toBe(true);
        const image = content.find((c) => c.type === 'image');
        expect(image?.data).toBeDefined();
        const { raster } = await decodeImage(Buffer.from(image!.data!, 'base64'));
        expect(raster.width).toBeGreaterThan(0);
        backgrounds.push([...raster.data.slice(0, 3)]);
      }
      // The drawing follows the mode: the corner of the screen is the surface of the theme.
      if (lib.nature === 'rich') {
        expect(backgrounds[0]).toEqual([0xff, 0xff, 0xff]);
        expect(backgrounds[1]).toEqual([0x12, 0x12, 0x12]);
      } else {
        // The literal background of the container, as the fixture screen gives it.
        expect(backgrounds[0]).toEqual([0xf2, 0xf3, 0xf5]);
      }
    });

    it('the overflow batch gives exactly one component-overflow, still without errors', async () => {
      const { name } = await newProject();
      const planned = await plan(name, batchOf(lib, lib.screens.overflow));
      expect(planned.errors ?? []).toEqual([]);
      expect(planned.valid).toBe(true);
      expect(issueCodes(planned).filter((c) => c === 'component-overflow')).toHaveLength(
        1,
      );
      expect(issueCodes(planned)).toHaveLength(1);
    });

    it.runIf(lib.screens.finding !== undefined)(
      'the finding batch gives touch-target-small with spacing and is still proposed',
      async () => {
        const file = lib.screens.finding!;
        const { name } = await newProject();
        const planned = await plan(name, batchOf(lib, file));
        expect(planned.valid).toBe(true);
        const small = (planned.warnings ?? []).filter(
          (w) => w.code === 'touch-target-small',
        ) as {
          code: string;
          spacing?: unknown;
        }[];
        expect(small).toHaveLength(2);
        for (const warning of small) expect(warning.spacing).toBeDefined();
        expect(issueCodes(planned)).toEqual([]);
        const proposed = await propose(mcp, name, batchOf(lib, file));
        expect(proposed.valid).toBe(true);
        expect(proposed.proposal.id).toBeDefined();
      },
    );
  },
);

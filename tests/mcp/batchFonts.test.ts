import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import type { BatchResult } from '../../mcp/batch';
import { prepareBatch } from '../../mcp/changes';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject } from '../../mcp/projects';
import { openPreview } from '../../mcp/renderPreview';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { withFullDetail } from './workspace';

// PF3 (#3942, stage #2966, decisions 5 to 7 and 10): a batch that applies, updates or removes a library with `fonts`
// fits, arranges and checks the drawing with that library's fonts, and lays every tree out again when the bytes of
// a font change.

const FIXTURE = 'tests/fixtures/preview-fonts';
const ROBOTO_500 = 'tests/fixtures/fonts/roboto-latin-500-normal.woff';
const ROBOTO_400 = 'tests/fixtures/fonts/roboto-latin-400-normal.woff';
const TEXT = 'Mapping preview of the fonts in a package';

let base: string;
let client: Client;
let roots: Roots;

const dirOf = (name: string) => join(base, name);

/** A copy of the fixture package with the given font file copied in (`null`: none), and an edit of its spec. */
function copyPackage(
  name: string,
  font: string | null,
  edit?: (spec: Record<string, unknown>) => void,
) {
  const pkg = dirOf(name);
  mkdirSync(join(pkg, 'fonts'), { recursive: true });
  cpSync(join(FIXTURE, 'components'), join(pkg, 'components'), { recursive: true });
  const spec = JSON.parse(readFileSync(join(FIXTURE, 'preview-fonts.spec.json'), 'utf8'));
  edit?.(spec);
  writeFileSync(join(pkg, 'preview-fonts.spec.json'), JSON.stringify(spec));
  if (font !== null) cpSync(font, join(pkg, 'fonts', 'Roboto-Medium.woff'));
  return pkg;
}

const empty = () =>
  projectWithLayer({
    name: 'P',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'L',
      color: '#D32F2F',
    },
  });

/** Writes a project folder that has the library applied from `pkg` (its copy under `specs/preview-fonts`). */
function writeApplied(name: string, pkg: string, project: Project = empty()) {
  const dir = dirOf(name);
  const copy = join(dir, 'specs', 'preview-fonts');
  mkdirSync(dir, { recursive: true });
  cpSync(pkg, copy, { recursive: true });
  const parsed = parseSpecText(
    readFileSync(join(pkg, 'preview-fonts.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  writeFileSync(
    join(dir, 'mapping.json'),
    serialize(
      applySpecialization(project, parsed.spec, {
        packageSpecName: 'preview-fonts.spec.json',
      }),
    ),
  );
}

/** A project with the same folder content as `from`, holding `project`. */
function writeLike(name: string, from: string, project: Project) {
  cpSync(dirOf(from), dirOf(name), { recursive: true });
  writeFileSync(join(dirOf(name), 'mapping.json'), serialize(project));
}

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  width: 400,
  height: 80,
  background: '#FFFFFF',
};
const TAG: Operation = {
  op: 'create_marking',
  as: '$tag',
  container: '$screen',
  rect: { x: 20, y: 20, width: 340, height: 32 },
  annotation: { type: 'preview-fonts/tag', values: { label: TEXT } },
};
const FIT: Operation = { op: 'fit_marking', marking: '$tag' };
const apply = (pkg: string): Operation => ({
  op: 'apply_specialization',
  file: dirOf(pkg),
});
const update = (pkg: string): Operation => ({
  op: 'update_specialization',
  file: dirOf(pkg),
});

async function prepare(project: string, operations: readonly Operation[]) {
  const location = await findProject(roots, project);
  const prepared = await prepareBatch(roots, location, operations, {
    now: () => Date.parse(NOW),
  });
  expect(prepared.result.errors).toEqual([]);
  return prepared;
}

const tagRect = (result: BatchResult, alias = '$tag') => {
  const id = (result.aliases.get(alias) as { id: string }).id;
  return result.project.markings.find((m) => m.id === id)!.rect;
};

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: withFullDetail(name, args) });
  const content = result.content as { type: string; text?: string }[];
  return {
    isError: result.isError === true,
    json: JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}'),
  };
}

const ok = (reply: Reply) => {
  expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
  return reply;
};

/** The width `measure_component` gives for the tag of a folder, measured with that folder's own fonts. */
async function measuredWidth(pkg: string): Promise<{ width: number; exact: boolean }> {
  const reply = ok(
    await call('measure_component', {
      project: 'plain',
      path: dirOf(pkg),
      type: 'tag',
      values: { label: TEXT },
    }),
  );
  return { width: reply.json.pixels.width, exact: reply.json.approximate === false };
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-batch-fonts-'));
  roots = new Roots([base]);
  copyPackage('pf500', ROBOTO_500);
  // The fixture's tag is 32 high with 8 of padding around a 20 high line: 4 px short in height, whatever the fonts.
  // The case about the drawing proof uses a taller tag, so the only overflow it could report is the width's.
  copyPackage('pf500-tall', ROBOTO_500);
  const tall = join(dirOf('pf500-tall'), 'components', 'tag.json');
  writeFileSync(
    tall,
    readFileSync(tall, 'utf8')
      .replace(
        '"size": { "width": 80, "height": 32 }',
        '"size": { "width": 80, "height": 40 }',
      )
      .replace('"height": 32 }', '"height": 40 }'),
  );
  copyPackage('pf500-v2', ROBOTO_500, (s) => {
    s.version = 2;
  });
  copyPackage('pf400-v2', ROBOTO_400, (s) => {
    s.version = 2;
  });
  // v2 still declares the font but its package no longer carries the file.
  copyPackage('pf-dropped-v2', null, (s) => {
    s.version = 2;
  });
  copyPackage('pf-nofonts', ROBOTO_500, (s) => {
    delete s.fonts;
  });
  const plain = dirOf('plain');
  mkdirSync(plain, { recursive: true });
  writeFileSync(join(plain, 'mapping.json'), serialize(empty()));
  // Projects with a tag laid out with the library's font: v1 without fonts, and v1 with the Roboto 500 font.
  writeApplied('nofonts', dirOf('pf-nofonts'));
  writeApplied('withfont', dirOf('pf500'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  // The tagged variants: the tag is laid out by the batch that creates it.
  const tagged = async (from: string, name: string) => {
    const prepared = await prepare(from, [SCREEN, TAG]);
    writeLike(name, from, prepared.result.project);
  };
  await tagged('nofonts', 'nofonts-tagged');
  await tagged('withfont', 'withfont-tagged');
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('the batch measures with the fonts of the library it applies', () => {
  it('(a) apply + create + fit_marking fits the tag to the width measure_component gives for the folder', async () => {
    const measured = await measuredWidth('pf500');
    expect(measured.exact).toBe(true);
    const { result } = await prepare('plain', [apply('pf500'), SCREEN, TAG, FIT]);
    expect(tagRect(result).width).toBe(measured.width);
  });

  it('(b) the plan has no component-overflow for it, and the proposal stores that rectangle', async () => {
    const measured = await measuredWidth('pf500-tall');
    const operations = [apply('pf500-tall'), SCREEN, TAG, FIT];
    const plan = ok(await call('plan_changes', { project: 'plain', operations }));
    expect(plan.json.valid).toBe(true);
    expect(JSON.stringify(plan.json.issues ?? {})).not.toContain('component-overflow');
    const proposed = ok(
      await call('propose_changes', { project: 'plain', title: 'Fonts fit', operations }),
    );
    const location = await findProject(roots, 'plain');
    const stored = JSON.parse(
      readFileSync(
        join(
          location.dir,
          'proposals',
          String(proposed.json.proposal.id),
          'proposal.json',
        ),
        'utf8',
      ),
    ) as unknown;
    expect(JSON.stringify(stored)).toContain(`"width":${measured.width}`);
    ok(
      await call('withdraw_proposal', {
        project: 'plain',
        ref: proposed.json.proposal.ref,
      }),
    );
  });

  it('(c) an update_specialization that adds the font lays out the existing tags again with it', async () => {
    const measured = await measuredWidth('pf500-v2');
    const before = await prepare('nofonts-tagged', []);
    const tag = before.result.project.markings.find((m) => m.rect.width > 0)!;
    expect(tag.rect.width).not.toBe(measured.width);
    const { result } = await prepare('nofonts-tagged', [update('pf500-v2')]);
    expect(result.project.markings.find((m) => m.id === tag.id)!.rect.width).toBe(
      measured.width,
    );
  });

  it('(d) a v2 that only bumps the version keeps the measurer and lays out no tree', async () => {
    const { result } = await prepare('withfont-tagged', [update('pf500-v2')]);
    expect(result.project.markings).toBe(result.before.markings);
    expect(result.fonts).toBeUndefined();
  });

  it('(e) a v2 that replaces the bytes of the same font path lays out every tree', async () => {
    const measured = await measuredWidth('pf400-v2');
    const { result } = await prepare('withfont-tagged', [update('pf400-v2')]);
    const tag = result.before.markings.find((m) => m.rect.width > 0)!;
    expect(result.project.markings).not.toBe(result.before.markings);
    expect(result.project.markings.find((m) => m.id === tag.id)!.rect.width).toBe(
      measured.width,
    );
    expect(result.fonts?.hasLibraryFonts).toBe(true);
  });

  it('(e2) a v2 whose package dropped a declared font file never measures with the old copy on disk', async () => {
    const fallback = await prepare('withfont-tagged', [update('pf-dropped-v2')]);
    const tag = fallback.result.before.markings.find((m) => m.rect.width > 0)!;
    const reference = await prepare('nofonts-tagged', []);
    // The tag is laid out with the built-in font, as in a project that never had the Roboto file.
    expect(
      fallback.result.project.markings.find((m) => m.id === tag.id)!.rect.width,
    ).toBe(reference.result.project.markings.find((m) => m.rect.width > 0)!.rect.width);
  });

  it('(f) render_container with proposal + operations over a proposal that brings the library fits with its fonts', async () => {
    const measured = await measuredWidth('pf500');
    const proposed = ok(
      await call('propose_changes', {
        project: 'plain',
        title: 'Fonts library',
        operations: [apply('pf500'), SCREEN],
      }),
    );
    const container = (proposed.json.created as { kind: string; ref?: string }[]).find(
      (c) => c.kind === 'container',
    )!.ref!;
    const preview = await openPreview(roots, () => 0, {
      ref: container,
      proposal: proposed.json.proposal.ref,
      operations: [
        {
          ...TAG,
          container,
        } as Operation,
        { op: 'fit_marking', marking: '$tag' },
      ],
    });
    const id = (preview.aliases.get('$tag') as { id: string }).id;
    expect(preview.refs.project.markings.find((m) => m.id === id)!.rect.width).toBe(
      measured.width,
    );
    ok(
      await call('withdraw_proposal', {
        project: 'plain',
        ref: proposed.json.proposal.ref,
      }),
    );
  });
});

import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import type { Project } from '../../src/model';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../../mcp/server';
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import { buildR25Library, makeR25Root, removeR25Root } from '../support/r25Libraries';
import { acceptAllAndApply, hashOf, propose, readProject } from './proposalSupport';
import type { Call, Connection } from './workspace';

// The NODE steps of the manual script R25 (docs/TESTING.md, R25.1 to R25.60; stage #4525, phase AT6): the
// ones that need only the shell (the libraries `r25Libraries.ts` builds the way the setup does), the MCP
// tools (called in process through a real server) and the files, with no app. The steps that read pixels
// of the app, or run the browser (R25.59 and R25.60, whose input is the page R25.59 measures), stay manual.

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface ToolReply {
  isError: boolean;
  data: Doc;
  content: { type: string; text?: string; data?: string }[];
}

let root: string;
let client: Client;

async function call(
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolReply> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as ToolReply['content'];
  const first = content[0]!;
  return {
    isError: result.isError === true,
    data: first.type === 'text' ? (JSON.parse(first.text!) as Doc) : {},
    content,
  };
}

/** The same tool call, shaped like the stdio `Connection` the proposal helpers take. */
const connection = {
  call: async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<Call<never>> => {
    const reply = await call(name, args);
    return { isError: reply.isError, data: reply.data } as unknown as Call<never>;
  },
} as unknown as Connection;

beforeAll(async () => {
  root = makeR25Root();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
}, 60_000);

afterAll(async () => {
  await client?.close();
  removeR25Root(root);
});

interface Issue {
  path: string;
  message: string;
  file?: string;
}

/** `validate_library` on a built library, with its errors as `file path: message` lines. */
async function validate(id: string) {
  const reply = await call('validate_library', { path: id });
  expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
  const errors = (reply.data['errors'] ?? []) as Issue[];
  return { data: reply.data, errors };
}

function readJson(path: string): Doc {
  return JSON.parse(readFileSync(path, 'utf8')) as Doc;
}

/** The files and their hashes under `dir`, to prove a step changed nothing. */
function snapshot(dir: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(current, entry.name), `${prefix}${entry.name}/`);
      else result[`${prefix}${entry.name}`] = hashOf(join(current, entry.name));
    }
  };
  walk(dir, '');
  return result;
}

const count = (errors: Issue[], message: string): number =>
  errors.filter((e) => e.message === message).length;

describe('R25.1 to R25.2: the material3-compose test library (fiel.mjs)', () => {
  it('R25.1 — the library builds and validates', async () => {
    const dir = buildR25Library(root, 'm3-fiel');
    const { data, errors } = await validate('m3-fiel');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(data['warnings']).toEqual([]);
    expect(data['summary']).toMatchObject({ types: 50, components: 50 });
    const components = readdirSync(join(dir, 'components')).filter((f) =>
      f.endsWith('.json'),
    );
    expect(components).toHaveLength(50);
    for (const file of components) {
      expect(readJson(join(dir, 'components', file))['formatVersion'], file).toBe(4);
    }
  });

  it('R25.2 — the previous version refuses the format 4 keys', async () => {
    buildR25Library(root, 'm3-fiel');
    const dir = buildR25Library(root, 'm3-fiel-v3');
    const before = snapshot(dir);
    const { data, errors } = await validate('m3-fiel-v3');
    expect(data['valid']).toBe(false);
    expect(errors).toHaveLength(15);
    expect(errors.every((e) => e.message === 'only allowed with formatVersion 4')).toBe(
      true,
    );
    expect(errors.map((e) => `${e.file} ${e.path}`).sort()).toEqual(
      [
        ['chip', 'template.children[1].runs'],
        ['chip', 'template.children[2].runs'],
        ['text', 'template.children[1].font.wrap'],
        ['text', 'template.children[1].font.ellipsis'],
        ['text', 'template.children[2].font.ellipsis'],
        ['text', 'template.children[2].font.maxLines'],
        ['divider', 'template.children[0].stroke.cap'],
        ['divider', 'template.children[1].stroke.cap'],
        ['divider', 'template.children[2].stroke.cap'],
        ['divider', 'template.children[3].stroke.join'],
        ['divider', 'template.children[4].stroke.join'],
        ['divider', 'template.children[5].stroke.join'],
        ['text-field', 'template.children[0].stroke.sides'],
        ['navigation-bar', 'template.children[0].distribute'],
        ['checkbox', 'template.children[0].maxWidth'],
      ]
        .map(([file, path]) => `components/${file}.json ${path}`)
        .sort(),
    );
    // card.json and list-item.json have no format 4 key.
    expect(errors.some((e) => /card\.json|list-item\.json/.test(e.file ?? ''))).toBe(
      false,
    );
    expect(data['warnings']).toEqual([]);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.22 to R25.23: tokens (CF5)', () => {
  it('R25.22 — the library with tokens builds and validates', async () => {
    const dir = buildR25Library(root, 'm3-tokens');
    const { data, errors } = await validate('m3-tokens');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(data['warnings']).toEqual([]);
    expect(data['summary']).toMatchObject({ types: 50, components: 50 });
    const spec = readJson(join(dir, 'material3-compose.spec.json'));
    expect(spec['formatVersion']).toBe(26);
    expect(spec['tokens'].modes).toEqual(['light', 'dark']);
    expect(spec['tokens'].values.primary).toMatchObject({
      light: '#6750A4',
      dark: '#D0BCFF',
    });
    expect(spec['tokens'].values['radius-md']).toBe(12);
    const card = readJson(join(dir, 'components/card.json'));
    expect(card['formatVersion']).toBe(4);
    expect(card['template'].fill).toEqual({ $token: 'primary' });
    const others = readdirSync(join(dir, 'components')).filter((f) => f !== 'card.json');
    expect(others).toHaveLength(49);
  });

  it('R25.23 — validation refuses a missing token, a wrong-type one and tokens in an old version', async () => {
    buildR25Library(root, 'm3-tokens-error');
    const bad = await validate('m3-tokens-error');
    expect(bad.data['valid']).toBe(false);
    expect(bad.errors).toHaveLength(2);
    expect(bad.errors.every((e) => e.file === 'components/card.json')).toBe(true);
    expect(bad.errors.map((e) => `${e.path}: ${e.message}`).sort()).toEqual(
      [
        'template.children[0].fill: the token "missing" does not exist in the specialization tokens',
        'template.children[1].cornerRadius: the token "primary" is a color, but a number is expected here',
      ].sort(),
    );
    expect(bad.data['warnings']).toHaveLength(8);

    const dir = buildR25Library(root, 'm3-tokens-v14');
    const before = snapshot(dir);
    const old = await validate('m3-tokens-v14');
    expect(old.data['valid']).toBe(false);
    expect(old.errors.every((e) => e.file === 'material3-compose.spec.json')).toBe(true);
    const by = (version: number) =>
      count(old.errors, `only allowed with formatVersion ${version}`);
    expect(by(15)).toBe(2);
    expect(by(17)).toBe(6);
    expect(by(18)).toBe(28);
    expect(by(21)).toBe(2);
    expect(by(23)).toBe(4);
    expect(by(26)).toBe(43);
    // The list is capped at 100: the format 16 errors beyond the cap are the `moreErrors`.
    expect(old.errors).toHaveLength(100);
    expect(old.data['moreErrors']).toBe(261);
    const known = [15, 17, 18, 21, 23, 26].reduce((sum, v) => sum + by(v), 0);
    expect(known + by(16)).toBe(100);
    expect(100 + (old.data['moreErrors'] as number) - known).toBe(276);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.37 to R25.39: icons (CF7)', () => {
  it('R25.37 — the library with icons builds and validates', async () => {
    const dir = buildR25Library(root, 'icones');
    const before = snapshot(dir);
    const { data, errors } = await validate('icones');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(data['warnings'] ?? []).toEqual([]);
    expect(data['summary']).toMatchObject({ types: 1, components: 1 });
    expect(data['spec']).toMatchObject({ icons: 'icons/set.json' });
    expect(readJson(join(dir, 'icons/set.json'))['format']).toBe('mapping-icons');
    expect(snapshot(dir)).toEqual(before);
  });

  it('R25.38 — validation refuses a literal icon name outside the set', async () => {
    buildR25Library(root, 'icones-erro');
    const { data, errors } = await validate('icones-erro');
    expect(data['valid']).toBe(false);
    expect(errors).toEqual([
      expect.objectContaining({
        file: 'components/badge.json',
        path: 'template.children[0].name',
        message: 'the icon "nuvem" does not exist in the icon set (icons/set.json)',
      }),
    ]);
    const messages = ((data['warnings'] ?? []) as Issue[])
      .map((w) => w.message)
      .join('\n');
    expect(messages).toContain('unknown icon: nuvem');
    expect(
      readJson(join(buildR25Library(root, 'icones'), 'components/badge.json'))['template']
        .children[0].name,
    ).not.toBe('nuvem');
  });

  it('R25.39 — validation refuses a missing icons file and icons in an old version', async () => {
    buildR25Library(root, 'icones-sem');
    const missing = await validate('icones-sem');
    expect(missing.data['valid']).toBe(false);
    expect(missing.errors).toEqual([
      expect.objectContaining({
        file: 'icons.spec.json',
        path: 'icons',
        message: 'file not found: icons/set.json',
      }),
    ]);
    buildR25Library(root, 'icones-v14');
    const old = await validate('icones-v14');
    expect(old.data['valid']).toBe(false);
    expect(old.errors).toEqual([
      expect.objectContaining({
        file: 'icons.spec.json',
        path: 'icons',
        message: 'only allowed with formatVersion 15',
      }),
    ]);
    expect(existsSync(join(buildR25Library(root, 'icones'), 'icons/set.json'))).toBe(
      true,
    );
  });
});

describe('R25.43 to R25.44: screen, stroke.scale and structural (CF8)', () => {
  it('R25.43 — screen and stroke.scale validate in version 4 and refuse in version 3', async () => {
    buildR25Library(root, 'm3-tela');
    const ok = await validate('m3-tela');
    expect(ok.data['valid']).toBe(true);
    expect(ok.errors).toEqual([]);
    expect(ok.data['warnings']).toEqual([]);
    buildR25Library(root, 'm3-tela-v3');
    const old = await validate('m3-tela-v3');
    expect(old.data['valid']).toBe(false);
    expect(old.errors).toHaveLength(46);
    expect(old.errors.every((e) => e.file === 'components/divider.json')).toBe(true);
    expect(
      old.errors.every((e) => e.message === 'only allowed with formatVersion 4'),
    ).toBe(true);
    const paths = old.errors.map((e) => e.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'screen',
        'template.children[0].stroke.scale',
        'template.children[0].layout.type',
        'template.children[0].children[1].fill.default',
      ]),
    );
    for (const i of [0, 1, 2]) {
      expect(paths).toContain(`template.children[0].children[${i}].width`);
      expect(paths).toContain(`template.children[0].children[${i}].height`);
    }
    expect(
      paths.filter((p) => p.startsWith('template.children[0].children[1].fill.cases.')),
    ).toHaveLength(36);
  });

  it('R25.44 — the structural type in validation', async () => {
    const tela = buildR25Library(root, 'm3-tela');
    const beforeTela = snapshot(tela);
    buildR25Library(root, 'm3-tela-st');
    const st = await validate('m3-tela-st');
    expect(st.data['valid']).toBe(false);
    expect(st.errors).toEqual([
      expect.objectContaining({
        file: 'material3-compose.spec.json',
        path: 'layers[2].annotationTypes[25].structural',
        message: 'a structural type does not draw: it cannot have a component',
      }),
    ]);
    buildR25Library(root, 'm3-tela-st9');
    const old = await validate('m3-tela-st9');
    expect(old.data['valid']).toBe(false);
    expect(old.errors.every((e) => e.file === 'material3-compose.spec.json')).toBe(true);
    const by = (version: number) =>
      count(old.errors, `only allowed with formatVersion ${version}`);
    const at15 = old.errors.filter(
      (e) => e.message === 'only allowed with formatVersion 15',
    );
    expect(at15.map((e) => e.path).sort()).toEqual(
      ['icons', 'layers[2].annotationTypes[25].structural', 'tokens'].sort(),
    );
    expect(by(17)).toBe(6);
    expect(by(18)).toBe(28);
    expect(by(21)).toBe(2);
    expect(by(23)).toBe(4);
    expect(by(26)).toBe(43);
    // The cap of 100 hides the rest: every visible error is one of the listed versions.
    const known = [15, 17, 18, 21, 23, 26].reduce((sum, v) => sum + by(v), 0);
    expect(known + by(16)).toBe(old.errors.length);
    expect(old.errors.length + (old.data['moreErrors'] as number) - known).toBe(276);
    expect(snapshot(tela)).toEqual(beforeTela);
  });
});

describe('R25.49: the button library (CF9)', () => {
  it('R25.49 — the button with ring, shadow and text builds and validates', async () => {
    const dir = buildR25Library(root, 'm3-img');
    const { data, errors } = await validate('m3-img');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(data['warnings']).toEqual([]);
    const card = readJson(join(dir, 'components/card.json'));
    expect(card['formatVersion']).toBe(4);
    expect(card['template'].fill).toEqual({ $token: 'primary' });
    expect(card['template'].stroke).toMatchObject({ align: 'outside' });
    expect(card['template'].shadow).toBeDefined();
    const tokens = buildR25Library(root, 'm3-tokens');
    for (const file of readdirSync(join(tokens, 'components')).filter(
      (f) => f !== 'card.json',
    )) {
      expect(readFileSync(join(dir, 'components', file), 'utf8'), file).toBe(
        readFileSync(join(tokens, 'components', file), 'utf8'),
      );
    }
  });
});

describe('R25.58: the measured library (CF11)', () => {
  it('R25.58 — the measured library validates and the previous version refuses kind', async () => {
    buildR25Library(root, 'measured');
    const ok = await validate('measured');
    expect(ok.data['valid']).toBe(true);
    expect(ok.errors).toEqual([]);
    expect(ok.data['warnings'] ?? []).toEqual([]);
    expect(ok.data['summary']).toMatchObject({ types: 2, components: 2 });
    buildR25Library(root, 'measured-v14');
    const old = await validate('measured-v14');
    expect(old.data['valid']).toBe(false);
    expect(old.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'origins[0].kind',
          message: 'only allowed with formatVersion 15',
        }),
      ]),
    );
  });
});

/** A summary without the short code the created marking's name carries (`Card 2609f934`). */
const unCode = (summary: unknown): string[] =>
  (summary as string[]).map((line) => line.replace(/ [0-9a-f]{8}\b/g, ' <code>'));

const IGNORED_30x16 =
  "the `rect` gave only the position: its width and height (30×16) were ignored, the size of a materialized marking is its materialization's (160×48); none of its axes is resizable";

describe('R25.45: a rect is only a position (CF8)', () => {
  it('R25.45 — a 3 px rect is only a position, through the MCP', async () => {
    buildR25Library(root, 'm3-tela');
    const created = await call('create_project', { path: 'fiel-min', name: 'fiel-min' });
    expect(created.isError).toBe(false);
    const before = snapshot(join(root, 'fiel-min'));
    const marking = (x: number, width: number) => ({
      op: 'create_marking',
      container: 'Screens',
      annotation: { type: 'material3-compose/divider' },
      rect: { x, y: 10, width, height: 3 },
    });
    const reply = await call('plan_changes', {
      project: 'fiel-min',
      operations: [
        { op: 'apply_specialization', file: 'm3-tela' },
        {
          op: 'add_container',
          name: 'Screens',
          width: 200,
          height: 120,
          background: '#DDEEFF',
        },
        marking(10, 3),
        marking(30, 0),
      ],
    });
    expect(reply.isError).toBe(false);
    expect(reply.data['valid']).toBe(true);
    expect(reply.data['errors'] ?? []).toEqual([]);
    const summary = (reply.data['summary'] as string[]).join('\n');
    expect(summary).toContain('x 10, y 10, 190×1');
    expect(summary).toContain('x 30, y 10, 170×1');
    const warnings = reply.data['warnings'] as {
      code: string;
      op: number;
      message: string;
    }[];
    expect(warnings.filter((w) => w.code === 'ignored-argument')).toHaveLength(2);
    expect(warnings).toEqual([
      expect.objectContaining({
        code: 'ignored-argument',
        op: 2,
        message: expect.stringContaining('its width and height (3×3) were ignored'),
      }),
      expect.objectContaining({
        code: 'ignored-argument',
        op: 3,
        message: expect.stringContaining('its width and height (0×3) were ignored'),
      }),
    ]);
    expect(warnings[0]!.message).toContain(
      "materialization's (190×1); none of its axes is resizable",
    );
    expect(warnings[1]!.message).toContain(
      "materialization's (170×1); none of its axes is resizable",
    );
    expect(readJson(join(root, 'fiel-min/mapping.json'))['revision']).toBe(0);
    expect(snapshot(join(root, 'fiel-min'))).toEqual(before);
  });
});

// The `fiel-img` project of R25.50 (the app's step, built here through a proposal the way the app applies it).
let imgRef = '';
let screensRef = '';
let imgDir = '';

async function buildFielImg(): Promise<void> {
  buildR25Library(root, 'm3-img');
  expect(
    (await call('create_project', { path: 'fiel-img', name: 'fiel-img' })).isError,
  ).toBe(false);
  imgDir = join(root, 'fiel-img');
  const proposed = await propose(connection, 'fiel-img', [
    { op: 'apply_specialization', file: 'm3-img' },
    {
      op: 'add_container',
      name: 'Screens',
      width: 400,
      height: 240,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      container: 'Screens',
      rect: { x: 40, y: 40, width: 160, height: 48 },
      annotation: { type: 'material3-compose/card' },
    },
  ]);
  acceptAllAndApply(imgDir, proposed.proposal.id);
  // The app writes the package into `specs/`; the proposal carries it.
  cpSync(
    join(imgDir, 'proposals', proposed.proposal.id, 'specs'),
    join(imgDir, 'specs'),
    {
      recursive: true,
      force: false,
    },
  );
  const markings = await call('list_markings', { project: 'fiel-img' });
  imgRef = markings.data['markings'][0].ref as string;
  const project = await call('get_project', { project: 'fiel-img' });
  screensRef = project.data['containers'][0].ref as string;
}

async function decodeReply(reply: ToolReply): Promise<Raster> {
  const image = reply.content.find((c) => c.type === 'image');
  expect(image).toBeDefined();
  return (await decodeImage(Buffer.from(image!.data!, 'base64'))).raster;
}

/** `sonda`: the pixel at (offset + zoom * u, offset + zoom * v) as upper-case hex, plus the channels. */
function probe(raster: Raster, offset: number, zoom: number, u: number, v: number) {
  const x = Math.trunc(offset + zoom * u);
  const y = Math.trunc(offset + zoom * v);
  const i = (y * raster.width + x) * 4;
  const [r, g, b, a] = [...raster.data.subarray(i, i + 4)] as [
    number,
    number,
    number,
    number,
  ];
  const hex = [r, g, b]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return { hex, r, g, b, a };
}

describe('R25.51 to R25.57: the fiel-img project through the MCP (CF9, CF10)', () => {
  beforeAll(buildFielImg, 120_000);

  const plan = async (operations: unknown[], extra: Record<string, unknown> = {}) =>
    call('plan_changes', { project: 'fiel-img', operations, ...extra });
  const createCard = (rect: Doc) => ({
    op: 'create_marking',
    container: screensRef,
    rect,
    annotation: { type: 'material3-compose/card' },
  });
  /** The codes of `issues.new`, whose entries are `{ annotation, issues: [{ code, key }] }`. */
  const issueCodes = (reply: ToolReply): string[] =>
    ((reply.data['issues']?.new ?? []) as { issues: { code: string }[] }[]).flatMap((n) =>
      n.issues.map((i) => i.code),
    );
  /** `issues.new` without the annotation's reference (the one thing a repeated plan changes). */
  const issueItems = (reply: ToolReply) =>
    ((reply.data['issues']?.new ?? []) as Doc[]).map((item) => ({
      ...item,
      annotation: undefined,
    }));
  const proposalsOf = () => readdirSync(join(imgDir, 'proposals')).sort();
  const revisionOf = () => readJson(join(imgDir, 'mapping.json'))['revision'] as number;

  it('the fiel-img project built here matches what R25.50 leaves on disk', () => {
    const project = readProject(imgDir);
    expect(project.schemaVersion).toBe(30);
    expect(project.markings).toHaveLength(1);
    expect(project.markings[0]!.rect).toEqual({ x: 40, y: 40, width: 160, height: 48 });
    expect(imgRef).toMatch(/^mapping:\/\/fiel-img\/m\//);
    expect(screensRef).toMatch(/^mapping:\/\/fiel-img\/i\//);
  });

  it('R25.51 — render_marking draws the outside ring, the shadow and the real text', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const reply = await call('render_marking', {
      project: 'fiel-img',
      ref: imgRef,
      padding: 8,
      zoom: 1,
    });
    expect(reply.isError).toBe(false);
    expect(reply.data).toMatchObject({
      width: 176,
      height: 64,
      zoom: 1,
      background: 'image',
      drawings: 1,
      format: 'png',
    });
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([176, 64]);
    for (const [u, v] of [
      [-4, 24],
      [80, -2],
      [80, 50],
    ] as const) {
      expect(probe(png, 8, 1, u, v).hex, `ring at ${u},${v}`).toBe('1B5E20');
    }
    expect(probe(png, 8, 1, 22, 24).hex).toBe('6750A4');
    const shadow = probe(png, 8, 1, 80, 54);
    expect(shadow.r).toBe(shadow.g);
    expect(shadow.g).toBe(shadow.b);
    expect(shadow.r).toBeGreaterThanOrEqual(0xb0);
    expect(shadow.r).toBeLessThanOrEqual(0xf0);
    // The label's white fraction in the 60 × 24 crop at (58, 20): letters, not bars (~0.38).
    let white = 0;
    for (let y = 20; y < 44; y++)
      for (let x = 58; x < 118; x++) {
        const i = (y * png.width + x) * 4;
        const d = [0, 1, 2].map((k) => 255 - png.data[i + k]!);
        if (Math.hypot(...d) <= 0.3 * 255) white++;
      }
    expect(white / (60 * 24)).toBeGreaterThanOrEqual(0.08);
    expect(white / (60 * 24)).toBeLessThanOrEqual(0.25);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.52 — drawingMode, zoom and background; a nonexistent mode', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const dark = await call('render_marking', {
      project: 'fiel-img',
      ref: imgRef,
      padding: 8,
      zoom: 2,
      drawingMode: 'dark',
    });
    expect(dark.data).toMatchObject({ width: 352, height: 128 });
    const r2 = await decodeReply(dark);
    expect(probe(r2, 16, 2, 22, 24).hex).toBe('D0BCFF');
    expect(probe(r2, 16, 2, -4, 24).hex).toBe('1B5E20');

    const none = await call('render_container', {
      project: 'fiel-img',
      ref: screensRef,
      zoom: 2,
      background: 'none',
    });
    expect(none.data['background']).toBe('none');
    const r3 = await decodeReply(none);
    expect([r3.width, r3.height]).toEqual([800, 480]);
    expect(probe(r3, 0, 2, 0, 0)).toMatchObject({ a: 0, r: 0, g: 0, b: 0 });
    expect(probe(r3, 0, 2, 62, 64).hex).toBe('6750A4');

    const image = await call('render_container', {
      project: 'fiel-img',
      ref: screensRef,
      zoom: 1,
    });
    expect(image.data['background']).toBe('image');
    const r4 = await decodeReply(image);
    expect([r4.width, r4.height]).toEqual([400, 240]);
    expect(probe(r4, 0, 1, 5, 5).hex).toBe('FFFFFF');

    const sepia = await call('render_marking', {
      project: 'fiel-img',
      ref: imgRef,
      padding: 8,
      zoom: 1,
      drawingMode: 'sepia',
    });
    expect(sepia.isError).toBe(true);
    expect(sepia.data['error']).toMatchObject({
      code: 'invalid-arguments',
      message: expect.stringContaining('sepia'),
      drawingAxes: { mode: ['light', 'dark'] },
    });
    expect(sepia.data['error']).not.toHaveProperty('details');
    expect(sepia.content.some((c) => c.type === 'image')).toBe(false);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.53 — get_marking_image of a container with no file equals render_container', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const crop = await call('get_marking_image', {
      project: 'fiel-img',
      ref: imgRef,
      mode: 'crop',
      padding: 0,
    });
    expect(crop.isError, JSON.stringify(crop.data)).toBe(false);
    expect(crop.data['drawing']).toBe('rendered');
    expect(String(crop.data['drawingNote'])).toMatch(/text/i);
    const gm = await decodeReply(crop);
    expect([gm.width, gm.height]).toEqual([160, 48]);
    const container = await decodeReply(
      await call('render_container', { project: 'fiel-img', ref: screensRef, zoom: 1 }),
    );
    let differing = 0;
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 160; x++) {
        const a = (y * gm.width + x) * 4;
        const b = ((y + 40) * container.width + x + 40) * 4;
        for (let k = 0; k < 4; k++)
          if (gm.data[a + k] !== container.data[b + k]) {
            differing++;
            break;
          }
      }
    expect(differing).toBe(0);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.54 — plan_changes and a rect that is not the size', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const revision = revisionOf();
    const proposals = proposalsOf();
    const cardRef = imgRef;
    const issuesOf = issueCodes;
    const warningsOf = (reply: ToolReply) =>
      (reply.data['warnings'] ?? []) as { code: string; message: string }[];

    const a = await plan([createCard({ x: 200, y: 150, width: 30, height: 16 })]);
    expect(a.data['valid']).toBe(true);
    expect(issuesOf(a)).not.toContain('component-overflow');
    expect(issuesOf(a)).toContain('required-empty');
    expect((a.data['summary'] as string[]).join('\n')).toContain('x 200, y 150, 160×48');
    expect(warningsOf(a)).toEqual([
      expect.objectContaining({ code: 'ignored-argument', message: IGNORED_30x16 }),
    ]);

    const b = await plan([createCard({ x: 200, y: 150, width: 160, height: 48 })]);
    expect(b.data['valid']).toBe(true);
    expect((b.data['summary'] as string[]).join('\n')).toContain('x 200, y 150, 160×48');
    expect(warningsOf(b)).toEqual([]);
    expect(issuesOf(b)).not.toContain('component-overflow');

    const c = await plan([{ op: 'update_marking', marking: cardRef, name: 'Renamed' }]);
    expect(c.data['valid']).toBe(true);
    expect(issuesOf(c)).not.toContain('component-overflow');
    expect(warningsOf(c)).toEqual([]);

    const d = await plan([
      {
        op: 'update_marking',
        marking: cardRef,
        rect: { x: 40, y: 40, width: 30, height: 16 },
      },
    ]);
    expect(d.data['valid']).toBe(true);
    expect((d.data['summary'] as string[]).join('\n')).toContain('x 40, y 40, 160×48');
    expect(warningsOf(d)).toEqual([
      expect.objectContaining({ code: 'ignored-argument', message: IGNORED_30x16 }),
    ]);
    expect(issuesOf(d)).not.toContain('component-overflow');

    const e = await plan([
      {
        op: 'update_marking',
        marking: cardRef,
        rect: { x: 60, y: 50, width: 160, height: 48 },
      },
    ]);
    expect(e.data['valid']).toBe(true);
    expect((e.data['summary'] as string[]).join('\n')).toContain('x 60, y 50, 160×48');
    expect(warningsOf(e)).toEqual([]);

    expect(revisionOf()).toBe(revision);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
    expect(proposalsOf()).toEqual(proposals);
  });

  it('R25.55 — propose_changes returns the same items and writes the proposal', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const batch = [createCard({ x: 200, y: 150, width: 30, height: 16 })];
    const planned = await plan(batch);
    const reply = await call('propose_changes', {
      project: 'fiel-img',
      title: 'Prova',
      operations: batch,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data['valid']).toBe(true);
    const codes = issueCodes;
    expect(issueItems(reply)).toEqual(issueItems(planned));
    expect(codes(reply)).toContain('required-empty');
    expect(codes(reply)).not.toContain('component-overflow');
    expect(reply.data['warnings']).toEqual([
      expect.objectContaining({ code: 'ignored-argument', message: IGNORED_30x16 }),
    ]);
    expect(reply.data['proposal'].ref).toMatch(/^mapping:\/\/fiel-img\/p\//);
    expect(
      existsSync(join(imgDir, 'proposals', reply.data['proposal'].id, 'proposal.json')),
    ).toBe(true);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.56 — operationsFile applies a batch saved in a file', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const batch = [createCard({ x: 200, y: 150, width: 30, height: 16 })];
    writeFileSync(join(root, 'lote.json'), JSON.stringify(batch));
    const inline = await plan(batch);
    const relative = await plan([], {
      operations: undefined,
      operationsFile: 'lote.json',
    });
    const absolute = await plan([], {
      operations: undefined,
      operationsFile: join(root, 'lote.json'),
    });
    for (const reply of [relative, absolute]) {
      expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
      expect(reply.data['valid']).toBe(true);
      expect(unCode(reply.data['summary'])).toEqual(unCode(inline.data['summary']));
      expect(reply.data['changes']).toEqual(inline.data['changes']);
      expect(issueItems(reply)).toEqual(issueItems(inline));
    }
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.57 — the operationsFile refusals', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const batch = [createCard({ x: 200, y: 150, width: 30, height: 16 })];
    writeFileSync(join(root, 'lote.json'), JSON.stringify(batch));
    const outside = join(makeR25Root(), 'lote-fora.json');
    writeFileSync(outside, JSON.stringify(batch));
    writeFileSync(join(root, 'quebrado.json'), '[{"op":"add_container",,}]');
    const run = (args: Record<string, unknown>) =>
      call('plan_changes', { project: 'fiel-img', ...args });

    const both = await run({ operations: batch, operationsFile: 'lote.json' });
    expect(both.isError).toBe(true);
    expect(both.data['error'].code).toBe('invalid-arguments');
    expect(both.data['error'].message).toMatch(
      /provide `operations` or `operationsFile`, not both/,
    );

    const out = await run({ operationsFile: outside });
    expect(out.isError).toBe(true);
    expect(out.data['error'].code).toBe('outside-roots');

    const broken = await run({ operationsFile: 'quebrado.json' });
    expect(broken.isError).toBe(true);
    expect(broken.data['error'].code).toBe('invalid-arguments');
    expect(broken.data['error'].message).toContain('quebrado.json');
    expect(broken.data['error'].message).toMatch(/position|line \d+ column \d+/);

    const neither = await run({});
    expect(neither.isError).toBe(true);
    expect(neither.data['error'].code).toBe('invalid-arguments');
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });
});

// AT7-BEGIN g1
// R25.61 to R25.66 (CF11, measured import) and R25.67, R25.69, R25.73 (FX2, FX3 and FX4 in the MCP's PNG).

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
      expect(warnings).toHaveLength(1);
      expect(warnings[0]!.code).toBe('ignored-argument');
      expect(warnings[0]!.message).toContain('the `rect` gave only the position');
      expect(warnings[0]!.message).toContain('(160×40) were ignored');
      expect(warnings[0]!.message).toContain("materialization's (120×40)");
      const created = (first.data['issues']?.new ?? []) as {
        issues: { code: string; kind?: string; node?: string; missing?: number }[];
      }[];
      const overflow = created
        .flatMap((n) => n.issues)
        .filter((i) => i.code === 'component-overflow');
      expect(overflow).toHaveLength(1);
      expect(overflow[0]).toMatchObject({ kind: 'content', node: 'button' });
      expect(overflow[0]!.missing).toBeGreaterThan(60);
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
    expect(data['warnings']).toEqual([]);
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
    expect(data['warnings']).toEqual([]);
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

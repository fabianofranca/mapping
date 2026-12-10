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
        style: 'small',
      }),
      piece('Lines', { x: 150, y: 0, width: 140, height: 100 }, 'top-app-bar', {
        style: 'center',
      }),
      piece('Lines', { x: 300, y: 0, width: 140, height: 100 }, 'top-app-bar', {
        style: 'medium',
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
      { op: 'update_annotation', annotation: buttonAnnotation, values: { label: 'H' } },
      { op: 'fit_marking', marking: buttonRef },
    ]);
    expect(a['summary'][0]).toMatch(/fields label/);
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
          values: { label: Array.from({ length: 20 }, () => 'H').join(' ') },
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
    expect(reply.data['warnings'] ?? []).toEqual([]);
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
    expect(data['warnings'] ?? []).toEqual([]);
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
      'layout: give exactly one of columns, minColumnWidth, rows and minRowHeight',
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
    const warnings = (ok.data['warnings'] ?? []) as Issue[];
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

/** The project `name` the app step leaves: the library applied, one container and the markings, accepted. */
async function g6Build(
  name: string,
  spec: string,
  operations: unknown[],
): Promise<{ dir: string; refs: Doc }> {
  expect((await call('create_project', { path: name, name })).isError).toBe(false);
  const dir = join(root, name);
  const proposed = await propose(connection, name, [
    { op: 'apply_specialization', file: spec },
    ...operations,
  ]);
  expect(proposed.valid).toBe(true);
  acceptAllAndApply(dir, proposed.proposal.id);
  // The app writes the package into `specs/`; the proposal carries it.
  cpSync(join(dir, 'proposals', proposed.proposal.id, 'specs'), join(dir, 'specs'), {
    recursive: true,
    force: false,
  });
  const project = await call('get_project', { project: name });
  return { dir, refs: project.data };
}

const g6Ink = (raster: Raster, x0: number, y0: number, w: number, h: number) => {
  // `-colorspace gray -threshold 45% -negate` then `%@`: the box of the pixels whose gray is at most 45%
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * raster.width + x0 + x) * 4;
      const gray =
        (0.2126 * raster.data[i]! +
          0.7152 * raster.data[i + 1]! +
          0.0722 * raster.data[i + 2]!) /
        255;
      if (gray <= 0.45) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  return maxX < 0 ? null : { w: maxX - minX + 1, h: maxY - minY + 1, x: minX, y: minY };
};

/** `-fuzz 2% ... +opaque '#EEEEEE' ... %@` on the band `400x40+0+y`: the box of the `#EEEEEE` area. */
const g6Box = (raster: Raster, y0: number) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 400; x++) {
      const i = ((y0 + y) * raster.width + x) * 4;
      if (
        [0, 1, 2].every((k) => Math.abs(raster.data[i + k]! - 0xee) <= 0.02 * 255 + 1)
      ) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  return { w: maxX - minX + 1, h: maxY - minY + 1, x: minX, y: minY };
};

const g6Near = (value: number, expected: number, tolerance: number): void => {
  expect(Math.abs(value - expected), `${value} vs ${expected}`).toBeLessThanOrEqual(
    tolerance,
  );
};

describe('R25.124: the variables in the MCP PNG (VL1)', () => {
  it('R25.124 — the variables in the MCPs PNG', async () => {
    buildR25Library(root, 'm3-let');
    const { dir } = await g6Build('fiel-let', 'm3-let', [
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
    const before = snapshot(dir);
    const listed = await call('list_markings', { project: 'fiel-let' });
    expect(listed.data['markings']).toHaveLength(1);
    const ref = listed.data['markings'][0].ref as string;
    const reply = await call('render_marking', {
      project: 'fiel-let',
      ref,
      padding: 0,
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data).toMatchObject({ width: 300, height: 120 });
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([300, 120]);
    const at = (u: number, v: number) => probe(png, 0, 1, u, v).hex;
    expect(at(30, 30)).toBe('D32F2F'); // row 0
    expect(at(60, 30)).toBe('D32F2F'); // row 1
    expect(at(90, 30)).toBe('1976D2'); // row 2
    expect(at(120, 30)).toBe('1976D2'); // row 3
    expect(at(45, 30)).toBe('FFFFFF'); // the gap of 10
    expect(at(200, 40)).toBe('2E7D32'); // the inner frame's tone hides the root's
    expect(at(260, 40)).toBe('FF9800'); // the outer rectangle sees the root's tone
    expect(at(100, 105)).toBe('6A1B9A'); // the bar
    expect(at(160, 105)).toBe('FFFFFF'); // the bar ends at half of 300
    expect(snapshot(dir)).toEqual(before);
  });
});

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
    const warnings = data['warnings'] as Issue[];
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
    expect(others).toHaveLength(49);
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
    // Two library builds and several validations: slow on a loaded CI shard.
  }, 120_000);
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
      ...pairs.map(([label, leadingIconDescription], i) =>
        noRect('Two', `Chip ${i}`, { label, leadingIconDescription }),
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
    expect(data['warnings']).toEqual([]);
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
    expect(data['warnings']).toEqual([]);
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
    const bar = (x: number, style: string) => ({
      op: 'create_marking',
      container: 'Lines',
      rect: { x, y: 0, width: 140, height: 100 },
      annotation: { type: 'material3-compose/top-app-bar', values: { style } },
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
      bar(0, 'small'),
      bar(150, 'center'),
      bar(300, 'medium'),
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

const g6bRead = (dir: string, file: string): Doc =>
  readJson(join(dir, 'components', file));

/** The component files of a library by name, to prove the other ones stay as `m3-tokens` has them. */
const g6bOthers = (dir: string, except: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(join(dir, 'components'))
      .filter((f) => f !== except)
      .map((f) => [f, readFileSync(join(dir, 'components', f), 'utf8')]),
  );

describe('R25.121 and R25.122: the library with variables and its errors (VL1)', () => {
  it('R25.121 — build and validate the library with variables', async () => {
    const tokens = buildR25Library(root, 'm3-tokens');
    const dir = buildR25Library(root, 'm3-let');
    const reply = await call('validate_library', { path: 'm3-let' });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    // Response: valid, no error, no warning, level 3 (the `light` and `dark` modes)
    expect(reply.data['valid']).toBe(true);
    expect(reply.data['errors']).toEqual([]);
    expect(reply.data['warnings']).toEqual([]);
    expect(reply.data['summary']).toMatchObject({ level: 3, types: 50, components: 50 });
    const spec = readJson(join(dir, 'material3-compose.spec.json'));
    expect(spec['tokens'].modes).toEqual(['light', 'dark']);
    // get_component brings the file as it is
    const got = await call('get_component', {
      path: 'm3-let',
      type: 'card',
      include: ['component'],
    });
    expect(got.isError, JSON.stringify(got.data)).toBe(false);
    const component = got.data['component'] as Doc;
    const template = component['template'] as Doc;
    expect(Object.keys(template['let'])).toEqual(['gap', 'tone', 'dot', 'half']);
    const text = JSON.stringify(component);
    for (const name of ['gap', 'dot', 'half', 'tone', 'side'])
      expect(text).toContain(`{"$var":"${name}"}`);
    expect(text).not.toContain('"#FF9800"}'); // the value is not substituted at read time
    // Disk
    const card = g6bRead(dir, 'card.json');
    expect(card['formatVersion']).toBe(4);
    expect(Object.keys(card['template'].let)).toEqual(['gap', 'tone', 'dot', 'half']);
    expect(card['template'].children[1].let).toEqual({ tone: '#2E7D32' });
    expect(card['template'].children[0].children[0].template.let).toEqual({ side: 20 });
    expect(Object.keys(card['template'].let)).toContain('tone');
    expect(g6bOthers(dir, 'card.json')).toEqual(g6bOthers(tokens, 'card.json'));
    expect(Object.keys(g6bOthers(dir, 'card.json'))).toHaveLength(49);
  });

  it('R25.122 — the variable errors, with name and path', async () => {
    buildR25Library(root, 'm3-let');
    const letDir = join(root, 'm3-let');
    const before = snapshot(letDir);
    const cases = {
      undefined: [['template.children[0].children[0].gap', 'undefined variable: space']],
      cycle: [['template.let.a', 'variable cycle: a → b → a']],
      type: [
        ['template.children[0].children[0].gap.$var(gap).$mul[0]', 'must be a number'],
      ],
      name: [['template.let.Gap', 'expected a variable name ([a-z][a-zA-Z0-9]*)']],
    } as const;
    for (const [kind, expected] of Object.entries(cases)) {
      buildR25Library(root, `m3-let-${kind}` as 'm3-let-undefined');
      const reply = await call('validate_library', { path: `m3-let-${kind}` });
      expect(reply.isError, kind).toBe(false);
      expect(reply.data['valid'], kind).toBe(false);
      expect(reply.data['errors'], kind).toEqual(
        expected.map(([path, message]) => ({
          file: 'components/card.json',
          path,
          message,
          severity: 'error',
        })),
      );
    }
    // v3: every error is the formatVersion one, 16 in total, with the listed paths
    buildR25Library(root, 'm3-let-v3');
    const v3 = await call('validate_library', { path: 'm3-let-v3' });
    expect(v3.data['valid']).toBe(false);
    const errors = v3.data['errors'] as Issue[];
    expect(errors).toHaveLength(16);
    for (const e of errors) {
      expect(e.message).toBe('only allowed with formatVersion 4');
      expect(e.file).toBe('components/card.json');
    }
    const paths = errors.map((e) => e.path);
    for (const path of [
      'template.let',
      'template.children[0].children[0].template.let',
      'template.children[1].let',
      'template.children[0].children[0].gap',
    ])
      expect(paths).toContain(path);
    // m3-let does not change, and is still valid
    expect(snapshot(letDir)).toEqual(before);
    const again = await call('validate_library', { path: 'm3-let' });
    expect(again.data['valid']).toBe(true);
    expect(again.data['errors']).toEqual([]);
    // Seven validations of a 50-component library: slow on a loaded CI shard.
  }, 120_000);
});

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
      expect(reply.data['summary'], id).toMatchObject({ types: 50, components: 50 });
      const warnings = reply.data['warnings'] as Issue[];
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
    expect(Object.keys(g6bOthers(dir, 'chip.json'))).toHaveLength(49);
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

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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

async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolReply> {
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
  call: async (name: string, args: Record<string, unknown> = {}): Promise<Call<never>> => {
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
    const components = readdirSync(join(dir, 'components')).filter((f) => f.endsWith('.json'));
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
    expect(errors.every((e) => e.message === 'only allowed with formatVersion 4')).toBe(true);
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
    expect(errors.some((e) => /card\.json|list-item\.json/.test(e.file ?? ''))).toBe(false);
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
    expect(spec['tokens'].values.primary).toMatchObject({ light: '#6750A4', dark: '#D0BCFF' });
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
    const by = (version: number) => count(old.errors, `only allowed with formatVersion ${version}`);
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
    expect(by(16) + (old.data['moreErrors'] as number)).toBe(276 + 261 - (100 - known - by(16)) - 0);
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
    const dir = buildR25Library(root, 'icones-erro');
    const { data, errors } = await validate('icones-erro');
    expect(data['valid']).toBe(false);
    expect(errors).toEqual([
      expect.objectContaining({
        file: 'components/badge.json',
        path: 'template.children[0].name',
        message: 'the icon "nuvem" does not exist in the icon set (icons/set.json)',
      }),
    ]);
    const messages = ((data['warnings'] ?? []) as Issue[]).map((w) => w.message).join('\n');
    expect(messages).toContain('unknown icon: nuvem');
    expect(readJson(join(buildR25Library(root, 'icones'), 'components/badge.json'))['template'].children[0].name).not.toBe('nuvem');
    expect(existsSync(dir)).toBe(true);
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
    expect(existsSync(join(buildR25Library(root, 'icones'), 'icons/set.json'))).toBe(true);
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
    expect(old.errors.every((e) => e.message === 'only allowed with formatVersion 4')).toBe(true);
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
    expect(paths.filter((p) => p.startsWith('template.children[0].children[1].fill.cases.'))).toHaveLength(36);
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
    const by = (version: number) => count(old.errors, `only allowed with formatVersion ${version}`);
    const at15 = old.errors.filter((e) => e.message === 'only allowed with formatVersion 15');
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
    expect(old.errors.length + (old.data['moreErrors'] as number) - known).toBeGreaterThan(276);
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
    for (const file of readdirSync(join(tokens, 'components')).filter((f) => f !== 'card.json')) {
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

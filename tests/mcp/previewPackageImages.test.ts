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
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import type { Operation } from '../../mcp/operations';
import { createServer } from '../../mcp/server';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { encodePng, pixelAt, quadrants } from './images';
import { withFullDetail } from './workspace';

// PF2 (#3941, stage #2966, decisions 8 and 10): `render_container` draws the package images of a
// library that a batch or an open proposal brings (`drawing-extras`' `images/logo.png`), instead of the
// placeholder. The image resolver of the preview reads the batch's package files, then the proposal
// folder, then the project copy; a preview with no library step reads the project copy as before.

const EXAMPLE = 'examples/libraries/drawing-extras';
const PLACEHOLDER = [0xc8, 0xc9, 0xca];
// `logo.png`'s four quadrants (96 × 96) and, at (x 24, y 40) of the Logo, the fixed 80 × 80 slot.
const OLD_LOGO = [
  [0xe5, 0x39, 0x35],
  [0x43, 0xa0, 0x47],
  [0x1e, 0x88, 0xe5],
  [0xfd, 0xd8, 0x35],
];
// The replacement image: `quadrants` (red, green, blue, yellow).
const NEW_LOGO = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 0],
];
const PROBES = [
  [44, 60],
  [84, 60],
  [44, 100],
  [84, 100],
] as const;

let base: string;
let client: Client;

const dirOf = (name: string) => join(base, name);

function writeProject(name: string, p: Project) {
  mkdirSync(dirOf(name), { recursive: true });
  writeFileSync(join(dirOf(name), 'mapping.json'), serialize(p));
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

/** A copy of the library; `edit` changes its spec, `logo` replaces `images/logo.png`. */
async function copyLibrary(
  name: string,
  version: number,
  logo?: Uint8Array,
): Promise<string> {
  const pkg = dirOf(name);
  cpSync(EXAMPLE, pkg, { recursive: true });
  const specPath = join(pkg, 'drawing-extras.spec.json');
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  spec.version = version;
  writeFileSync(specPath, JSON.stringify(spec));
  if (logo !== undefined) writeFileSync(join(pkg, 'images', 'logo.png'), logo);
  return pkg;
}

/** A project with the library applied as the app does (the package copied into `specs/drawing-extras/`). */
function appliedProject(name: string, pkg: string) {
  const dir = join(dirOf(name), 'specs', 'drawing-extras');
  mkdirSync(dir, { recursive: true });
  cpSync(pkg, dir, { recursive: true });
  const parsed = parseSpecText(
    readFileSync(join(pkg, 'drawing-extras.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  writeProject(
    name,
    applySpecialization(empty(), parsed.spec, {
      packageSpecName: 'drawing-extras.spec.json',
    }),
  );
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-preview-images-'));
  const newLogo = new Uint8Array(await encodePng(quadrants(96, 96)));
  await copyLibrary('lib-v1', 1);
  await copyLibrary('lib-v2', 2, newLogo);
  writeProject('plain', empty());
  appliedProject('applied', dirOf('lib-v1'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly image: string | undefined;
}

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: withFullDetail(name, args) });
  const content = result.content as { type: string; text?: string; data?: string }[];
  return {
    isError: result.isError === true,
    json: JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}'),
    image: content.find((c) => c.type === 'image')?.data,
  };
}

const ok = (reply: Reply) => {
  expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
  return reply;
};

async function raster(reply: Reply): Promise<Raster> {
  return (await decodeImage(Buffer.from(reply.image!, 'base64'))).raster;
}

const LOGO: Operation = {
  op: 'add_container',
  as: '$logo',
  width: 360,
  height: 200,
  background: '#FFFFFF',
};
const MARKING: Operation = {
  op: 'create_marking',
  as: '$l',
  container: '$logo',
  rect: { x: 0, y: 0, width: 360, height: 160 },
  annotation: { type: 'drawing-extras/logo', values: {} },
};
const applyOps = (pkg: string): Operation[] => [
  { op: 'apply_specialization', file: dirOf(pkg) },
  LOGO,
  MARKING,
];
const RENDER = { zoom: 1, padding: 0 };

/** The four probes of the fixed slot, and the warning text of the reply. */
async function probesOf(reply: Reply): Promise<number[][]> {
  const r = await raster(reply);
  return PROBES.map(([x, y]) => pixelAt(r, x, y));
}

function expectColors(actual: number[][], expected: number[][]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((color, i) => {
    color.forEach((channel, c) => {
      expect(
        Math.abs(channel - expected[i]![c]!),
        `probe ${i}: ${color} vs ${expected[i]}`,
      ).toBeLessThanOrEqual(3);
    });
  });
}

const noPlaceholder = (reply: Reply) => {
  expect(String(reply.json.warning ?? '')).not.toContain('images/logo.png');
  expect(String(reply.json.warning ?? '')).not.toContain('package image');
};

describe('the package images in the preview', () => {
  it('a batch that applies the library draws logo.png, with no placeholder note', async () => {
    const reply = ok(
      await call('render_container', {
        project: 'plain',
        ref: '$logo',
        operations: applyOps('lib-v1'),
        ...RENDER,
      }),
    );
    noPlaceholder(reply);
    const probes = await probesOf(reply);
    expect(probes).not.toContainEqual(PLACEHOLDER);
    expectColors(probes, OLD_LOGO);
  });

  it('the same through an open proposal', async () => {
    const proposed = ok(
      await call('propose_changes', {
        project: 'plain',
        title: 'Logo',
        operations: applyOps('lib-v1'),
      }),
    );
    const created = proposed.json.created as { kind: string; ref?: string }[];
    const container = created.find((c) => c.kind === 'container')!.ref!;
    const reply = ok(
      await call('render_container', {
        ref: container,
        proposal: proposed.json.proposal.ref,
        ...RENDER,
      }),
    );
    noPlaceholder(reply);
    expectColors(await probesOf(reply), OLD_LOGO);
  });

  it('an update_specialization that replaces the image draws the new one (the batch before the project copy)', async () => {
    const reply = ok(
      await call('render_container', {
        project: 'applied',
        ref: '$logo',
        operations: [
          { op: 'update_specialization', file: dirOf('lib-v2') },
          LOGO,
          MARKING,
        ],
        ...RENDER,
      }),
    );
    noPlaceholder(reply);
    expectColors(await probesOf(reply), NEW_LOGO);
  });

  it('an open proposal that updates the library draws the proposal folder before the project copy', async () => {
    const proposed = ok(
      await call('propose_changes', {
        project: 'applied',
        title: 'New logo',
        operations: [
          { op: 'update_specialization', file: dirOf('lib-v2') },
          LOGO,
          MARKING,
        ],
      }),
    );
    const created = proposed.json.created as { kind: string; ref?: string }[];
    const container = created.find((c) => c.kind === 'container')!.ref!;
    const reply = ok(
      await call('render_container', {
        ref: container,
        proposal: proposed.json.proposal.ref,
        ...RENDER,
      }),
    );
    noPlaceholder(reply);
    expectColors(await probesOf(reply), NEW_LOGO);
  });

  it('a preview with no library step reads the project copy as before', async () => {
    const reply = ok(
      await call('render_container', {
        project: 'applied',
        ref: '$logo',
        operations: [LOGO, MARKING],
        ...RENDER,
      }),
    );
    noPlaceholder(reply);
    expectColors(await probesOf(reply), OLD_LOGO);
  });

  it('render_marking over the same batch draws the image too', async () => {
    const reply = ok(
      await call('render_marking', {
        project: 'plain',
        ref: '$l',
        operations: applyOps('lib-v1'),
        zoom: 1,
        padding: 0,
        background: 'none',
      }),
    );
    noPlaceholder(reply);
    expectColors(await probesOf(reply), OLD_LOGO);
  });
});

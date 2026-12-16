import { cpSync, readFileSync, readdirSync } from 'node:fs';
import { withFullDetail } from './workspace';
import { join } from 'node:path';
import { expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../../mcp/server';
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import { makeR25Root, removeR25Root } from '../support/r25Libraries';
import { acceptAllAndApply, hashOf, propose } from './proposalSupport';
import type { Call, Connection } from './workspace';

// Shared by the tests/mcp/r25Script*.test.ts files (split by R25 range, stage #4717): the types, the in-process
// server on the R25 root and the helpers the files use. Each file starts and stops its own server.

export type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ToolReply {
  isError: boolean;
  data: Doc;
  content: { type: string; text?: string; data?: string }[];
}

export let root: string;
export let client: Client;

export async function call(
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolReply> {
  const result = await client.callTool({ name, arguments: withFullDetail(name, args) });
  const content = result.content as ToolReply['content'];
  const first = content[0]!;
  return {
    isError: result.isError === true,
    data: first.type === 'text' ? (JSON.parse(first.text!) as Doc) : {},
    content,
  };
}

/** The same tool call, shaped like the stdio `Connection` the proposal helpers take. */
export const connection = {
  call: async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<Call<never>> => {
    const reply = await call(name, args);
    return { isError: reply.isError, data: reply.data } as unknown as Call<never>;
  },
} as unknown as Connection;

/** Builds the R25 root and connects a client to an in-process server on it (each test file calls it in its own `beforeAll`). */
export async function startR25Server(): Promise<void> {
  root = makeR25Root();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
}

/** Closes the client and removes the root (each test file calls it in its own `afterAll`). */
export async function stopR25Server(): Promise<void> {
  await client?.close();
  removeR25Root(root);
}

export interface Issue {
  path: string;
  message: string;
  file?: string;
}

/** `validate_library` on a built library, with its errors as `file path: message` lines. */
export async function validate(id: string) {
  const reply = await call('validate_library', { path: id });
  expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
  const errors = (reply.data['errors'] ?? []) as Issue[];
  return { data: reply.data, errors };
}

export function readJson(path: string): Doc {
  return JSON.parse(readFileSync(path, 'utf8')) as Doc;
}

/** The files and their hashes under `dir`, to prove a step changed nothing. */
export function snapshot(dir: string): Record<string, string> {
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

export const count = (errors: Issue[], message: string): number =>
  errors.filter((e) => e.message === message).length;

export async function decodeReply(reply: ToolReply): Promise<Raster> {
  const image = reply.content.find((c) => c.type === 'image');
  expect(image).toBeDefined();
  return (await decodeImage(Buffer.from(image!.data!, 'base64'))).raster;
}

/** `sonda`: the pixel at (offset + zoom * u, offset + zoom * v) as upper-case hex, plus the channels. */
export function probe(
  raster: Raster,
  offset: number,
  zoom: number,
  u: number,
  v: number,
) {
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

/** The project `name` the app step leaves: the library applied, one container and the markings, accepted. */
export async function g6Build(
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

export const g6Ink = (raster: Raster, x0: number, y0: number, w: number, h: number) => {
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
export const g6Box = (raster: Raster, y0: number) => {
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

export const g6Near = (value: number, expected: number, tolerance: number): void => {
  expect(Math.abs(value - expected), `${value} vs ${expected}`).toBeLessThanOrEqual(
    tolerance,
  );
};

export const g6bRead = (dir: string, file: string): Doc =>
  readJson(join(dir, 'components', file));

/** The component files of a library by name, to prove the other ones stay as `m3-tokens` has them. */
export const g6bOthers = (dir: string, except: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(join(dir, 'components'))
      .filter((f) => f !== except)
      .map((f) => [f, readFileSync(join(dir, 'components', f), 'utf8')]),
  );

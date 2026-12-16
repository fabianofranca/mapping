import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { connect, type Connection } from './workspace';

// D10 (stage #4002, decision 41): the server started with `--root projects --root specializations`;
// a library tool given `specializations/<package>` finds the package, as the batch's input files do.

const UI = SCREEN_LIBRARIES[0] as ScreenLibrary;

let base: string;
let mcp: Connection;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-library-path-'));
  mkdirSync(join(base, 'projects'));
  mkdirSync(join(base, 'specializations'));
  cpSync(resolve(UI.dir), join(base, 'specializations', UI.id), { recursive: true });
  mcp = await connect([join(base, 'projects'), join(base, 'specializations')]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

const written = `specializations/${UI.id}`;
const bare = UI.id;

describe.each([
  ['list_components', {}],
  ['get_component', { type: 'button' }],
  ['search_components', { query: 'button' }],
  ['list_patterns', {}],
  ['get_design_guidance', {}],
])('%s with a path written from the root folder name', (tool, extra) => {
  it('finds the package as the bare package path does', async () => {
    const asBare = await mcp.call(tool, { path: bare, ...extra });
    const asWritten = await mcp.call(tool, { path: written, ...extra });
    expect(asWritten.isError).toBe(asBare.isError);
    expect(JSON.stringify(asWritten.data)).not.toMatch(/path-not-found/);
  });
});

it('a package found nowhere is path-not-found with the roots and a hint', async () => {
  const result = await mcp.call<{ error: Record<string, unknown> }>('list_components', {
    path: 'specializations/missing',
  });
  expect(result.isError).toBe(true);
  expect(result.data.error.code).toBe('path-not-found');
  expect(result.data.error.roots).toEqual([
    join(base, 'projects'),
    join(base, 'specializations'),
  ]);
  expect(typeof result.data.error.hint).toBe('string');
});

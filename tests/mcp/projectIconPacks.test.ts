import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createIconPack,
  serialize,
  serializeIconPack,
  type Project,
} from '../../src/model';
import type { IconSet } from '../../src/model/components/icons';
import { Roots } from '../../mcp/paths';
import { findProject, folderReader, loadProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// TS3 (#4147, decisions 2 and 14): `loadProject` reads the `icons/<id>.json` files that `iconPacks` cites, the way it
// reads the `specs/` copies: inside the project folder only, and a missing or invalid file leaves `icons: null`.

const square = { paths: [{ d: 'M0 0h24v24H0z' }] };
const brandSet = {
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: { home: square, star: square },
} as unknown as IconSet;

let base: string;
let roots: Roots;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'mapping-icon-packs-'));
  roots = new Roots([base]);
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const empty = (): Project =>
  projectWithLayer({
    name: 'P',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'L',
      color: '#D32F2F',
    },
  });

/** A project folder `name` with the given `mapping.json` text and files (path -> text). */
function folder(
  name: string,
  mapping: string,
  files: Record<string, string> = {},
): string {
  const dir = join(base, name);
  mkdirSync(join(dir, 'icons'), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), mapping);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
  return dir;
}

const withBrand = (): Project =>
  createIconPack(empty(), { id: 'brand', name: 'Brand', icons: brandSet });

async function load(name: string) {
  const location = await findProject(roots, name);
  return loadProject(roots, location);
}

describe('loadProject reads the icon packs', () => {
  it('fills the icons of a pack whose file is in the project folder', async () => {
    folder('ok', serialize(withBrand()), {
      'icons/brand.json': serializeIconPack(brandSet),
    });
    const loaded = await load('ok');
    const pack = loaded.project.iconPacks![0]!;
    expect(pack).toMatchObject({ id: 'brand', name: 'Brand', file: 'icons/brand.json' });
    expect(Object.keys(pack.icons!.icons)).toEqual(['home', 'star']);
  });

  it('leaves icons null when the file is missing', async () => {
    folder('missing', serialize(withBrand()));
    const pack = (await load('missing')).project.iconPacks![0]!;
    expect(pack.icons).toBeNull();
  });

  it('leaves icons null when the file is not valid JSON', async () => {
    folder('badjson', serialize(withBrand()), { 'icons/brand.json': '{ nope' });
    const pack = (await load('badjson')).project.iconPacks![0]!;
    expect(pack.icons).toBeNull();
  });

  it('leaves icons null when the file is not a valid mapping-icons file', async () => {
    const text = JSON.stringify({ format: 'mapping-icons', formatVersion: 4, icons: {} });
    folder('badicons', serialize(withBrand()), { 'icons/brand.json': text });
    const pack = (await load('badicons')).project.iconPacks![0]!;
    expect(pack.icons).toBeNull();
  });

  it('loads a project with no packs as before', async () => {
    folder('nopacks', serialize(empty()));
    expect((await load('nopacks')).project.iconPacks).toBeUndefined();
  });

  it('never asks the reader for a path outside icons/<name>.json', async () => {
    const outside = JSON.stringify(brandSet);
    writeFileSync(join(base, 'outside.json'), outside);
    const raw = JSON.parse(serialize(withBrand())) as Record<string, unknown>;
    for (const file of ['../outside.json', 'icons/../../outside.json', '/etc/passwd']) {
      raw.iconPacks = [{ id: 'brand', name: 'Brand', file }];
      const name = `escape-${file.replaceAll(/\W/g, '_')}`;
      const dir = folder(name, JSON.stringify(raw));
      const asked: string[] = [];
      const inner = folderReader(roots, dir);
      const reader = {
        text: (path: string) => {
          asked.push(path);
          return inner.text(path);
        },
        stamp: inner.stamp,
      };
      const location = await findProject(roots, name);
      // The project may fail its own checks (the file must be icons/<id>.json); what must not happen is the read.
      await loadProject(roots, location, undefined, { reader }).catch(() => undefined);
      expect(asked).not.toContain(file);
      expect(asked).toEqual(['mapping.json']);
    }
  });

  it('does not read a pack file that is a symbolic link out of the roots', async () => {
    const outsideRoots = mkdtempSync(join(tmpdir(), 'mapping-icon-outside-'));
    try {
      const target = join(outsideRoots, 'secret.json');
      writeFileSync(target, JSON.stringify(brandSet));
      const dir = folder('linked-out', serialize(withBrand()));
      symlinkSync(target, join(dir, 'icons', 'brand.json'));
      const pack = (await load('linked-out')).project.iconPacks![0]!;
      expect(pack.icons).toBeNull();
    } finally {
      rmSync(outsideRoots, { recursive: true, force: true });
    }
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Roots } from '../../mcp/paths';
import { personPhotoLocator } from '../../mcp/people';
import type { ProjectLocation } from '../../mcp/projects';

// The MCP renders find a profile's photo by its file name (`<id>.webp` or `<id>.jpg`). A profile id follows
// `PERSON_ID_RE` (`[A-Za-z0-9][A-Za-z0-9._-]*`), so a photo name can hold `_` and `.` as the app allows; a
// name that is not a photo name, or that leaves the `people/` folder, finds nothing.

let base: string;
let roots: Roots;
let location: ProjectLocation;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'mapping-photo-locator-'));
  const dir = join(base, 'telas');
  mkdirSync(join(dir, 'people'), { recursive: true });
  for (const name of ['ana_silva.webp', 'a.b.jpg', 'bruno-1.webp'])
    writeFileSync(join(dir, 'people', name), 'x');
  roots = new Roots([base]);
  location = { name: 'telas', dir, root: base, path: 'telas' };
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('personPhotoLocator', () => {
  it.each(['ana_silva.webp', 'a.b.jpg', 'bruno-1.webp'])(
    'finds the photo %s of a profile id the app accepts',
    async (name) => {
      const found = await personPhotoLocator(roots, location)(name);
      expect(found).not.toBeNull();
    },
  );

  it.each(['../mapping.json', 'ana/silva.webp', '.hidden.webp', 'ana.png', 'ana_silva'])(
    'finds nothing for %s',
    async (name) => {
      expect(await personPhotoLocator(roots, location)(name)).toBeNull();
    },
  );
});

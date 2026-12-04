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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  parseSpecText,
  serialize,
  type ProjectSpecialization,
} from '../../src/model';
import { Roots } from '../../mcp/paths';
import { packageImageLocatorOf } from '../../mcp/renderPreview';
import {
  findProject,
  loadProject,
  packageImageResolver,
  type LoadedProject,
} from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// PI2 (stage #2544): the MCP resolver reads a package image only for a specialization that the app
// treats as a package (a loaded spec and `specs/<id>/…`, `hasLoadedPackage`). Any other one is a
// missing file: the placeholder, with a note, and the image file is not read.

const EXAMPLE = join(__dirname, '../../examples/libraries/drawing-extras');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let roots: Roots;
let loaded: LoadedProject;
let packaged: ProjectSpecialization;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-package-resolver-'));
  const dir = join(base, 'telas');
  mkdirSync(join(dir, 'specs', 'images'), { recursive: true });
  mkdirSync(join(dir, 'specs', 'unloaded', 'images'), { recursive: true });
  cpSync(EXAMPLE, join(dir, 'specs', 'drawing-extras'), { recursive: true });
  // The image a non-package specialization would cite: `specs/plain.json` + `images/logo.png`.
  cpSync(join(EXAMPLE, 'images', 'logo.png'), join(dir, 'specs', 'images', 'logo.png'));
  // The same for a package folder whose spec did not load: only `spec: null` can refuse it.
  cpSync(
    join(EXAMPLE, 'images', 'logo.png'),
    join(dir, 'specs', 'unloaded', 'images', 'logo.png'),
  );
  const parsed = parseSpecText(
    readFileSync(join(EXAMPLE, 'drawing-extras.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  let p = projectWithLayer({
    name: 'Telas',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = applySpecialization(p, parsed.spec, {
    packageSpecName: 'drawing-extras.spec.json',
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'telas'));
  packaged = loaded.project.specializations.find((s) => s.id === 'drawing-extras')!;
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

/** `loaded` with one more specialization, a copy of the package one at another path. */
function withExtra(extra: ProjectSpecialization): LoadedProject {
  return {
    ...loaded,
    project: {
      ...loaded.project,
      specializations: [...loaded.project.specializations, extra],
    },
  };
}

describe('packageImageResolver: only a package specialization draws an image', () => {
  it('a package specialization draws each of its refs', async () => {
    const images = await packageImageResolver(
      roots,
      loaded,
    )([
      { specId: 'drawing-extras', asset: 'images/logo.png' },
      { specId: 'drawing-extras', asset: 'images/pattern.webp' },
      { specId: 'drawing-extras', asset: 'images/photo.jpg' },
    ]);
    for (const asset of ['images/logo.png', 'images/pattern.webp', 'images/photo.jpg']) {
      expect(images.get('drawing-extras', asset), asset).toBeDefined();
    }
    expect(images.notes).toEqual([]);
  });

  it('a standalone specialization citing an image that exists on disk gives the placeholder', async () => {
    const plain = withExtra({ ...packaged, id: 'plain', file: 'specs/plain.json' });
    const images = await packageImageResolver(
      roots,
      plain,
    )([{ specId: 'plain', asset: 'images/logo.png' }]);
    expect(images.get('plain', 'images/logo.png')).toBeUndefined();
    expect(images.notes).toHaveLength(1);
    expect(images.notes[0]).toContain('images/logo.png');
  });

  it('a specialization without a loaded spec gives the placeholder', async () => {
    const unloaded = withExtra({
      ...packaged,
      id: 'unloaded',
      file: 'specs/unloaded/unloaded.spec.json',
      spec: null,
    });
    const images = await packageImageResolver(
      roots,
      unloaded,
    )([{ specId: 'unloaded', asset: 'images/logo.png' }]);
    expect(images.get('unloaded', 'images/logo.png')).toBeUndefined();
    expect(images.notes).toHaveLength(1);
  });

  it('an unknown specId gives the placeholder and does not hide the known refs', async () => {
    const images = await packageImageResolver(
      roots,
      loaded,
    )([
      { specId: 'nobody', asset: 'images/logo.png' },
      { specId: 'drawing-extras', asset: 'images/logo.png' },
    ]);
    expect(images.get('nobody', 'images/logo.png')).toBeUndefined();
    expect(images.get('drawing-extras', 'images/logo.png')).toBeDefined();
    expect(images.notes).toHaveLength(1);
  });
});

// PF2 (stage #2966, decision 8): the preview gives the resolver a locator that reads the batch's package
// files, then the proposal folder, then the project copy.
describe('packageImageResolver: the preview locator', () => {
  const LOGO = 'specs/drawing-extras/images/logo.png';
  const proposalLogo = 'proposals/pp/specs/drawing-extras/images/logo.png';
  // As `componentPath` (renderPreview): only the folders the proposal brings are mapped.
  const mapped = (path: string): string =>
    path.startsWith('specs/drawing-extras/') ? `proposals/pp/${path}` : path;
  const bytes = (n: number) => new Uint8Array([n, n, n]);

  beforeAll(() => {
    const dir = join(base, 'telas');
    mkdirSync(join(dir, 'proposals', 'pp', 'specs', 'drawing-extras', 'images'), {
      recursive: true,
    });
    writeFileSync(join(dir, proposalLogo), bytes(2));
  });

  async function locate(
    files: ReadonlyMap<string, Uint8Array>,
    map: ((path: string) => string) | undefined,
    path: string,
  ) {
    return packageImageLocatorOf(roots, loaded.location, files, map)(path);
  }

  it('the batch comes first: an in-memory file keyed by its path, stamped by its SHA-256', async () => {
    const found = await locate(new Map([[LOGO, bytes(1)]]), mapped, LOGO);
    expect(found).not.toBeNull();
    expect(found).toMatchObject({ size: 3 });
    expect(found && 'key' in found && found.key).toContain(LOGO);
    expect(found && 'stamp' in found && found.stamp).toMatch(/^mem:[0-9a-f]{64}$/);
    expect(found && 'bytes' in found && [...found.bytes]).toEqual([1, 1, 1]);
  });

  it('then the proposal folder, then the project copy', async () => {
    const proposal = await locate(new Map(), mapped, LOGO);
    expect(proposal && 'real' in proposal && proposal.real).toContain(
      join('proposals', 'pp', 'specs', 'drawing-extras'),
    );
    // With no mapping (no package of the proposal), the project copy.
    const project = await locate(new Map(), undefined, LOGO);
    expect(project && 'real' in project && project.real).toContain(
      join('telas', 'specs', 'drawing-extras', 'images'),
    );
  });

  it('a package the batch carries is read only from the batch: an image its new version dropped is not found', async () => {
    // The project copy has `images/logo.png`; the batch's package of the same folder does not.
    const dropped = new Map([
      ['specs/drawing-extras/drawing-extras.spec.json', bytes(1)],
    ]);
    expect(await locate(dropped, undefined, LOGO)).toBeNull();
    // Another package's image still comes from the project copy.
    expect(await locate(dropped, undefined, 'specs/other/images/logo.png')).toBeNull();
  });

  it('a package the proposal brings is read only from the proposal folder', async () => {
    // `photo.jpg` is in the project copy but the proposal folder (`proposals/pp/…`) lacks it.
    expect(
      await locate(new Map(), mapped, 'specs/drawing-extras/images/photo.jpg'),
    ).toBeNull();
  });

  it('a path nobody has is null', async () => {
    expect(
      await locate(new Map(), mapped, 'specs/drawing-extras/images/none.png'),
    ).toBeNull();
  });

  it('the resolver reads through the locator and not the project copy; a null is the placeholder', async () => {
    const asked: string[] = [];
    const images = await packageImageResolver(roots, loaded, async (path) => {
      asked.push(path);
      return null;
    })([{ specId: 'drawing-extras', asset: 'images/logo.png' }]);
    expect(asked).toEqual([LOGO]);
    expect(images.get('drawing-extras', 'images/logo.png')).toBeUndefined();
    expect(images.notes).toHaveLength(1);
    expect(images.notes[0]).toContain('images/logo.png');
  });

  it('the locator is not asked for a specialization that is not a package', async () => {
    const plain = withExtra({ ...packaged, id: 'plain', file: 'specs/plain.json' });
    const asked: string[] = [];
    await packageImageResolver(roots, plain, async (path) => {
      asked.push(path);
      return null;
    })([{ specId: 'plain', asset: 'images/logo.png' }]);
    expect(asked).toEqual([]);
  });
});

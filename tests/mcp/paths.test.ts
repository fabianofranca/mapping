import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hasParentSegment, isWithin, Roots, scratchOverlap } from '../../mcp/paths';

// The server tests run only on Linux (CI `ubuntu-latest`); the two path checks
// that matter on Windows are tested here with `path.win32` (phase 8.5, M14).

describe('isWithin', () => {
  it.each([
    ['C:\\proj', 'C:\\proj', true],
    ['C:\\proj', 'C:\\proj\\store\\mapping.json', true],
    ['C:\\proj', 'c:\\PROJ\\store', true],
    ['C:\\proj\\', 'C:\\proj\\store', true],
    ['C:\\proj', 'C:\\project', false],
    ['C:\\proj', 'C:\\proj\\..\\outside', false],
    ['C:\\proj', 'C:\\', false],
    ['C:\\proj', 'D:\\proj\\store', false],
    ['\\\\server\\design', '\\\\server\\design\\store', true],
    ['\\\\server\\design', '\\\\server\\other\\store', false],
    ['\\\\server\\design', 'C:\\design\\store', false],
  ])('win32: %s contains %s? %s', (parent, child, expected) => {
    expect(isWithin(parent, child, path.win32)).toBe(expected);
  });

  it.each([
    ['/root', '/root/store', true],
    ['/root', '/root', true],
    ['/root', '/root-2/store', false],
    ['/root', '/', false],
    ['/root', '/ROOT/store', false],
  ])('posix (default): %s contains %s? %s', (parent, child, expected) => {
    expect(isWithin(parent, child)).toBe(expected);
    expect(isWithin(parent, child, path.posix)).toBe(expected);
  });
});

describe('hasParentSegment', () => {
  it.each([
    ['..\\outside', true],
    ['store\\..\\..\\outside', true],
    ['store/..\\outside', true],
    ['C:\\proj\\..', true],
    ['store\\a..b\\c', false],
    ['store\\..x', false],
    ['..store', false],
    ['store\\images', false],
  ])('%s → %s', (input, expected) => {
    expect(hasParentSegment(input)).toBe(expected);
  });
});

describe('Roots with scratch folders (input files)', () => {
  let base: string;
  let root: string;
  let scratch: string;
  let roots: Roots;

  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), 'mapping-scratch-paths-')));
    root = join(base, 'projects');
    scratch = join(base, 'scratch');
    mkdirSync(root);
    mkdirSync(scratch);
    roots = new Roots([root], base, [scratch]);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  const code = async (promise: Promise<unknown>): Promise<string | undefined> =>
    promise.then(
      () => undefined,
      (error: { code?: string }) => error.code,
    );

  it('exposes the scratch folders as given', () => {
    expect(roots.scratch).toEqual([scratch]);
    expect(new Roots([root]).scratch).toEqual([]);
  });

  it('a relative path found in a root wins over the scratch folder', async () => {
    writeFileSync(join(root, 'batch.json'), 'root');
    writeFileSync(join(scratch, 'batch.json'), 'scratch');
    expect((await roots.resolveInputFile('batch.json')).real).toBe(
      join(root, 'batch.json'),
    );
  });

  it('a relative path found only in the scratch folder', async () => {
    writeFileSync(join(scratch, 'batch.json'), 'scratch');
    const found = await roots.resolveInputFile('batch.json');
    expect(found.real).toBe(join(scratch, 'batch.json'));
    expect(found.scratch).toBe(true);
  });

  it('an absolute path inside the scratch folder (and inside a root)', async () => {
    writeFileSync(join(scratch, 'a.json'), '1');
    writeFileSync(join(root, 'b.json'), '2');
    expect(await roots.resolveInputFile(join(scratch, 'a.json'))).toMatchObject({
      real: join(scratch, 'a.json'),
      scratch: true,
    });
    expect(await roots.resolveInputFile(join(root, 'b.json'))).toMatchObject({
      real: join(root, 'b.json'),
      scratch: false,
    });
  });

  it('refuses `..`, an absolute path outside both and a link that leaves the scratch folder', async () => {
    const outside = join(base, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'x.json'), 'x');
    symlinkSync(join(outside, 'x.json'), join(scratch, 'link.json'));
    expect(await code(roots.resolveInputFile('../outside/x.json'))).toBe('outside-roots');
    expect(await code(roots.resolveInputFile(join(outside, 'x.json')))).toBe(
      'outside-roots',
    );
    expect(await code(roots.resolveInputFile('link.json'))).toBe('outside-roots');
    expect(await code(roots.resolveInputFile(join(scratch, 'link.json')))).toBe(
      'outside-roots',
    );
    await expect(roots.resolveInputFile(join(outside, 'x.json'))).rejects.toThrow(
      'outside the configured roots and scratch folders',
    );
  });

  it('an absolute path through a root that links into the scratch folder is accepted', async () => {
    mkdirSync(join(scratch, 'shots'));
    writeFileSync(join(scratch, 'shots', 'a.png'), '1');
    symlinkSync(join(scratch, 'shots'), join(root, 'shots'));
    const found = await roots.resolveInputFile(join(root, 'shots', 'a.png'));
    expect(found).toMatchObject({ real: join(scratch, 'shots', 'a.png'), scratch: true });
  });

  it('a relative path through a root link into the scratch folder resolves like its absolute path', async () => {
    // The link and its target have different names: the relative path is not found under the scratch folder.
    mkdirSync(join(scratch, 'pictures'));
    writeFileSync(join(scratch, 'pictures', 'a.png'), '1');
    symlinkSync(join(scratch, 'pictures'), join(root, 'shots'));
    const expected = { real: join(scratch, 'pictures', 'a.png'), scratch: true };
    expect(await roots.resolveInputFile('shots/a.png')).toMatchObject(expected);
    expect(await roots.resolveInputFile(join(root, 'shots', 'a.png'))).toMatchObject(
      expected,
    );
  });

  it('a relative path through a scratch link into a root resolves like its absolute path', async () => {
    writeFileSync(join(root, 'b.json'), '2');
    symlinkSync(join(root, 'b.json'), join(scratch, 'b-link.json'));
    const expected = { real: join(root, 'b.json'), scratch: false };
    expect(await roots.resolveInputFile('b-link.json')).toMatchObject(expected);
    expect(await roots.resolveInputFile(join(scratch, 'b-link.json'))).toMatchObject(
      expected,
    );
  });

  it('a relative link that leaves both areas is still outside-roots', async () => {
    const outside = join(base, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'x.json'), 'x');
    symlinkSync(outside, join(root, 'out'));
    symlinkSync(join(outside, 'x.json'), join(scratch, 'x-link.json'));
    expect(await code(roots.resolveInputFile('out/x.json'))).toBe('outside-roots');
    expect(await code(roots.resolveInputFile('x-link.json'))).toBe('outside-roots');
  });

  it('a missing file is path-not-found, and a missing scratch folder is not an error', async () => {
    expect(await code(roots.resolveInputFile('nothing.json'))).toBe('path-not-found');
    const lonely = new Roots([root], base, [join(base, 'not-created')]);
    expect(await code(lonely.resolveInputFile('nothing.json'))).toBe('path-not-found');
    expect(await lonely.realScratch()).toEqual([null]);
  });

  // Stage #2924 (#2926): a relative path may start with the folder's own name, the way an agent
  // writes it in a workspace (`scratch/batch.json` next to `projects/`).
  describe('a leading segment equal to the folder name', () => {
    it('`scratch/<file>` is the file in the scratch folder, also in a subfolder', async () => {
      mkdirSync(join(scratch, 'sub'));
      writeFileSync(join(scratch, 'batch.json'), 'scratch');
      writeFileSync(join(scratch, 'sub', 'b.json'), 'sub');
      expect(await roots.resolveInputFile('scratch/batch.json')).toMatchObject({
        real: join(scratch, 'batch.json'),
        scratch: true,
      });
      expect(await roots.resolveInputFile('scratch/sub/b.json')).toMatchObject({
        real: join(scratch, 'sub', 'b.json'),
        scratch: true,
      });
    });

    it('a leading `./` before the folder name is the same path', async () => {
      writeFileSync(join(scratch, 'batch.json'), 'scratch');
      expect((await roots.resolveInputFile('./scratch/batch.json')).real).toBe(
        join(scratch, 'batch.json'),
      );
    });

    it('`<root name>/<file>` is the file in that root', async () => {
      writeFileSync(join(root, 'b.json'), 'root');
      expect(await roots.resolveInputFile('projects/b.json')).toMatchObject({
        real: join(root, 'b.json'),
        scratch: false,
      });
    });

    it('the literal path still wins: `<root>/scratch/batch.json` before `<scratch>/batch.json`', async () => {
      mkdirSync(join(root, 'scratch'));
      writeFileSync(join(root, 'scratch', 'batch.json'), 'literal');
      writeFileSync(join(scratch, 'batch.json'), 'stripped');
      expect((await roots.resolveInputFile('scratch/batch.json')).real).toBe(
        join(root, 'scratch', 'batch.json'),
      );
    });

    // Stage #3283 (decision 8): the retry without the first segment never guesses between two folders.
    describe('two folders of the same base name', () => {
      let other: string;
      let both: Roots;

      beforeEach(() => {
        other = join(base, 'elsewhere', 'scratch');
        mkdirSync(other, { recursive: true });
        both = new Roots([root], base, [scratch, other]);
      });

      it('that both hold the file are ambiguous-path, with both absolute paths', async () => {
        writeFileSync(join(scratch, 'batch.json'), 'first');
        writeFileSync(join(other, 'batch.json'), 'second');
        const error = await both.resolveInputFile('scratch/batch.json').catch((e) => e);
        expect(error).toMatchObject({
          code: 'ambiguous-path',
          details: {
            path: 'scratch/batch.json',
            candidates: [join(scratch, 'batch.json'), join(other, 'batch.json')],
          },
        });
        expect(error.message).toContain('scratch/batch.json');
      });

      it('where only one holds the file, resolve to that one', async () => {
        writeFileSync(join(other, 'batch.json'), 'second');
        expect(await both.resolveInputFile('scratch/batch.json')).toMatchObject({
          real: join(other, 'batch.json'),
          scratch: true,
        });
        rmSync(join(other, 'batch.json'));
        writeFileSync(join(scratch, 'batch.json'), 'first');
        expect((await both.resolveInputFile('scratch/batch.json')).real).toBe(
          join(scratch, 'batch.json'),
        );
      });

      it('two configured folders that are links to the same real folder are one holder', async () => {
        const link = join(base, 'linked', 'scratch');
        mkdirSync(join(base, 'linked'));
        symlinkSync(scratch, link);
        writeFileSync(join(scratch, 'batch.json'), 'first');
        const linked = new Roots([root], base, [scratch, link]);
        expect(await linked.resolveInputFile('scratch/batch.json')).toMatchObject({
          real: join(scratch, 'batch.json'),
          scratch: true,
        });
      });

      it('the path as written keeps its order, whatever the retry would find', async () => {
        mkdirSync(join(root, 'scratch'));
        writeFileSync(join(root, 'scratch', 'batch.json'), 'literal');
        writeFileSync(join(scratch, 'batch.json'), 'first');
        writeFileSync(join(other, 'batch.json'), 'second');
        expect((await both.resolveInputFile('scratch/batch.json')).real).toBe(
          join(root, 'scratch', 'batch.json'),
        );
      });

      it('an absolute path is never ambiguous', async () => {
        writeFileSync(join(scratch, 'batch.json'), 'first');
        writeFileSync(join(other, 'batch.json'), 'second');
        expect((await both.resolveInputFile(join(other, 'batch.json'))).real).toBe(
          join(other, 'batch.json'),
        );
      });
    });

    it('a missing file is path-not-found with the path as given; the bare folder name is no file', async () => {
      const error = await roots.resolveInputFile('scratch/missing.json').catch((e) => e);
      expect(error).toMatchObject({
        code: 'path-not-found',
        message: 'path not found: scratch/missing.json',
      });
      expect(await code(roots.resolveInputFile('scratch'))).toBe('path-not-found');
      // Another first segment is not stripped.
      writeFileSync(join(scratch, 'batch.json'), 'scratch');
      expect(await code(roots.resolveInputFile('other/batch.json'))).toBe(
        'path-not-found',
      );
    });

    it('a link that leaves both areas is still outside-roots', async () => {
      const outside = join(base, 'outside');
      mkdirSync(outside);
      writeFileSync(join(outside, 'x.json'), 'x');
      symlinkSync(join(outside, 'x.json'), join(scratch, 'x-link.json'));
      expect(await code(roots.resolveInputFile('scratch/x-link.json'))).toBe(
        'outside-roots',
      );
    });
  });

  it('the scratch folder is read-only: no write or root path accepts it', async () => {
    writeFileSync(join(scratch, 'a.json'), '1');
    expect(await code(roots.resolveNew(join(scratch, 'new.json')))).toBe('outside-roots');
    expect(await code(roots.resolveNew('new.json', scratch))).toBe('unknown-root');
    expect(await code(roots.resolveExisting(join(scratch, 'a.json')))).toBe(
      'outside-roots',
    );
    expect(await code(roots.assertInside(join(scratch, 'a.json')))).toBe('outside-roots');
    expect(await roots.locate(join(scratch, 'a.json'))).toBeNull();
  });
});

describe('scratchOverlap', () => {
  let base: string;
  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), 'mapping-scratch-overlap-')));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('a scratch folder inside a root', () => {
    const root = join(base, 'projects');
    const scratch = join(root, 'tmp');
    mkdirSync(scratch, { recursive: true });
    expect(scratchOverlap([root], [scratch])).toEqual({ root, scratch });
  });

  it('a root inside a scratch folder', () => {
    const scratch = join(base, 'scratch');
    const root = join(scratch, 'inner');
    mkdirSync(root, { recursive: true });
    expect(scratchOverlap([root], [scratch])).toEqual({ root, scratch });
  });

  it('the same folder, also when written differently', () => {
    const root = join(base, 'projects');
    mkdirSync(root);
    expect(scratchOverlap([root], [root])).toEqual({ root, scratch: root });
    expect(scratchOverlap([root], [`${root}/`])).not.toBeNull();
  });

  it('an overlap only through a real path (a symbolic link)', () => {
    const root = join(base, 'projects');
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(join(root, 'tmp'), { recursive: true });
    mkdirSync(elsewhere);
    symlinkSync(join(root, 'tmp'), join(elsewhere, 'link'));
    const scratch = join(elsewhere, 'link');
    expect(scratchOverlap([root], [scratch])).toEqual({ root, scratch });
    // The other way: the root is the link.
    const linkedRoot = join(base, 'linked-root');
    symlinkSync(root, linkedRoot);
    const inside = join(root, 'tmp');
    expect(scratchOverlap([linkedRoot], [inside])).toEqual({
      root: linkedRoot,
      scratch: inside,
    });
  });

  it('a scratch folder that does not exist yet is compared by its path', () => {
    const root = join(base, 'projects');
    mkdirSync(root);
    const inside = join(root, 'not-created');
    expect(scratchOverlap([root], [inside])).toEqual({ root, scratch: inside });
    expect(scratchOverlap([root], [join(base, 'not-created')])).toBeNull();
  });

  it('a root that does not exist yet, under a link into the scratch area, overlaps', () => {
    const scratch = join(base, 'b', 'projects', 'tmp');
    mkdirSync(join(base, 'b'));
    symlinkSync(join(base, 'b'), join(base, 'link'));
    const root = join(base, 'link', 'projects');
    expect(scratchOverlap([root], [scratch])).toEqual({ root, scratch });
    expect(scratchOverlap([join(base, 'link', 'other')], [scratch])).toBeNull();
  });

  it('sibling folders do not overlap', () => {
    const projects = join(base, 'projects');
    const specializations = join(base, 'specializations');
    const scratch = join(base, 'scratch');
    const alike = join(base, 'projects-tmp');
    for (const dir of [projects, specializations, scratch, alike]) mkdirSync(dir);
    expect(scratchOverlap([projects, specializations], [scratch, alike])).toBeNull();
    expect(scratchOverlap([projects], [])).toBeNull();
  });
});

describe('Roots: a path written from a root folder name (D10)', () => {
  let base: string;
  let projects: string;
  let specs: string;
  let roots: Roots;

  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), 'mapping-root-name-')));
    projects = join(base, 'projects');
    specs = join(base, 'specializations');
    mkdirSync(join(specs, 'pkg'), { recursive: true });
    mkdirSync(projects);
    roots = new Roots([projects, specs], base);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  const failure = async (promise: Promise<unknown>): Promise<Record<string, unknown>> =>
    promise.then(
      () => ({}),
      (error: { code: string; details?: Record<string, unknown> }) =>
        ({ code: error.code, ...error.details }) as Record<string, unknown>,
    );

  it('finds the folder without the first segment when it names a root', async () => {
    expect((await roots.resolveExisting('specializations/pkg')).real).toBe(
      join(specs, 'pkg'),
    );
  });

  it('a path found as written wins over the stripped one', async () => {
    mkdirSync(join(projects, 'specializations', 'pkg'), { recursive: true });
    expect((await roots.resolveExisting('specializations/pkg')).real).toBe(
      join(projects, 'specializations', 'pkg'),
    );
  });

  it('two roots of the same base name that both hold it are ambiguous, with the candidates', async () => {
    const other = join(base, 'elsewhere', 'specializations');
    mkdirSync(join(other, 'pkg'), { recursive: true });
    const twice = new Roots([specs, other], base);
    const failed = await failure(twice.resolveExistingAll('specializations/pkg'));
    expect(failed.code).toBe('ambiguous-path');
    expect(failed.candidates).toEqual([join(specs, 'pkg'), join(other, 'pkg')]);
  });

  it('a path found nowhere names the roots and the rule', async () => {
    const failed = await failure(roots.resolveExisting('specializations/missing'));
    expect(failed.code).toBe('path-not-found');
    expect(failed.roots).toEqual([projects, specs]);
    expect(String(failed.hint)).toMatch(/root/);
  });

  it('an input file that is not found names the roots and the scratch folders', async () => {
    const scratch = join(base, 'scratch');
    const withScratch = new Roots([projects, specs], base, [scratch]);
    const failed = await failure(withScratch.resolveInputFile('nothing.json'));
    expect(failed.code).toBe('path-not-found');
    expect(failed.roots).toEqual([projects, specs]);
    expect(failed.scratch).toEqual([scratch]);
    expect(typeof failed.hint).toBe('string');
  });
});

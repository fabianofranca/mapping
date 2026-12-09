// Every distributed library package (`libraries/` and `examples/libraries/`) has no Catalog markdown
// warning (stage #4355, FN3, decision 14): the `.md` files it cites are well formed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintCatalogMarkdown } from '../../src/model';
import { validateLibrary } from '../../src/model/library';

const REPO = join(__dirname, '../..');

function listDisk(root: string, dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listDisk(root, join(dir, e.name))
      : [relative(root, join(dir, e.name)).split('\\').join('/')],
  );
}

function packages(base: string): string[] {
  const dir = join(REPO, base);
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => join(dir, e.name));
}

const ROOTS = [...packages('libraries'), ...packages('examples/libraries')];
const TEXT = /\.(md|json)$/;

describe('distributed library packages: no markdown warning', () => {
  for (const root of ROOTS) {
    const files = listDisk(root, root).filter((p) => TEXT.test(p));
    const specs = files.filter((p) => /\.spec\.json$/.test(p));
    if (specs.length !== 1) continue;
    // The Material 3 package validates in about 4 s: a 5 s limit is too tight on a loaded runner.
    it(relative(REPO, root), { timeout: 30_000 }, () => {
      const input = files.map((path) => ({
        path,
        text: readFileSync(join(root, path), 'utf8'),
      }));
      const report = validateLibrary({ files: input, specPath: specs[0] });
      const md = report.warnings.filter((w) => w.code?.startsWith('library.md'));
      expect(md).toEqual([]);
      for (const f of input.filter((x) => x.path.endsWith('.md'))) {
        expect(lintCatalogMarkdown(f.text), f.path).toEqual([]);
      }
    });
  }

  it('finds the packages it checks', () => {
    expect(ROOTS.length).toBeGreaterThan(10);
    expect(existsSync(join(REPO, 'libraries/notes'))).toBe(true);
  });
});

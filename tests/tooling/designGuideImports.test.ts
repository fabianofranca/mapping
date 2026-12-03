// @vitest-environment node
// Stage #3585 (DG4, decision 8): the long text of the design guide stays out of the app's bundle.
// `src/model/index.ts` and `src/model/design/index.ts` do not export `guide/` or `guideText.ts`, and
// no file under `src/` outside `src/model/design/` imports them. Only `mcp/` and the tests do.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve('src');
const DESIGN = join(SRC, 'model', 'design');
const GUIDE_DIR = join(DESIGN, 'guide');
const GUIDE_TEXT = join(DESIGN, 'guideText');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'node_modules') continue;
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

/** The module specifiers a file imports or re-exports (static, dynamic and `export … from`). */
function specifiers(code: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) found.push(match[1]!);
  }
  return found;
}

function reachesGuide(fromFile: string, specifier: string): boolean {
  if (!specifier.startsWith('.')) return false;
  const target = resolve(fromFile, '..', specifier).replace(/\.(ts|tsx)$/, '');
  return (
    target === GUIDE_DIR || target.startsWith(GUIDE_DIR + sep) || target === GUIDE_TEXT
  );
}

describe('design guide text: out of the app bundle', () => {
  it('the checker finds the three ways to reach the guide', () => {
    const file = join(SRC, 'ui', 'x.ts');
    expect(specifiers("import { a } from '../model/design/guide';")).toEqual([
      '../model/design/guide',
    ]);
    expect(specifiers("export * from '../model/design/guideText';")).toEqual([
      '../model/design/guideText',
    ]);
    expect(
      specifiers("const m = await import('../model/design/guide/spacing');"),
    ).toEqual(['../model/design/guide/spacing']);
    expect(reachesGuide(file, '../model/design/guide')).toBe(true);
    expect(reachesGuide(file, '../model/design/guide/spacing')).toBe(true);
    expect(reachesGuide(file, '../model/design/guideText')).toBe(true);
    expect(reachesGuide(file, '../model/design/rules')).toBe(false);
    expect(reachesGuide(file, 'react')).toBe(false);
  });

  it('src/model/index.ts and src/model/design/index.ts do not export guide/ or guideText.ts', () => {
    for (const file of [join(SRC, 'model', 'index.ts'), join(DESIGN, 'index.ts')]) {
      const code = readFileSync(file, 'utf8');
      for (const spec of specifiers(code)) {
        expect(
          reachesGuide(file, spec),
          `${relative(process.cwd(), file)} → ${spec}`,
        ).toBe(false);
      }
    }
  });

  it('no file under src/ outside src/model/design/ imports them', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (file.startsWith(DESIGN + sep)) continue;
      const code = readFileSync(file, 'utf8');
      for (const spec of specifiers(code)) {
        if (reachesGuide(file, spec))
          offenders.push(`${relative(process.cwd(), file)} → ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('inside src/model/design/, only guideText.ts imports the guide', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(DESIGN)) {
      if (file.startsWith(GUIDE_DIR + sep) || file === GUIDE_TEXT + '.ts') continue;
      for (const spec of specifiers(readFileSync(file, 'utf8'))) {
        if (reachesGuide(file, spec))
          offenders.push(`${relative(process.cwd(), file)} → ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the embeddable viewer, which bundles src/model, does not import it either', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(resolve('viewer'))) {
      for (const spec of specifiers(readFileSync(file, 'utf8'))) {
        if (/design\/guide(Text)?(\/|$)/.test(spec)) {
          offenders.push(`${relative(process.cwd(), file)} → ${spec}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('only mcp/ reads it, by path', () => {
    // `mcp/` imports `guideText` by path; that is the allowed reader.
    const docs = readFileSync(resolve('mcp', 'docs.ts'), 'utf8');
    expect(specifiers(docs)).toContain('../src/model/design/guideText');
  });
});

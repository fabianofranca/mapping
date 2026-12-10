import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arrowLook, deserialize } from '../../src/model';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { readProjectZip } from '../../src/storage/zip';
import { ARROWS, CARDS, files, relationsZip } from '../e2e/relationsKotlinFixture';

// `examples/relations-kotlin.zip`: the Kotlin library applied with twelve cards and the six relation arrows of
// the Relation type (delivery #4300, A3; decision 17), for script R100. The zip comes from
// `tests/e2e/relationsKotlinFixture.ts`. To generate it again: `npm run build:relations-kotlin`.

const EXAMPLE = 'examples/relations-kotlin.zip';
const HINT = 'Run `npm run build:relations-kotlin` to regenerate the zip.';

async function readExample() {
  const read = await readProjectZip(new Blob([readFileSync(EXAMPLE)]));
  if (!read.ok) throw new Error(`unreadable zip: ${read.error}`);
  const parsed = deserialize(read.files.mapping, undefined, read.files.specs);
  if (!parsed.ok) throw new Error(`invalid mapping.json: ${parsed.error.code}`);
  return parsed.project;
}

describe('Kotlin relations example zip', () => {
  it('examples/relations-kotlin.zip is up to date with the generator', async () => {
    if (process.env.UPDATE_EXAMPLES === '1') {
      writeFileSync(EXAMPLE, await relationsZip());
    }
    const expected = files();
    const zip = await JSZip.loadAsync(readFileSync(EXAMPLE));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]?.dir);
    expect(names.sort(), HINT).toEqual([...expected.keys()].sort());
    for (const [path, content] of expected) {
      const entry = zip.file(path);
      if (typeof content === 'string') {
        expect(await entry?.async('string'), `${path}. ${HINT}`).toBe(content);
      } else {
        const bytes = Buffer.from((await entry?.async('uint8array')) ?? []);
        expect(bytes.equals(content), `${path}. ${HINT}`).toBe(true);
      }
    }
  });

  it('the specs/kotlin/ package of the zip is a valid library with the Relation type', async () => {
    const zip = await JSZip.loadAsync(readFileSync(EXAMPLE));
    const prefix = 'specs/kotlin/';
    const libFiles: LibraryFile[] = [];
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir || !name.startsWith(prefix)) continue;
      libFiles.push({
        path: name.slice(prefix.length),
        text: await entry.async('string'),
      });
    }
    expect(libFiles.map((f) => f.path)).toContain('docs/relation.md');
    const report = validateLibrary({ files: libFiles, specPath: 'kotlin.spec.json' });
    expect(report.errors.map((i) => `${i.file} ${i.path} ${i.message}`)).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('the app reads the zip: one plain container, kotlin@6 and the twelve cards', async () => {
    const p = await readExample();
    expect(p.specializations.map((s) => `${s.id}@${s.version}`)).toEqual(['kotlin@6']);
    expect(p.project.name).toBe('Kotlin Relations');
    expect(p.containers).toHaveLength(1);
    expect(p.containers[0]?.file).toBeNull();
    expect(p.containers[0]?.background).not.toBeNull();
    const names = p.annotations
      .filter((a) => a.type?.typeId !== 'relation')
      .map((a) => a.values?.name);
    expect(names).toHaveLength(12);
    expect(names.sort()).toEqual(CARDS.map((c) => c.name).sort());
  });

  it('the six arrows are named by the convention, each with its Relation and its own look', async () => {
    const p = await readExample();
    expect(p.arrows).toHaveLength(6);
    const nameOfMarking = (markingId: string): unknown => {
      const owner = p.annotations.find(
        (a) => a.markingId === markingId && a.type?.typeId !== 'relation',
      );
      return owner?.values?.name;
    };
    for (const spec of ARROWS) {
      const arrow = p.arrows.find((a) => a.name === spec.label);
      expect(arrow, spec.label).toBeDefined();
      if (arrow === undefined) continue;
      expect(nameOfMarking(arrow.from), spec.label).toBe(spec.from);
      expect(nameOfMarking(arrow.to), spec.label).toBe(spec.to);
      const relation = p.annotations.find(
        (a) => a.markingId === arrow.id && a.type?.typeId === 'relation',
      );
      expect(relation?.values?.kind, spec.label).toBe(spec.kind);
      expect(arrowLook(p, arrow), spec.label).toMatchObject(spec.look);
    }
  });
});

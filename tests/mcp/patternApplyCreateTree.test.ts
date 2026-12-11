import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Project } from '../../src/model';
import { buildCatalog } from '../../src/model/catalog';
import { createPatternScreen } from '../../src/model/patternApply';
import { builtinFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  loadScreenLibrary,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { applyBatch, libraryWorkspace, type Served } from './createTreeSupport';

// `createPatternScreen` (stage #3658, A1, decision 14) lays the tree out exactly as `add_container` and
// `create_tree` of the MCP batch do: the same markings, rectangles and types, measured with the server's measurer
// (this is why the test runs in the `mcp` project).

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const SIZE = { width: 390, height: 844, background: '#FFFFFF' };

let served: Served;
beforeAll(async () => {
  served = await libraryWorkspace([UI]);
});
afterAll(async () => {
  await served.close();
});

/** The markings of a container as the comparison reads them: rectangle, parent depth and annotation type. */
function shape(p: Project, containerId: string) {
  const inside = p.markings.filter((m) => m.containerId === containerId);
  const depth = (id: string | null): number =>
    id === null ? 0 : 1 + depth(inside.find((m) => m.id === id)?.parentId ?? null);
  return inside.map((m) => ({
    rect: m.rect,
    depth: depth(m.parentId),
    types: p.annotations.filter((a) => a.markingId === m.id).map((a) => a.type?.typeId),
  }));
}

describe('createPatternScreen against create_tree', () => {
  it.each(['team-list', 'team-list-wide'])(
    'lays out %s as create_tree does',
    async (id) => {
      const catalog = buildCatalog(libraryFiles(UI), { proofs: false });
      const pattern = catalog.patterns.find((p) => p.pattern.id === id)!;
      const { project: theirs } = await applyBatch(served, [
        { op: 'add_container', as: '$main', name: pattern.pattern.name, ...SIZE },
        { op: 'create_tree', container: '$main', tree: pattern.file!.tree },
      ]);
      const reference = theirs.containers.find((c) => c.name === pattern.pattern.name)!;
      const loaded = loadScreenLibrary(UI);
      let n = 0;
      const out = createPatternScreen(
        loaded.base,
        { pattern, ...SIZE, states: false },
        {
          catalog: loaded.catalog,
          measure: measurerFor(builtinFontBook()),
          newId: () => `P${++n}`,
        },
      );
      if (!out.ok) throw new Error(JSON.stringify(out.problems));
      const mine = shape(out.project, out.containerIds[0]!);
      expect(mine.length).toBeGreaterThan(3);
      expect(mine).toEqual(shape(theirs, reference.id));
    },
  );
});

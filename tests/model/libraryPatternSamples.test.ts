// @vitest-environment node
// Owner's decision 8 of stage #3591: a pattern file never refuses what creation accepts. Each valid sample
// tree of the shared libraries (`tests/support/treeSamples.ts`), written without aliases as the pattern file of
// its library, gives no error from `validateLibrary`.
import { describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SCREEN_LIBRARIES, libraryFiles, readSpecJson } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';

/** The node without the keys a pattern does not store. */
function withoutAliases(node: IntentNode): IntentNode {
  const { children, ...rest } = node;
  delete rest.as;
  delete rest.annotationAs;
  return children === undefined
    ? rest
    : { ...rest, children: children.map(withoutAliases) };
}

const FILE = 'patterns/sample.json';

describe.each(SCREEN_LIBRARIES.map((lib) => [lib.id, lib] as const))(
  'the sample trees of %s as a pattern file',
  (_id, lib) => {
    const samples = Object.entries(treeSamples(lib)).filter(
      (entry): entry is [string, IntentNode] => entry[1] !== undefined,
    );
    const spec = readSpecJson(lib);

    it.each(samples)('the %s sample is accepted by validateLibrary', (_name, tree) => {
      const files: LibraryFile[] = libraryFiles(lib).map((f) =>
        f.path === lib.specFile
          ? {
              path: f.path,
              text: JSON.stringify({
                ...spec,
                formatVersion: 32,
                patterns: [{ id: 'sample', name: 'Sample', file: FILE }],
              }),
            }
          : f,
      );
      files.push({ path: FILE, text: JSON.stringify({ tree: withoutAliases(tree) }) });
      const report = validateLibrary({ files, specPath: lib.specFile, level: 2 });
      expect(report.errors).toEqual([]);
    });
  },
);

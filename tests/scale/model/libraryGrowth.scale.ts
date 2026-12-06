import { describe, it } from 'vitest';
import { buildCatalog } from '../../../src/model/catalog';
import { libraryProofSteps, type LibraryFile } from '../../../src/model/library';
import { GROWTH_OPTIONS, expectLinearGrowth } from '../../support/growth';
import { largeLibrary } from '../../support/largeLibrary';

// Growth case of the Catalog (stage #4339, CK1): a library of 20 components and one of 80 (4×), the
// structural build and the drained proof steps each with a ratio under `GROWTH_LIMIT` (6×). `n` counts
// components here, not markings, and each run is tens of milliseconds, so a few rounds are enough.
const build = (components: number): { readonly files: LibraryFile[] } => ({
  files: largeLibrary({ components }),
});

const SIZES = { n: 20, factor: 4, warmup: 3, runs: 9 } as const;

describe('library growth (n = 20, 4n = 80 components)', () => {
  it(
    'builds the catalog structure (levels 1 and 2, the layers, the entries)',
    GROWTH_OPTIONS,
    () => {
      expectLinearGrowth('buildCatalog (proofs: false)', {
        ...SIZES,
        build,
        run: (p) => buildCatalog(p.files, { proofs: false }),
      });
    },
  );

  it(
    'drains the proof steps (levels 1 and 2, every drawing case, the icon options)',
    GROWTH_OPTIONS,
    () => {
      expectLinearGrowth('libraryProofSteps drained', {
        ...SIZES,
        build,
        run: (p) => {
          const steps = libraryProofSteps({ files: p.files });
          while (steps.next());
          return steps.report();
        },
      });
    },
  );
});

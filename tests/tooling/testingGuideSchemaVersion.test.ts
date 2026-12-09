import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '../../src/model/types';

// Finding F1 of #3132: R60.3 expected `schemaVersion` 26 while the app writes 27 (R55.3 said 25). The test
// ties every `schemaVersion` number a script row of `docs/TESTING.md` expects to `SCHEMA_VERSION`.

const guide = readFileSync('docs/TESTING.md', 'utf8').split('\n');

describe('the scripts of the guide follow SCHEMA_VERSION', () => {
  it('every `schemaVersion` N of a script row is the current version', () => {
    const stale: string[] = [];
    guide.forEach((line, i) => {
      if (!/^\| R\d+(\.\d+)* \|/.test(line)) return;
      for (const m of line.matchAll(/schemaVersion`? `?(\d+)/g)) {
        if (Number(m[1]) !== SCHEMA_VERSION) {
          stale.push(`${line.split(' |')[0]} (line ${i + 1}) says ${m[1]}`);
        }
      }
    });
    expect(stale, `expected ${SCHEMA_VERSION}`).toEqual([]);
  });
});

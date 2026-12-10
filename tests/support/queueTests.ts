import { readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * The files of the `queue` Vitest project (decision 18 of #4717): the tests of the queue's own tooling
 * (`painel.py`, the queue skills' text). They run in the CI `queue-tests` job, which `queue-paths` skips on a
 * PR that touches no queue or process file (`scripts/ci/queuePaths.mjs`), and in the local `npm test`. The `app`
 * project excludes them, so every file runs once.
 *
 * A new file whose name starts with `queue` joins on its own; any other file that uses `tests/support/painel`
 * is added to `EXTRA` (`tests/tooling/painelSpawnGuard.test.ts` fails otherwise).
 */
const TOOLING = 'tests/tooling';

/** Files outside the `queue*.test.ts` pattern that are part of the project. */
const EXTRA = [
  'painelHarness',
  'detailingAppendMarker',
  'detailingDelivery',
  'detailingPhaseAfter',
  'flowDelivery',
  'flowParallelPhases',
  'swarmHarnessDocs',
].map((name) => `${TOOLING}/${name}.test.ts`);

function queueTests(): string[] {
  const root = path.resolve(__dirname, '../..');
  const named = readdirSync(path.join(root, TOOLING))
    .filter((file) => /^queue.*\.test\.ts$/.test(file))
    .map((file) => `${TOOLING}/${file}`);
  return [...named, ...EXTRA].sort();
}

export const QUEUE_TESTS: string[] = queueTests();

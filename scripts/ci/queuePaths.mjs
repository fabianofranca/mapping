// Decides whether the CI runs the `queue-tests` job (delivery #4717, decisions 19 and 20). Node only.
//   node scripts/ci/queuePaths.mjs --event <name> --base <branch> [--files <file> | --listing-failed]
//     `<file>` holds the PR's file names, one per line (`gh api repos/<repo>/pulls/<n>/files --paginate --jq '.[].filename'`).
//     Writes two lines: `run=<true|false>` and `reason=<text>` (the first one goes to `GITHUB_OUTPUT`).
// `run` is `true` unless the event is a `pull_request` into a branch other than `main` whose files all lie outside
// `QUEUE_PATHS`. Whatever cannot be decided (no list, a failed listing, GitHub's 3,000-file cap) runs the tests.
import { readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const USAGE =
  'Usage: node scripts/ci/queuePaths.mjs --event <name> --base <branch> [--files <file> | --listing-failed]';

/** The fast-track list of `.agents/skills/via-rapida/SKILL.md` plus the queue tests' own support. `dir/**` is a folder, `x*` a prefix. */
export const QUEUE_PATHS = [
  '.agents/**',
  '.claude/**',
  'docs/PROCESS.md',
  'docs/FLOW.md',
  'docs/TESTING-NUVEM.md',
  'docs/HARNESSES.md',
  'AGENTS.md',
  'CLAUDE.md',
  '.github/**',
  'scripts/ci/**',
  'tests/tooling/**',
  'docs/WORKER-PROTOCOL.md',
  'tests/support/painel*',
  'tests/support/queueTests.ts',
  'tests/support/appendOnly.ts',
  // Read by many queue tests (decision outside #4776's list: the guard's import rule needs them here).
  'tests/support/textSlice.ts',
  'tests/support/contextMeasure.ts',
  'vite.config.ts',
  'package.json',
  'package-lock.json',
];

/** GitHub's cap on the files of a pull request: a list this long may be cut. */
export const LISTING_CAP = 3000;

/** Whether `file` (repo-relative, forward slashes) matches an entry of `QUEUE_PATHS`. */
export function isQueuePath(file) {
  return QUEUE_PATHS.some((pattern) => {
    if (pattern.endsWith('/**')) return file.startsWith(pattern.slice(0, -2));
    if (pattern.endsWith('*')) return file.startsWith(pattern.slice(0, -1));
    return file === pattern;
  });
}

/** `{ run, reason }` by the rules of decision 19, in this order. */
export function decideQueueRun({ event, base, files, listingFailed = false }) {
  if (event !== 'pull_request')
    return { run: true, reason: `event ${event} is not a pull_request` };
  if (base === 'main')
    return { run: true, reason: 'the PR base is main (the epic delivery)' };
  if (listingFailed || !files) return { run: true, reason: 'the file listing failed' };
  if (files.length >= LISTING_CAP)
    return { run: true, reason: `the PR lists ${files.length} files (GitHub's cap)` };
  const hit = files.find(isQueuePath);
  if (hit) return { run: true, reason: `${hit} is a queue or process file` };
  return { run: false, reason: `no queue or process file among ${files.length} files` };
}

function option(args, name) {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

function main(args) {
  const event = option(args, '--event');
  const base = option(args, '--base');
  if (event === undefined || base === undefined) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const listingFailed = args.includes('--listing-failed');
  const file = option(args, '--files');
  let files;
  if (file !== undefined) {
    try {
      files = readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line !== '');
    } catch {
      files = undefined;
    }
  }
  const { run, reason } = decideQueueRun({ event, base, files, listingFailed });
  process.stdout.write(`run=${run}\nreason=${reason}\n`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

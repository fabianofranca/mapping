// Measures `dist/index.html` and its growth over the PR's base (stage #4973, decisions 3 and 7). Node only.
//   node scripts/ci/distSize.mjs --file <path> [--base-file <path> --base-label <short sha>]
//                                [--base-missing <reason>] [--summary <file>]
//     Appends the Markdown to `--summary` (stdout without it) and prints the `::warning` line on stdout when the
//     growth over the base is above `GROWTH_WARNING_BYTES`. Exit 0 on every valid call, 2 on a usage error.
// It is not a risk trigger: it never fails CI (the `dist/index.html size` step of `ci.yml` only warns).
import { appendFileSync, realpathSync, statSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const USAGE =
  'Usage: node scripts/ci/distSize.mjs --file <path> [--base-file <path> --base-label <short sha>] [--base-missing <reason>] [--summary <file>]';

/** A growth strictly above this many bytes (100 KiB) over the base gives the warning. */
export const GROWTH_WARNING_BYTES = 100 * 1024;

const kib = (bytes) => (bytes / 1024).toFixed(1);
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

/** `{ summary, warning }`: the Markdown lines and the annotation (`null` at or below the threshold). */
export function report({ size, baseSize, baseLabel, baseMissing }) {
  const lines = ['### dist/index.html', '', `${size} bytes (${kib(size)} KiB).`, ''];
  if (baseSize === undefined) {
    lines.push(`Base: not measured (${baseMissing}).`);
    return { summary: lines.join('\n'), warning: null };
  }
  const growth = size - baseSize;
  const sign = growth > 0 ? '+' : '';
  lines.push(
    `Base ${baseLabel}: ${baseSize} bytes (${kib(baseSize)} KiB); growth ${signed(growth)} bytes (${sign}${kib(growth)} KiB).`,
  );
  const warning =
    growth > GROWTH_WARNING_BYTES
      ? `::warning file=dist/index.html::dist/index.html grew ${growth} bytes (${kib(growth)} KiB) over the base ${baseLabel}, above the 100 KiB warning: check for an accidental embed (a font, an image, a duplicated dependency).`
      : null;
  return { summary: lines.join('\n'), warning };
}

const FLAGS = ['--file', '--base-file', '--base-label', '--base-missing', '--summary'];

/** The flags as `{ name: value }`, or `null` for an unknown flag or a flag with no value. */
function parse(args) {
  const out = {};
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (!FLAGS.includes(args[i]) || value === undefined) return null;
    out[args[i]] = value;
  }
  return out;
}

function sizeOf(path) {
  try {
    return statSync(path).size;
  } catch {
    return undefined;
  }
}

function usage(message) {
  process.stderr.write(`${message ? `${message}\n` : ''}${USAGE}\n`);
  return 2;
}

function main(args) {
  const flags = parse(args);
  if (!flags) return usage('Unknown flag or missing value.');
  if (flags['--file'] === undefined) return usage('--file is required.');
  if (flags['--base-file'] !== undefined && flags['--base-missing'] !== undefined)
    return usage('--base-file and --base-missing are mutually exclusive.');
  const size = sizeOf(flags['--file']);
  if (size === undefined) return usage(`Cannot read ${flags['--file']}.`);
  let baseSize;
  let baseMissing = flags['--base-missing'] ?? 'no base given';
  if (flags['--base-file'] !== undefined) {
    baseSize = sizeOf(flags['--base-file']);
    if (baseSize === undefined) baseMissing = 'base file unreadable';
  }
  const { summary, warning } = report({
    size,
    baseSize,
    baseLabel: flags['--base-label'] ?? 'base',
    baseMissing,
  });
  if (flags['--summary'] !== undefined)
    appendFileSync(flags['--summary'], `${summary}\n`);
  else process.stdout.write(`${summary}\n`);
  if (warning) process.stdout.write(`${warning}\n`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

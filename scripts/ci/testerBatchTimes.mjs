// The tester's batch times (stage #3995, phase TB1). Node only, no dependencies; it does not import
// `scripts/testing/cloud.mjs` (which loads Playwright at the top).
// The pure part of the context hook's batch records (`contextGuard.mjs`): the batch and the working folder
// read from the briefing of `consulta.subagente` (`docs/TESTING-NUVEM-CONSULTA.md`), the batch to script
// name mapping, and the line the hook appends to `<working folder>/apoio/tempos.log`. The line is byte for
// byte what `mark` of `cloud.mjs` writes (`<name> <start|end> <ISO 8601 UTC>`), so `temposFromLog` and
// `cloud.mjs tempos` read it with no change.
import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import process from 'node:process';

const BATCH_LINE = /^[ \t]*-[ \t]+Batch:[ \t]*(\S+)/m;
const FOLDER_LINE = /^[ \t]*-[ \t]+Working folder:[ \t]*(\S+)/m;
/** `R<n>`, `R<n>.<k>[a]`, and a range `R<n>.<k>[a]-[R<n>.]<k>[a]` (`R25.21-R25.40`, `R6.8a-R6.11`). */
const SCRIPT_BATCH = /^R(\d+)(?:\.\d+[a-z]?)?(?:-(?:R\d+\.)?\d+[a-z]?)?$/;
const OWN_NAMES = ['secao6', 'visual'];

/** Strips the backticks a briefing may wrap a value in. */
function unwrap(value) {
  return value.replace(/^`+|`+$/g, '');
}

/**
 * The `- Batch:` and `- Working folder:` values of a subagent briefing (the first word of each), or `null`
 * when the prompt is not a string or lacks either line.
 */
export function readBriefing(prompt) {
  if (typeof prompt !== 'string') return null;
  const batch = BATCH_LINE.exec(prompt);
  const folder = FOLDER_LINE.exec(prompt);
  if (!batch || !folder) return null;
  const lote = unwrap(batch[1]);
  const pasta = unwrap(folder[1]);
  return lote === '' || pasta === '' ? null : { lote, pasta };
}

/**
 * The script name of a batch (decision 4 of stage #3995): `R<n>` for `R<n>`, `R<n>.<k>` and a range;
 * `secao6` and `visual` for themselves; `null` for anything else.
 */
export function batchName(batch) {
  if (typeof batch !== 'string') return null;
  if (OWN_NAMES.includes(batch)) return batch;
  const found = SCRIPT_BATCH.exec(batch);
  return found ? `R${found[1]}` : null;
}

/** The working folder with a leading `~` expanded to `home`. */
function expandHome(folder, home) {
  if (folder === '~') return home;
  if (!folder.startsWith('~/')) return folder;
  return join(home, folder.slice(2));
}

/**
 * The batch a subagent prompt starts: `{ nome, apoio }` (the script name and `<working folder>/apoio`, with
 * `~/` expanded), or `null` when the prompt lacks a line, the batch has no name or the folder is not
 * absolute once expanded (a relative one would depend on the hook's own working directory).
 */
export function batchOf(prompt, home = process.env.HOME || homedir()) {
  const briefing = readBriefing(prompt);
  if (briefing === null) return null;
  const nome = batchName(briefing.lote);
  if (nome === null) return null;
  const pasta = expandHome(briefing.pasta, home);
  return isAbsolute(pasta) ? { nome, apoio: join(pasta, 'apoio') } : null;
}

/** The line `cloud.mjs mark` writes: `<name> <start|end> <ISO 8601 UTC>`, with a newline. */
export function markLine(nome, fase, when = new Date()) {
  return `${nome} ${fase} ${when.toISOString()}\n`;
}

/** Appends the line to `<apoio>/tempos.log`, creating the folder; throws on a write error. */
export function recordMark(apoio, nome, fase, when = new Date()) {
  mkdirSync(apoio, { recursive: true });
  appendFileSync(join(apoio, 'tempos.log'), markLine(nome, fase, when));
}

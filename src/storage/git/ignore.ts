import type { DirectoryHandleLike } from '../folder';
import { globToRegex } from './attributes';
import { readGitFile } from './gitFiles';

/**
 * `.gitignore` and `.git/info/exclude` with git's pattern rules (decision 15 of stage #4763): blank
 * lines and `#` comments, `!` negation, a trailing `/` for folders only, a pattern with a `/` at
 * its start or middle anchored to the folder of its `.gitignore`, `**`, and `\` escapes. The last
 * matching line of a file wins; a deeper `.gitignore` wins over a higher one, and
 * `.git/info/exclude` over none of them. A path below an ignored folder is ignored, whatever a
 * later `!` says. A browser cannot read the global ignore file (`core.excludesFile`): the dialog
 * does not claim to know it.
 */

export interface IgnoreRule {
  readonly negated: boolean;
  readonly dirOnly: boolean;
  /** No slash left in the pattern: it matches the name at any depth below its folder. */
  readonly basenameOnly: boolean;
  readonly regex: RegExp;
}

export interface IgnoreSource {
  /** The folder of the `.gitignore` (relative to the repository root, `/`-separated); `''` for the root. */
  readonly dir: string;
  readonly rules: readonly IgnoreRule[];
}

/** Trailing spaces are dropped unless escaped with a backslash. */
function trimTrailing(line: string): string {
  let end = line.length;
  while (end > 0 && line.charAt(end - 1) === ' ') {
    if (end >= 2 && line.charAt(end - 2) === '\\') break;
    end--;
  }
  return line.slice(0, end);
}

function parseLine(raw: string): IgnoreRule | null {
  const line = trimTrailing(raw.replace(/\r$/, ''));
  if (line === '' || line.startsWith('#')) return null;
  const negated = line.startsWith('!');
  let pattern = negated ? line.slice(1) : line;
  const dirOnly = pattern.endsWith('/');
  if (dirOnly) pattern = pattern.slice(0, -1);
  if (pattern === '') return null;
  const basenameOnly = !pattern.includes('/');
  const regex = globToRegex(pattern.startsWith('/') ? pattern.slice(1) : pattern);
  return regex ? { negated, dirOnly, basenameOnly, regex } : null;
}

/** Parses the text of a `.gitignore` (or `.git/info/exclude`). */
export function parseIgnore(text: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const line of text.split('\n')) {
    const rule = parseLine(line);
    if (rule) rules.push(rule);
  }
  return rules;
}

function ruleMatches(rule: IgnoreRule, relative: string, isDir: boolean): boolean {
  if (rule.dirOnly && !isDir) return false;
  const subject = rule.basenameOnly
    ? relative.slice(relative.lastIndexOf('/') + 1)
    : relative;
  return rule.regex.test(subject);
}

/**
 * What `sources` say about `path` itself: `true` ignored, `false` re-included by a `!`, `null` no
 * line matches. `sources` go from the deepest folder up, then the exclude file (`dir` `''`, last).
 */
function decide(
  path: string,
  isDir: boolean,
  sources: readonly IgnoreSource[],
): boolean | null {
  for (const source of sources) {
    const prefix = source.dir === '' ? '' : `${source.dir}/`;
    if (!path.startsWith(prefix)) continue;
    const relative = path.slice(prefix.length);
    for (let i = source.rules.length - 1; i >= 0; i--) {
      const rule = source.rules[i];
      if (rule && ruleMatches(rule, relative, isDir)) return !rule.negated;
    }
  }
  return null;
}

/**
 * Is `path` ignored? Every folder above it is checked first, shallowest first: one that is ignored
 * ignores everything below it. `sourcesFor(dir)` gives the sources that apply to entries *of* the
 * folder `dir` (deepest first).
 */
export function isIgnored(
  path: string,
  isDir: boolean,
  sourcesFor: (dir: string) => readonly IgnoreSource[],
): boolean {
  const parts = path.split('/');
  for (let depth = 1; depth < parts.length; depth++) {
    const folder = parts.slice(0, depth).join('/');
    const parent = parts.slice(0, depth - 1).join('/');
    if (decide(folder, true, sourcesFor(parent)) === true) return true;
  }
  const parent = parts.slice(0, -1).join('/');
  return decide(path, isDir, sourcesFor(parent)) === true;
}

const decoder = new TextDecoder();

export interface IgnoreMatcher {
  /** Is the file at `path` (relative to the repository root, `/`-separated) ignored? */
  isIgnored(path: string): Promise<boolean>;
}

/**
 * A matcher that reads each `.gitignore` once, from the root down to a path's folder, plus
 * `.git/info/exclude` (`gitDir`). A missing file gives no rules.
 */
export function createIgnoreMatcher(
  root: DirectoryHandleLike,
  gitDir: DirectoryHandleLike,
): IgnoreMatcher {
  const cache = new Map<string, IgnoreSource | null>();
  const load = async (
    key: string,
    dir: string,
    read: () => Promise<Uint8Array | null>,
  ): Promise<IgnoreSource | null> => {
    if (cache.has(key)) return cache.get(key) ?? null;
    const bytes = await read();
    const source = bytes ? { dir, rules: parseIgnore(decoder.decode(bytes)) } : null;
    cache.set(key, source);
    return source;
  };
  const gather = async (path: string): Promise<void> => {
    const folders = path.split('/').slice(0, -1);
    for (let depth = 0; depth <= folders.length; depth++) {
      const dir = folders.slice(0, depth);
      await load(`w:${dir.join('/')}`, dir.join('/'), () =>
        readGitFile(root, [...dir, '.gitignore']),
      );
    }
    await load('exclude', '', () => readGitFile(gitDir, ['info', 'exclude']));
  };
  const sourcesFor = (dir: string): readonly IgnoreSource[] => {
    const folders = dir === '' ? [] : dir.split('/');
    const out: IgnoreSource[] = [];
    for (let depth = folders.length; depth >= 0; depth--) {
      const source = cache.get(`w:${folders.slice(0, depth).join('/')}`);
      if (source) out.push(source);
    }
    const exclude = cache.get('exclude');
    if (exclude) out.push(exclude);
    return out;
  };
  return {
    async isIgnored(path) {
      await gather(path);
      return isIgnored(path, false, sourcesFor);
    },
  };
}

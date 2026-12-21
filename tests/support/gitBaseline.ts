import { execFileSync } from 'node:child_process';

/**
 * The text of a library file at `HEAD` (`git show HEAD:<path>`), the baseline of the "an empty field draws what it drew
 * before" tests. It throws `GitUnavailableError` only when git itself is unavailable (no `git` binary, or not a work
 * tree): the callers then skip the comparison. An empty output, or a path that `HEAD` does not hold, is a failure with a clear message: the comparison
 * would otherwise run against an empty component and pass (or fail) for the wrong reason.
 */
/** Git itself is unavailable (no binary, or not a work tree): the comparison is skipped. */
export class GitUnavailableError extends Error {}

export function gitShowAtHead(path: string, cwd?: string): string {
  let text: string;
  try {
    text = execFileSync('git', ['show', `HEAD:${path}`], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const e = error as { code?: string; stderr?: string };
    const stderr = String(e.stderr ?? '');
    if (e.code === 'ENOENT' || /not a git repository/i.test(stderr))
      throw new GitUnavailableError(`git is unavailable: ${stderr.trim() || e.code}`);
    throw new Error(
      `git show HEAD:${path} failed (${stderr.trim() || String(e.code)}): the baseline of the empty-field comparison is missing`,
      { cause: error },
    );
  }
  if (text.trim() === '')
    throw new Error(
      `git show HEAD:${path} returned nothing: the baseline of the empty-field comparison is empty (a shallow or partial clone?)`,
    );
  return text;
}

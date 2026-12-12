import type { DirectoryHandleLike } from '../../src/storage/folder';

/**
 * The names Chrome 158 still lets a page create with an extension directly inside a folder named
 * `.git` (GWF3, H1). Every other new name with an extension there fails with a `SecurityError`.
 */
export const ALLOWED_GIT_LOCKS: readonly string[] = [
  'index.lock',
  'HEAD.lock',
  'ORIG_HEAD.lock',
  'packed-refs.lock',
  'shallow.lock',
];

/**
 * Names that Chrome 158 refuses to open with `{ create: true }` directly in `.git` even when the file
 * is there (a `SecurityError`, #5063 finding 1.1 and 1.2: `.git/config`); `getFileHandle(name)`
 * without `create` still opens them.
 */
export const REFUSED_CREATE_NAMES: readonly string[] = ['config'];

const refused = (): DOMException =>
  new DOMException(
    'An attempt was made to break through the security policy of the user agent.',
    'SecurityError',
  );

/** A new file with an extension that the policy refuses (existing files and the allowed locks pass). */
export const isRefusedGitName = (name: string): boolean =>
  name.includes('.') && !ALLOWED_GIT_LOCKS.includes(name);

/**
 * Wraps a repository root so that `getFileHandle(name, { create: true })` directly inside `.git`
 * fails like Chrome 158 does; subfolders of `.git` (`refs/heads/x.lock`) and the working tree are
 * not restricted. `creates` records every create call made directly in `.git`.
 */
export function chromeGitPolicy(
  dir: DirectoryHandleLike,
  creates: string[] = [],
  inGit = false,
): DirectoryHandleLike {
  return new Proxy(dir, {
    get(target, prop) {
      if (prop === 'getFileHandle') {
        return (name: string, options?: { create?: boolean }) => {
          if (inGit && options?.create === true) {
            creates.push(name);
            if (isRefusedGitName(name) || REFUSED_CREATE_NAMES.includes(name)) {
              return Promise.reject(refused());
            }
          }
          return target.getFileHandle(name, options);
        };
      }
      if (prop === 'getDirectoryHandle') {
        return async (name: string, options?: { create?: boolean }) => {
          const child = await target.getDirectoryHandle(name, options);
          return chromeGitPolicy(child, creates, !inGit && name === '.git');
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

import type { DirectoryHandleLike } from '../folder';
import { replaceFile } from './gitFiles';

/**
 * The working-tree file helpers shared by Prepare merge, Discard merge and the branch switch
 * (`switchWrite.ts`): every one takes the folder that holds `.git` and a `/`-separated path.
 */

export function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

export async function folderAt(
  root: DirectoryHandleLike,
  parts: readonly string[],
  create: boolean,
): Promise<DirectoryHandleLike | null> {
  let dir = root;
  try {
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
    return dir;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export type StatFile = Blob & { readonly lastModified?: number };

export async function fileAt(
  root: DirectoryHandleLike,
  path: string,
): Promise<StatFile | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  const dir = await folderAt(root, parts, false);
  if (!dir) return null;
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Writes a working-tree file (creating its folders) and gives its size and `lastModified`. */
export async function putFile(
  root: DirectoryHandleLike,
  path: string,
  bytes: Uint8Array,
): Promise<{ size: number; lastModified: number }> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  const dir = (await folderAt(root, parts, true)) as DirectoryHandleLike;
  await replaceFile(dir, name, bytes);
  const file = await fileAt(root, path);
  return { size: bytes.length, lastModified: file?.lastModified ?? 0 };
}

async function isEmptyDir(dir: DirectoryHandleLike): Promise<boolean> {
  const first = await dir.values()[Symbol.asyncIterator]().next();
  return first.done === true;
}

/** Deletes a working-tree file, then the folders it leaves empty (never the root). */
export async function dropFile(root: DirectoryHandleLike, path: string): Promise<void> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  const chain: DirectoryHandleLike[] = [root];
  for (const part of parts) {
    const next = await folderAt(
      chain[chain.length - 1] as DirectoryHandleLike,
      [part],
      false,
    );
    if (!next) break;
    chain.push(next);
  }
  if (chain.length === parts.length + 1) {
    await (chain[chain.length - 1] as DirectoryHandleLike)
      .removeEntry(name)
      .catch((error) => {
        if (!isMissing(error)) throw error;
      });
  }
  for (let depth = chain.length - 1; depth > 0; depth--) {
    const dir = chain[depth] as DirectoryHandleLike;
    if (!(await isEmptyDir(dir))) break;
    await (chain[depth - 1] as DirectoryHandleLike).removeEntry(parts[depth - 1] ?? '');
  }
}

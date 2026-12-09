import { expect, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { MappingJson } from './helpers';

// The Playwright project-folder helper (stage #4525, decision 13). An OPFS folder stands in for
// the one chosen in `showDirectoryPicker` (the file API is the same), so a spec can seed a folder
// project, open it through **Open folder**, read what the app saved and edit it from outside.

/** The files of a folder project: path (with `/`) to its bytes (a string is UTF-8 text). */
export type FolderFiles = ReadonlyMap<string, Uint8Array | string>;

/** What `readFolderMapping` returns: the `mapping.json` the tests read, with its revision. */
export type FolderMapping = Omit<MappingJson, 'markings'> & {
  readonly revision: number;
  readonly project: { readonly name: string };
  readonly markings: readonly (MappingJson['markings'][number] & {
    readonly name: string | null;
  })[];
};

/** Replaces the folder picker with the OPFS folder `folder` (created on the first pick). */
export async function stubFolderPicker(page: Page, folder: string): Promise<void> {
  await page.addInitScript((name) => {
    Reflect.set(window, 'showDirectoryPicker', async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle(name, { create: true });
    });
  }, folder);
}

/** Reads a zip from disk (Node) into folder files; directory entries are skipped. */
export async function filesFromZip(path: string): Promise<Map<string, Uint8Array>> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const files = new Map<string, Uint8Array>();
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir) files.set(name, await entry.async('uint8array'));
  }
  return files;
}

/** Reads a directory from disk (Node), recursively, into folder files with `/` paths. */
export function filesFromDir(path: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const name = prefix ? `${prefix}/${entry}` : entry;
      if (statSync(full).isDirectory()) walk(full, name);
      else files.set(name, new Uint8Array(readFileSync(full)));
    }
  };
  walk(path, '');
  return files;
}

/** Writes `files` into the OPFS folder `folder` (the page must be on the app's origin). */
export async function seedFolder(
  page: Page,
  folder: string,
  files: FolderFiles,
): Promise<void> {
  // Base64 keeps a 14 MB project small on the wire.
  const list = [...files].map(([path, data]) => ({
    path,
    base64: Buffer.from(data).toString('base64'),
  }));
  await page.evaluate(
    async ([name, entries]) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(name, { create: true });
      for (const f of entries) {
        const parts = f.path.split('/');
        let d = dir;
        for (const part of parts.slice(0, -1))
          d = await d.getDirectoryHandle(part, { create: true });
        const handle = await d.getFileHandle(parts[parts.length - 1]!, { create: true });
        const writable = await handle.createWritable();
        const binary = atob(f.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        await writable.write(bytes);
        await writable.close();
      }
    },
    [folder, list] as const,
  );
}

/**
 * Opens the app with the folder as the one chosen in **Open folder**: stubs the picker, seeds
 * `files` (if any), opens, creates the project named `create` when the folder is empty, and
 * waits for the canvas.
 */
export async function openFolderProject(
  page: Page,
  options: {
    readonly folder: string;
    readonly files?: FolderFiles;
    readonly create?: string;
  },
): Promise<void> {
  await stubFolderPicker(page, options.folder);
  await page.goto('/');
  if (options.files) await seedFolder(page, options.folder, options.files);
  await page.getByRole('button', { name: /Open folder/ }).click();
  if (options.create !== undefined) {
    await page.getByRole('textbox').fill(options.create);
    await page.getByRole('button', { name: 'Create' }).click();
  }
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

/** The retry budget of the reads: 20 tries, 50 ms apart. */
const RETRY = { tries: 20, delayMs: 50 } as const;

/** Reads a text file of the folder; retries `NotReadableError` and `NotFoundError` (20 tries, 50 ms apart). */
export async function readFolderText(
  page: Page,
  folder: string,
  path: string,
): Promise<string> {
  return page.evaluate(
    async ([name, file, tries, delayMs]) => {
      // The app may be rewriting the file at this instant: Chrome refuses the read
      // (NotReadableError) if it changes between getFile() and text(), and a rename leaves a gap.
      for (let attempt = 0; ; attempt++) {
        try {
          const root = await navigator.storage.getDirectory();
          let dir = await root.getDirectoryHandle(name);
          const parts = file.split('/');
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
          const handle = await dir.getFileHandle(parts[parts.length - 1]!);
          return await (await handle.getFile()).text();
        } catch (error) {
          if (
            attempt >= tries ||
            !(error instanceof DOMException) ||
            (error.name !== 'NotReadableError' && error.name !== 'NotFoundError')
          )
            throw error;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    },
    [folder, path, RETRY.tries, RETRY.delayMs] as const,
  );
}

/** Reads and parses the folder's `mapping.json`. */
export async function readFolderMapping(
  page: Page,
  folder: string,
): Promise<FolderMapping> {
  return JSON.parse(await readFolderText(page, folder, 'mapping.json')) as FolderMapping;
}

/**
 * Lists the files (not directories) directly in `dir` of the folder (`''` is its root), sorted;
 * retries `NotReadableError` and `NotFoundError` (20 tries, 50 ms apart).
 */
export async function listFolder(
  page: Page,
  folder: string,
  dir = '',
): Promise<string[]> {
  return page.evaluate(
    async ([name, sub, tries, delayMs]) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const root = await navigator.storage.getDirectory();
          let handle = await root.getDirectoryHandle(name);
          for (const part of sub.split('/').filter(Boolean))
            handle = await handle.getDirectoryHandle(part);
          const out: string[] = [];
          for await (const [entry, h] of handle as unknown as AsyncIterable<
            [string, FileSystemHandle]
          >) {
            if (h.kind === 'file') out.push(entry);
          }
          return out.sort();
        } catch (error) {
          if (
            attempt >= tries ||
            !(error instanceof DOMException) ||
            (error.name !== 'NotReadableError' && error.name !== 'NotFoundError')
          )
            throw error;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    },
    [folder, dir, RETRY.tries, RETRY.delayMs] as const,
  );
}

/**
 * An external edit: another program (the MCP, a text editor) writes `path` in the folder. The
 * content travels as data, never as code, because the app's CSP applies to `evaluate`.
 */
export async function writeFolderFile(
  page: Page,
  folder: string,
  path: string,
  content: string | Uint8Array,
): Promise<void> {
  await seedFolder(page, folder, new Map([[path, content]]));
}

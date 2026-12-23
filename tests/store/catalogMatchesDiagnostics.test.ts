// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { serialize, type Project } from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { loadLibraryIssues } from '../../src/storage/specPackage';
import { openSession, type ProjectSession } from '../../src/store/session';
import { NOW, sampleProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';
import { parseSpecText } from '../../src/model/spec';
import { files, ROOT, SPEC_FILE, text } from '../support/material3Library';

// Bug 1.5: the Catalog window said "Valid package, no errors or warnings." while the
// Diagnostics window of the time counted the warnings of the same package. The Material 3 package has none now, so the
// copy used here carries one of its own: one extra field on a type (`scaffold`) that its drawing never reads
// (the "unused field" warning).

let current: ProjectSession | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});

type CodeJson = { variants?: unknown };
type SpecJson = {
  layers: {
    annotationTypes: {
      id: string;
      code?: Record<string, CodeJson>;
      fields?: unknown[];
    }[];
  }[];
};

const specText = (() => {
  const json = JSON.parse(text(SPEC_FILE)) as SpecJson;
  const scaffold = json.layers
    .flatMap((layer) => layer.annotationTypes)
    .find((t) => t.id === 'scaffold');
  const compose = scaffold?.code?.['compose'];
  if (scaffold === undefined || compose === undefined || compose.variants !== undefined)
    throw new Error('scaffold must be a type with code and without variants');
  scaffold.fields = [...(scaffold.fields ?? []), { key: 'spareField', type: 'string' }];
  return JSON.stringify(json);
})();

const parsed = parseSpecText(specText);
if (!parsed.ok) throw new Error('invalid specialization');
const spec = parsed.spec;

const pkg = () =>
  new Map<string, string | Blob>(
    files.map((f) => [
      f.path,
      f.path === SPEC_FILE
        ? specText
        : (f.text ?? new Blob([new Uint8Array(readFileSync(join(ROOT, f.path)))])),
    ]),
  );

async function open(project: Project, root: MemoryDirectory) {
  const storage = createFolderStorage(root);
  const text = serialize(project);
  return openSession({
    storage,
    project,
    loadedText: text,
    libraryIssues: await loadLibraryIssues(storage, project),
    prepareImage: () => Promise.reject(new Error('no images')),
    now: () => NOW,
    autosaveDelay: 1,
  });
}

const warningsOf = (issues: readonly { severity: string }[]) =>
  issues.filter((i) => i.severity === 'warning').length;

describe('Catalog and the session library issues count the same package warnings', () => {
  it('freshly applied package (in-memory copy) and reopened from disk', async () => {
    const root = new MemoryDirectory('p');
    const base: Project = { ...sampleProject(), revision: 1 };
    root.put('mapping.json', serialize(base));
    const first = await open(base, root);
    current = first;
    expect(first.actions.applySpecialization(spec, pkg()).ok).toBe(true);
    await first.flush();

    const fromMemory = async (s: ProjectSession) => {
      s.catalogs.request();
      await s.catalogs.whenIdle();
      return s.catalogs.entries.value?.[0]?.catalog.report.warnings.length;
    };
    const diag = warningsOf([...first.libraryIssues.value.values()].flat());
    expect(diag).toBeGreaterThan(0);
    expect(await fromMemory(first)).toBe(diag);

    // Reopened: the session's library issues come from the disk; the Catalog's too.
    const saved = first.store.committed.peek();
    if (!saved) throw new Error('no project');
    await first.close();
    const second = await open(saved, root);
    current = second;
    const diagDisk = warningsOf([...second.libraryIssues.value.values()].flat());
    expect(diagDisk).toBe(diag);
    expect(await fromMemory(second)).toBe(diagDisk);
    // About 12 s alone; under the CI shards with coverage it went past 60 s after the SM2 merge.
  }, 180_000);
});

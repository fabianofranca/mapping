import { readFileSync } from 'node:fs';
import { effect } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedFont } from '../../src/model/components/library';
import * as library from '../../src/model/library';
import { validateLibrary } from '../../src/model/library';
import type { FontRegistry } from '../../src/storage/fonts';
import { openLibraryPreview, type LibraryPreview } from '../../src/store/libraryPreview';
import { libraryInputFiles } from '../../src/store/packageValidation';
import * as packageValidation from '../../src/store/packageValidation';
import * as report from '../../src/utils/report';
import { largeLibrary } from '../support/largeLibrary';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { material3Package } from '../storage/packageFixture';
import { pngBytes } from '../support/imageBytes';
import {
  FORMAT_LIB_DIR,
  FORMAT_LIB_SPEC_FILE,
  behaviorsOf,
  runnerOf,
} from '../support/notesFormat';

vi.mock('../../src/model/library', async (original) => {
  const actual = await original<typeof import('../../src/model/library')>();
  return { ...actual, libraryProofSteps: vi.fn(actual.libraryProofSteps) };
});
vi.mock('../../src/store/packageValidation', async (original) => {
  const actual = await original<typeof import('../../src/store/packageValidation')>();
  return { ...actual, formatIssuesOf: vi.fn(actual.formatIssuesOf) };
});
vi.mock('../../src/utils/report', async (original) => {
  const actual = await original<typeof import('../../src/utils/report')>();
  return { ...actual, reportError: vi.fn() };
});

/** Resolves when the proofs reach `done` or `failed` (no sleeps: a subscription on the signal). */
function proofsSettled(preview: LibraryPreview): Promise<void> {
  return new Promise<void>((resolve) => {
    const stop = effect(() => {
      const { status } = preview.proofs.value;
      if (status === 'done' || status === 'failed')
        queueMicrotask(() => {
          stop();
          resolve();
        });
    });
  });
}

/** A clock that advances 100 ms per read, so every step ends its slice. */
function steppingClock() {
  let time = 0;
  return { now: () => (time += 100), yieldNow: () => Promise.resolve() };
}

function packageOf(files: ReturnType<typeof largeLibrary>): Map<string, string | Blob> {
  return new Map(
    files.map((f) => [f.path, f.text ?? new Blob([])] as [string, string | Blob]),
  );
}

// B5: library opened without a project: catalog and fonts in memory.

function fakeRegistry() {
  const register = vi.fn(async (fonts: readonly LoadedFont[]) =>
    fonts.map((font) => ({ font, status: 'loaded' as const })),
  );
  const clear = vi.fn();
  return { registry: { register, clear } satisfies FontRegistry, register, clear };
}

describe('openLibraryPreview', () => {
  it('builds the package catalog', () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(material3Package(), { fonts: registry });
    expect(preview.specId).toBe('material3');
    expect(preview.name).toBe('Material Design 3 (baseline)');
    expect(preview.version).toBeGreaterThan(0);
    expect(preview.catalog.report.errors).toEqual([]);
    preview.dispose();
  });

  it('builds the structure at once and proves the drawings afterwards (stage #4339)', async () => {
    const files = packageOf(largeLibrary({ components: 4, examples: 1 }));
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(files, {
      fonts: registry,
      slices: steppingClock(),
    });
    expect(preview.catalog.report.summary.level).toBe(2);
    expect(['pending', 'running']).toContain(preview.proofs.value.status);
    expect(preview.proofs.value.report).toBe(preview.catalog.report);
    await proofsSettled(preview);
    expect(preview.proofs.value.status).toBe('done');
    expect(preview.proofs.value.report.summary.level).toBe(3);
    expect(preview.proofs.value.report).toEqual(
      validateLibrary({ files: libraryInputFiles(files) }),
    );
    preview.dispose();
  });

  it('closing the preview before the proofs end cancels them', async () => {
    const files = packageOf(largeLibrary({ components: 4, examples: 1 }));
    const { registry } = fakeRegistry();
    const published: string[] = [];
    let closed = false;
    const clock = steppingClock();
    const preview = openLibraryPreview(files, {
      fonts: registry,
      slices: {
        now: clock.now,
        yieldNow: async () => {
          await Promise.resolve();
          if (!closed) preview.dispose();
          closed = true;
          published.push('yield');
        },
      },
    });
    const stop = effect(() => {
      published.push(preview.proofs.value.status);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    stop();
    expect(published).not.toContain('done');
    expect(preview.proofs.value.status).not.toBe('done');
  });

  it('a step that throws fails the proofs and reports the error', async () => {
    const failure = new Error('boom');
    vi.mocked(library.libraryProofSteps).mockImplementationOnce(() => ({
      total: 1,
      next() {
        throw failure;
      },
      report() {
        throw failure;
      },
    }));
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(material3Package(), { fonts: registry });
    await proofsSettled(preview);
    expect(preview.proofs.value.status).toBe('failed');
    expect(preview.proofs.value.report).toBe(preview.catalog.report);
    expect(report.reportError).toHaveBeenCalledWith('library.preview.proofs', failure);
    preview.dispose();
  });

  it('registers the package fonts with the bytes, bumps the epoch and removes on close', async () => {
    const files = new Map(material3Package());
    const spec = JSON.parse(String(files.get('material3.spec.json'))) as {
      fonts?: { file: string }[];
    };
    const fontFile = spec.fonts?.[0]?.file ?? '';
    expect(fontFile).not.toBe('');
    files.set(fontFile, new Blob([new Uint8Array([1, 2, 3])]));

    const { registry, register, clear } = fakeRegistry();
    const preview = openLibraryPreview(files, { fonts: registry });
    expect(preview.fontsEpoch.value).toBe(0);
    await vi.waitFor(() => expect(preview.fontsEpoch.value).toBe(1));
    const registered = register.mock.calls[0]?.[0] as
      { path: string; bytes?: ArrayBuffer }[] | undefined;
    const withBytes = registered?.find((f) => f.path === fontFile);
    expect(withBytes?.bytes?.byteLength).toBe(3);
    // The other declared font has no file: goes without bytes (the registry warns).
    expect(registered?.some((f) => f.bytes === undefined)).toBe(true);

    preview.dispose();
    expect(clear).toHaveBeenCalled();
  });

  it('a package without a readable specialization returns the report, without a name', () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(new Map([['x.md', 'hi']]), { fonts: registry });
    expect(preview.name).toBe('');
    expect(preview.catalog.report.errors.length).toBeGreaterThan(0);
    preview.dispose();
  });

  it('decodes the package images from the files in memory, bumps the images epoch and frees them on close', async () => {
    const close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 8, height: 4, close })),
    );
    try {
      const files = new Map(material3Package());
      files.set('images/logo.png', new Blob([pngBytes(8, 4) as BlobPart]));
      const { registry } = fakeRegistry();
      const preview = openLibraryPreview(files, { fonts: registry });
      expect(preview.images.resolve('material3', 'images/logo.png')).toEqual({
        state: 'loading',
      });
      await vi.waitFor(() => expect(preview.imagesEpoch.value).toBe(1));
      expect(preview.images.resolve('material3', 'images/logo.png').state).toBe('ready');
      // Another specialization or a file that is not in the package: a failure, not a read.
      expect(preview.images.resolve('other', 'images/logo.png').state).not.toBe('ready');
      preview.dispose();
      expect(preview.images.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// Stage #2035, AF5 (decision 13): opening a library from the home screen runs the formats' checks, and the
// Catalog counts their problems in its validation line; without a runner nothing runs.

function notesPackage(plugin: string): Map<string, string | Blob> {
  return new Map<string, string | Blob>([
    [
      FORMAT_LIB_SPEC_FILE,
      readFileSync(`${FORMAT_LIB_DIR}/${FORMAT_LIB_SPEC_FILE}`, 'utf8'),
    ],
    ['plugins/notes.js', plugin],
    [
      'examples/notes.txt',
      new Blob([readFileSync(`${FORMAT_LIB_DIR}/examples/notes.txt`)]),
    ],
  ]);
}

describe('openLibraryPreview: the file formats', () => {
  const run = (plugin: string) => runnerOf(behaviorsOf({ 'plugins/notes.js': plugin }));

  it('runs the format checks and publishes their problems at fileFormats[0]', async () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(notesPackage('THROWS-ON-LOAD'), {
      fonts: registry,
      run: run('THROWS-ON-LOAD'),
    });
    expect(preview.formatIssues.value).toEqual([]);
    await vi.waitFor(() => expect(preview.formatIssues.value).toHaveLength(1));
    expect(preview.formatIssues.value[0]).toMatchObject({
      path: 'fileFormats[0]',
      severity: 'error',
    });
    preview.dispose();
  });

  it('a package whose formats work has no format problem', async () => {
    const { registry } = fakeRegistry();
    const checked = vi.fn(run('NOTES'));
    const preview = openLibraryPreview(notesPackage('NOTES'), {
      fonts: registry,
      run: checked,
    });
    await vi.waitFor(() => expect(checked).toHaveBeenCalled());
    expect(preview.formatIssues.value).toEqual([]);
    preview.dispose();
  });

  it('without a runner no plugin runs', () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(notesPackage('THROWS-ON-LOAD'), {
      fonts: registry,
    });
    expect(preview.formatIssues.value).toEqual([]);
    preview.dispose();
  });

  it('a library without formats runs nothing', () => {
    const { registry } = fakeRegistry();
    const checked = vi.fn(run('NOTES'));
    const preview = openLibraryPreview(material3Package(), {
      fonts: registry,
      run: checked,
    });
    expect(checked).not.toHaveBeenCalled();
    preview.dispose();
  });

  it('runs the format checks only after the proofs, with the full report', async () => {
    const { registry } = fakeRegistry();
    const spy = vi.mocked(packageValidation.formatIssuesOf);
    spy.mockClear();
    const preview = openLibraryPreview(notesPackage('THROWS-ON-LOAD'), {
      fonts: registry,
      run: run('THROWS-ON-LOAD'),
      slices: steppingClock(),
    });
    expect(spy).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(preview.formatIssues.value).toHaveLength(1));
    expect(preview.proofs.value.status).toBe('done');
    const given = spy.mock.calls[0]?.[1];
    expect(given?.summary.level).toBe(3);
    expect(given).toBe(preview.proofs.value.report);
    preview.dispose();
  });

  it('skips the format checks when the proofs are canceled or failed', async () => {
    const { registry } = fakeRegistry();
    const spy = vi.mocked(packageValidation.formatIssuesOf);
    spy.mockClear();
    const checked = vi.fn(run('NOTES'));
    const early = openLibraryPreview(notesPackage('NOTES'), {
      fonts: registry,
      run: checked,
    });
    early.dispose();
    vi.mocked(library.libraryProofSteps).mockImplementationOnce(() => ({
      total: 1,
      next() {
        throw new Error('boom');
      },
      report() {
        throw new Error('boom');
      },
    }));
    const failed = openLibraryPreview(notesPackage('NOTES'), {
      fonts: registry,
      run: checked,
    });
    await proofsSettled(failed);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(failed.proofs.value.status).toBe('failed');
    expect(spy).not.toHaveBeenCalled();
    expect(checked).not.toHaveBeenCalled();
    failed.dispose();
  });

  it('closing the preview while the checks run drops their result', async () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(notesPackage('THROWS-ON-LOAD'), {
      fonts: registry,
      run: run('THROWS-ON-LOAD'),
    });
    preview.dispose();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(preview.formatIssues.value).toEqual([]);
  });
});

// Stage #5441, phase C2 (decision 29): the design audit of the library's own cases runs after the drawing proofs, in
// slices, and is published once; the Catalog counts it on its validation line and shows it on each component page.

const UI_LIBRARY = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;

/** The UI fixture library as an in-memory package, its outline token so pale that the fields' border barely shows. */
function paleUiPackage(): Map<string, string | Blob> {
  return new Map(
    libraryFiles(UI_LIBRARY).map((file) => {
      if (file.path !== UI_LIBRARY.specFile || file.text === undefined)
        return [file.path, file.text ?? new Blob([])] as [string, string | Blob];
      const spec = JSON.parse(file.text);
      spec.tokens.values.outline.$value = {
        $axis: 'theme',
        light: '#EDEDED',
        dark: '#EDEDED',
      };
      return [file.path, JSON.stringify(spec)] as [string, string | Blob];
    }),
  );
}

describe('openLibraryPreview: the design audit', () => {
  it('is absent until the proofs end, then published with the library findings', async () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(paleUiPackage(), {
      fonts: registry,
      slices: steppingClock(),
    });
    expect(preview.design.value).toBeNull();
    await vi.waitFor(() => expect(preview.design.value).not.toBeNull());
    expect(preview.proofs.value.status).toBe('done');
    const found = preview.design.value?.findings.find(
      (f) => f.type === 'text-field' && f.check === 'contrast-parts-low',
    );
    expect(found).toMatchObject({ cases: expect.arrayContaining(['preview']) });
    expect(preview.design.value?.types).toBeGreaterThan(5);
    preview.dispose();
  });

  it('runs in slices: it yields to the browser between the steps', async () => {
    const { registry } = fakeRegistry();
    let yields = 0;
    const clock = steppingClock();
    const preview = openLibraryPreview(paleUiPackage(), {
      fonts: registry,
      slices: {
        now: clock.now,
        yieldNow: () => {
          yields += 1;
          return Promise.resolve();
        },
      },
    });
    await proofsSettled(preview);
    const afterProofs = yields;
    await vi.waitFor(() => expect(preview.design.value).not.toBeNull());
    expect(yields).toBeGreaterThan(afterProofs + 5);
    preview.dispose();
  });

  it('is skipped when the proofs failed', async () => {
    vi.mocked(library.libraryProofSteps).mockImplementationOnce(() => ({
      total: 1,
      next() {
        throw new Error('boom');
      },
      report() {
        throw new Error('boom');
      },
    }));
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(paleUiPackage(), { fonts: registry });
    await proofsSettled(preview);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(preview.proofs.value.status).toBe('failed');
    expect(preview.design.value).toBeNull();
    preview.dispose();
  });

  it('closing the preview while it runs drops the result', async () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(paleUiPackage(), {
      fonts: registry,
      slices: steppingClock(),
    });
    await proofsSettled(preview);
    preview.dispose();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(preview.design.value).toBeNull();
  });

  it('a library without a specialization has an empty audit', async () => {
    const { registry } = fakeRegistry();
    const preview = openLibraryPreview(new Map(), { fonts: registry });
    await vi.waitFor(() => expect(preview.design.value).not.toBeNull());
    expect(preview.design.value).toEqual({ types: 0, findings: [] });
    preview.dispose();
  });
});

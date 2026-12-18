import { signal, type ReadonlySignal, type Signal } from '@preact/signals';
import {
  approximateMeasurer,
  buildCatalog,
  packageSpecNameOf,
  type Catalog,
  type FormatRunner,
} from '../model';
import { libraryDesignSteps, type LibraryDesign } from '../model/design/audit';
import { libraryProofSteps, type LibraryIssue } from '../model/library';
import { createFontRegistry, type FontRegistry } from '../storage/fonts';
import { createPackageImages, type PackageImages } from '../storage/packageImages';
import { reportError } from '../utils/report';
import { fontDeclaration } from './componentLibrary';
import { formatIssuesOf, libraryInputFiles } from './packageValidation';
import { runInSlices, type ProofState, type SliceDeps } from './proofSlices';
import type { SpecPackageFiles } from './project';

// Library opened without a project (Library stage, B5): the package read into memory becomes a
// catalog for the Catalog screen. Nothing is written to disk or to the recents, and the package
// fonts only hold while the screen is open (`dispose` removes them from the document).

export interface LibraryPreview {
  /** Library name (the specialization's; empty if the package has no readable one). */
  readonly name: string;
  readonly specId: string;
  readonly version: number;
  readonly catalog: Catalog;
  /**
   * The problems the formats' checks found (stage #2035, decision 13): empty until they finish and for a
   * library without formats; the Catalog counts them in its validation line.
   */
  readonly formatIssues: ReadonlySignal<readonly LibraryIssue[]>;
  /**
   * The drawing proofs (stage #4339): `pending` with the structural (level 2) report right after the
   * open, `running` (with the issues known so far) while they run in slices, then `done` with the full
   * level-3 report, or `failed`. The format checks start only when this is `done`.
   */
  readonly proofs: ReadonlySignal<ProofState>;
  /**
   * The design audit of the library's own cases (stage #5441, decision 29): `null` until it finishes, then published
   * once. It runs in slices after the proofs end (never when they failed or were canceled) and informs: it never
   * changes the validation.
   */
  readonly design: ReadonlySignal<LibraryDesign | null>;
  /** Rises when the fonts finish registering: the drawings are remeasured. */
  readonly fontsEpoch: ReadonlySignal<number>;
  /** The package images, decoded from the files in memory (decision 18 of stage #1903). */
  readonly images: PackageImages;
  /** Rises when a package image finishes (or fails): the gallery redraws. */
  readonly imagesEpoch: ReadonlySignal<number>;
  dispose(): void;
}

/** Runs the drawing proofs in slices and publishes their state; never rejects. */
async function startProofs(
  files: SpecPackageFiles,
  catalog: Catalog,
  proofs: Signal<ProofState>,
  slices: Pick<SliceDeps, 'now' | 'yieldNow'> | undefined,
  isDisposed: () => boolean,
): Promise<void> {
  await Promise.resolve(); // `openLibraryPreview` returns with the structural catalog first
  if (isDisposed()) return;
  let steps: ReturnType<typeof libraryProofSteps> | undefined;
  try {
    steps = libraryProofSteps({ files: libraryInputFiles(files) });
    const running = steps;
    const publish = (status: ProofState['status']) => {
      if (!isDisposed()) proofs.value = { status, report: running.report() };
    };
    const outcome = await runInSlices(running, {
      ...slices,
      cancelled: isDisposed,
      onSlice: () => publish('running'),
    });
    if (outcome === 'done') publish('done');
  } catch (error) {
    reportError('library.preview.proofs', error);
    if (!isDisposed())
      proofs.value = { status: 'failed', report: reportSoFar(steps, catalog) };
  }
}

function reportSoFar(
  steps: ReturnType<typeof libraryProofSteps> | undefined,
  catalog: Catalog,
) {
  try {
    return steps?.report() ?? catalog.report;
  } catch {
    return catalog.report;
  }
}

/**
 * The formats' checks read the full report (`summary.level`, `ok`), so they wait for the proofs; if
 * the proofs failed or were canceled they are skipped (the line shows the failure state).
 */
async function startFormatChecks(
  files: SpecPackageFiles,
  catalog: Catalog,
  proofs: ReadonlySignal<ProofState>,
  run: FormatRunner | undefined,
  formatIssues: Signal<readonly LibraryIssue[]>,
  isDisposed: () => boolean,
): Promise<void> {
  if (run === undefined || catalog.formats.length === 0) return;
  if (isDisposed() || proofs.value.status !== 'done') return;
  try {
    const issues = await formatIssuesOf(files, proofs.value.report, { run });
    if (!isDisposed()) formatIssues.value = issues;
  } catch (error) {
    reportError('library.preview.formats', error);
  }
}

/**
 * The design audit runs in slices once the proofs are done (it reads the catalog's drawings, which the proofs already
 * warmed); a failure is reported and leaves it absent, and the validation line is not touched.
 */
async function startDesign(
  catalog: Catalog,
  proofs: ReadonlySignal<ProofState>,
  slices: Pick<SliceDeps, 'now' | 'yieldNow'> | undefined,
  design: Signal<LibraryDesign | null>,
  isDisposed: () => boolean,
): Promise<void> {
  if (isDisposed() || proofs.value.status !== 'done') return;
  try {
    const steps = libraryDesignSteps({ catalog, measure: approximateMeasurer });
    const outcome = await runInSlices(steps, { ...slices, cancelled: isDisposed });
    if (outcome === 'done' && !isDisposed()) design.value = steps.result();
  } catch (error) {
    reportError('library.preview.design', error);
  }
}

export function openLibraryPreview(
  files: SpecPackageFiles,
  options: {
    readonly fonts?: FontRegistry;
    /**
     * The executor of the formats' plugins (the sandbox): opening a library from the home screen is the
     * explicit action that runs their checks (decision 13); without it nothing runs.
     */
    readonly run?: FormatRunner;
    /** The clock and the yield of the proofs' slices; tests control them. */
    readonly slices?: Pick<SliceDeps, 'now' | 'yieldNow'>;
  } = {},
): LibraryPreview {
  const catalog = buildCatalog(libraryInputFiles(files), { proofs: false });
  const spec = catalog.spec;
  const registry = options.fonts ?? createFontRegistry();
  const epoch = signal(0);
  let disposed = false;

  if (spec?.fonts && spec.fonts.length > 0) {
    const specPath = packageSpecNameOf(files, spec.id);
    void (async () => {
      try {
        const fonts = await Promise.all(
          (spec.fonts ?? []).map(async (declared) => {
            const font = fontDeclaration(specPath, declared);
            const data = files.get(font.path);
            return data === undefined || typeof data === 'string'
              ? font
              : { ...font, bytes: await data.arrayBuffer() };
          }),
        );
        if (disposed) return;
        await registry.register(fonts);
        if (!disposed) epoch.value++;
        else registry.clear();
      } catch (error) {
        reportError('library.preview.fonts', error);
      }
    })();
  }

  const formatIssues = signal<readonly LibraryIssue[]>([]);
  const proofs = signal<ProofState>({ status: 'pending', report: catalog.report });
  const design = signal<LibraryDesign | null>(null);
  const isDisposed = () => disposed;
  void startProofs(files, catalog, proofs, options.slices, isDisposed)
    .then(() => startDesign(catalog, proofs, options.slices, design, isDisposed))
    .then(() =>
      startFormatChecks(files, catalog, proofs, options.run, formatIssues, isDisposed),
    );

  const imagesEpoch = signal(0);
  const images = createPackageImages({
    read: async (specId, asset) => {
      const data = specId === spec?.id ? files.get(asset) : undefined;
      return data === undefined || typeof data === 'string' ? null : data.arrayBuffer();
    },
  });
  const stopImagesEpoch = images.subscribe(() => {
    imagesEpoch.value++;
  });

  return {
    name: spec?.name ?? '',
    specId: spec?.id ?? '',
    version: spec?.version ?? 0,
    catalog,
    formatIssues,
    proofs,
    design,
    fontsEpoch: epoch,
    images,
    imagesEpoch,
    dispose() {
      disposed = true;
      stopImagesEpoch();
      images.clear();
      registry.clear();
    },
  };
}

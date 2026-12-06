import { computed, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import {
  buildCatalog,
  packageDirOf,
  type Catalog,
  type Project,
  type ProjectSpecialization,
} from '../model';
import {
  libraryProofSteps,
  type LibraryFile,
  type LibraryProofSteps,
} from '../model/library';
import { reportError } from '../utils/report';
import { createPendingTracker } from './pendingTracker';
import {
  nextPaint,
  runInSlices,
  yieldToBrowser,
  type ProofState,
  type SliceDeps,
} from './proofSlices';

export type { ProofState };

// Catalogs (each component's page) of the open project's specializations with a package
// (Library stage, B5). In-memory session state, never the project's, and on demand: nothing
// is read or built until the Catalog window asks (`request`). Whoever knows how to read the
// package (the session's in-memory copy or `specs/<id>/`) hands over the files in `read`.

export interface ProjectCatalog {
  readonly specId: string;
  readonly name: string;
  readonly version: number;
  readonly catalog: Catalog;
  /** The drawing proofs: `pending` (level-2 report) until `prove`, then running and done. */
  readonly proofs: ReadonlySignal<ProofState>;
}

export interface ProjectCatalogs {
  /** Ready catalogs; `null` until the first requested read finishes. */
  readonly entries: ReadonlySignal<readonly ProjectCatalog[] | null>;
  /** `id@version` of the specializations with a package, joined; empty if none has one. */
  readonly key: ReadonlySignal<string>;
  /** Goes up on every `invalidate`: whoever shows the catalogs asks again. */
  readonly stamp: ReadonlySignal<number>;
  /** Reads and builds what is missing (the same version is not built twice). No cost if nothing changed. */
  request(): void;
  /** The files may have changed outside: the next `request` reads again. */
  invalidate(): void;
  /** Starts or resumes the proofs of a library and moves it to the head of the queue (one at a time). */
  prove(specId: string): void;
  /** Resolves when what was requested has finished (tests). */
  whenIdle(): Promise<void>;
  /** Resolves when no proof is running or queued (tests). */
  whenProved(): Promise<void>;
  dispose(): void;
}

export interface ProjectCatalogsDeps {
  /** The committed project (`store.committed`). */
  readonly project: ReadonlySignal<Project | null>;
  /** Package files (paths relative to its folder); `null` if there is nothing to read. */
  readonly read: (owner: ProjectSpecialization) => Promise<readonly LibraryFile[] | null>;
  /** The clock and the yield of the proof slices (tests). */
  readonly slices?: Pick<SliceDeps, 'now' | 'yieldNow'>;
}

const keyOf = (owners: readonly ProjectSpecialization[]): string =>
  owners.map((s) => `${s.id}@${s.version}`).join('|');

/** A library kept between reads: what was read, what was built and where its proofs stand. */
interface Slot {
  readonly item: ProjectCatalog;
  readonly state: Signal<ProofState>;
  readonly files: readonly LibraryFile[];
  /** Created on the first `prove`, kept so a paused library resumes where it stopped. */
  steps?: LibraryProofSteps;
  /** Removed or replaced: whatever is running for it stops. */
  dropped: boolean;
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameFile(a: LibraryFile, b: LibraryFile): boolean {
  return (
    a.text === b.text &&
    a.binary === b.binary &&
    a.size === b.size &&
    sameBytes(a.bytes, b.bytes)
  );
}

function sameFiles(a: readonly LibraryFile[], b: readonly LibraryFile[]): boolean {
  if (a.length !== b.length) return false;
  const byPath = new Map(b.map((f) => [f.path, f]));
  return a.every((f) => {
    const other = byPath.get(f.path);
    return other !== undefined && sameFile(f, other);
  });
}

function newSlot(owner: ProjectSpecialization, files: readonly LibraryFile[]): Slot {
  const catalog = buildCatalog(files, { proofs: false });
  const state = signal<ProofState>({ status: 'pending', report: catalog.report });
  const item: ProjectCatalog = {
    specId: owner.id,
    name: catalog.spec?.name ?? owner.spec?.name ?? owner.id,
    version: owner.version,
    catalog,
    proofs: state,
  };
  return { item, state, files, dropped: false };
}

/** The issues known so far; the level-2 report if the steps cannot say. */
function knownReport(slot: Slot): ProofState['report'] {
  try {
    return slot.steps?.report() ?? slot.item.catalog.report;
  } catch {
    return slot.item.catalog.report;
  }
}

interface ProofQueue {
  prove(slot: Slot): void;
  drop(slot: Slot): void;
  stop(): void;
  whenProved(): Promise<void>;
}

// One library is proved at a time: the head of the queue. `prove` moves a library to the head and
// the one that was running pauses between steps (its steps keep their position) and resumes later.
function createProofQueue(slices: ProjectCatalogsDeps['slices']): ProofQueue {
  const { track, whenIdle } = createPendingTracker();
  const queue: Slot[] = [];
  let stopped = false;
  let pumping = false;

  const leave = (slot: Slot): void => {
    const at = queue.indexOf(slot);
    if (at >= 0) queue.splice(at, 1);
  };

  function fail(slot: Slot, error: unknown): void {
    reportError('catalog.proofs', error);
    slot.state.value = { status: 'failed', report: knownReport(slot) };
    leave(slot);
  }

  function settle(slot: Slot, steps: LibraryProofSteps, outcome: 'done' | 'cancelled') {
    if (outcome === 'done') {
      slot.state.value = { status: 'done', report: steps.report() };
      leave(slot);
    } else if (stopped || slot.dropped) leave(slot);
    else slot.state.value = { ...slot.state.value, status: 'pending' };
  }

  async function runOne(slot: Slot): Promise<void> {
    slot.steps ??= libraryProofSteps({ files: slot.files });
    const steps = slot.steps;
    slot.state.value = { ...slot.state.value, status: 'running' };
    try {
      const outcome = await runInSlices(steps, {
        ...slices,
        cancelled: () => stopped || slot.dropped || queue[0] !== slot,
        onSlice: () => {
          slot.state.value = { status: 'running', report: steps.report() };
        },
      });
      settle(slot, steps, outcome);
    } catch (error) {
      fail(slot, error);
    }
  }

  async function pump(): Promise<void> {
    pumping = true;
    try {
      while (!stopped && queue.length > 0) await runOne(queue[0] as Slot);
    } finally {
      pumping = false;
    }
  }

  return {
    prove(slot) {
      const { status } = slot.state.peek();
      if (stopped || slot.dropped || status === 'done' || status === 'failed') return;
      leave(slot);
      queue.unshift(slot);
      if (!pumping) void track(pump());
    },
    drop(slot) {
      slot.dropped = true;
      leave(slot);
    },
    stop() {
      stopped = true;
      queue.length = 0;
    },
    whenProved: whenIdle,
  };
}

const sameList = (a: readonly ProjectCatalog[] | null, b: readonly ProjectCatalog[]) =>
  a !== null && a.length === b.length && a.every((item, i) => item === b[i]);

export function createProjectCatalogs(deps: ProjectCatalogsDeps): ProjectCatalogs {
  const entries = signal<readonly ProjectCatalog[] | null>(null);
  const stamp = signal(0);
  const { track, whenIdle } = createPendingTracker();
  const proofs = createProofQueue(deps.slices);
  const cache = new Map<string, Slot>();
  let doneKey: string | null = null;
  let run = 0;
  let disposed = false;

  const withPackage = (p: Project): ProjectSpecialization[] =>
    p.specializations.filter((s) => s.spec !== null && packageDirOf(s.file) !== null);

  async function loadOwner(
    owner: ProjectSpecialization,
  ): Promise<Slot | null | 'failed'> {
    try {
      const files = await deps.read(owner);
      if (files === null) return null;
      const cached = cache.get(owner.id);
      if (
        cached &&
        cached.item.version === owner.version &&
        sameFiles(cached.files, files)
      )
        return cached;
      return newSlot(owner, files);
    } catch (error) {
      reportError('catalog.load', error);
      return 'failed';
    }
  }

  /** The cache keeps exactly the libraries just read; whatever it held and is gone stops proving. */
  function commit(slots: readonly Slot[]): void {
    const kept = new Set(slots);
    for (const old of cache.values()) if (!kept.has(old)) proofs.drop(old);
    cache.clear();
    for (const slot of slots) cache.set(slot.item.specId, slot);
  }

  async function load(
    owners: readonly ProjectSpecialization[],
    mine: number,
    current: string,
  ) {
    // Lets the interface paint before the synchronous work of building the catalogs.
    await nextPaint();
    const slots: Slot[] = [];
    let failed = false;
    for (const [index, owner] of owners.entries()) {
      if (index > 0) await yieldToBrowser();
      const result = await loadOwner(owner);
      if (result === 'failed') failed = true;
      else if (result !== null) slots.push(result);
    }
    if (disposed || mine !== run) return;
    // An owner that failed does not mark the key: the next request tries again (decision 16).
    if (failed && doneKey === current) doneKey = null;
    commit(slots);
    const out = slots.map((slot) => slot.item);
    if (!sameList(entries.peek(), out)) entries.value = out;
  }

  const key = computed(() => {
    const p = deps.project.value;
    return p ? keyOf(withPackage(p)) : '';
  });

  return {
    entries,
    key,
    stamp,
    request() {
      const p = deps.project.peek();
      if (!p || disposed) return;
      const owners = withPackage(p);
      const current = keyOf(owners);
      if (current === doneKey) return;
      doneKey = current;
      run += 1;
      void track(load(owners, run, current));
    },
    invalidate() {
      doneKey = null;
      stamp.value++;
    },
    prove(specId) {
      const slot = cache.get(specId);
      if (slot && !disposed) proofs.prove(slot);
    },
    whenIdle,
    whenProved: proofs.whenProved,
    dispose() {
      disposed = true;
      proofs.stop();
      cache.clear();
      entries.value = null;
    },
  };
}

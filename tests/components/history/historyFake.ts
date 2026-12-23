import { computed, signal } from '@preact/signals';
import { vi } from 'vitest';
import type { HistoryEntry } from '../../../src/storage/git/history';
import type { BranchList } from '../../../src/storage/git/branches';
import type {
  CurrentBranch,
  GitHistory,
  HistoryConnection,
  HistorySelection,
  RowSummary,
  MergeInProgressState,
  SwitchProgress,
  UncommittedState,
  WriteAccess,
} from '../../../src/store/gitHistory';

// A `GitHistory` made of signals and spies, for the History window tests: the window only reads
// these signals and calls these methods.

export const HASHES = [
  'aaaaaaa1111111111111111111111111111111aa',
  'bbbbbbb2222222222222222222222222222222bb',
  'ccccccc3333333333333333333333333333333cc',
] as const;

/** A row: the author date is `seconds` since the epoch. */
export function entry(
  hash: string,
  subject: string,
  author = 'Ana',
  seconds = 1_700_000_000,
) {
  const person = {
    name: author,
    email: 'a@example.com',
    timestamp: seconds,
    timezone: '+0000',
  };
  return {
    hash,
    commit: {
      tree: 't'.repeat(40),
      parents: [],
      author: person,
      committer: person,
      message: `${subject}\n\nbody`,
    },
    projectTree: 'p'.repeat(40),
    parentProjectTree: null,
  } as unknown as HistoryEntry;
}

/** A plan the Commit dialog can commit: one project file and the author from the git config. */
export const DEFAULT_PLAN = {
  status: 'plan',
  plan: {
    branch: 'main',
    files: [{ path: 'proj/mapping.json', change: 'modified', outside: false }],
    author: { name: 'Ana', email: 'a@example.com', source: 'config' },
    gpgSign: false,
    refusal: null,
  },
} as const;

export interface FakeHistory extends GitHistory {
  readonly set: {
    connection(value: HistoryConnection): void;
    refreshing(value: boolean): void;
    rows(value: readonly HistoryEntry[]): void;
    done(value: boolean): void;
    shallow(value: boolean): void;
    summaries(value: ReadonlyMap<string, RowSummary>): void;
    uncommitted(value: UncommittedState): void;
    selection(value: HistorySelection): void;
    branch(value: CurrentBranch | null): void;
    branches(value: BranchList): void;
    writeAccess(value: WriteAccess): void;
    canWrite(value: boolean): void;
    mergeInProgress(value: MergeInProgressState | null): void;
    switching(value: SwitchProgress | null): void;
  };
  readonly spies: {
    connect: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    pick: ReturnType<typeof vi.fn>;
    allow: ReturnType<typeof vi.fn>;
    loadMore: ReturnType<typeof vi.fn>;
    select: ReturnType<typeof vi.fn>;
    selectChanges: ReturnType<typeof vi.fn>;
    clearSelection: ReturnType<typeof vi.fn>;
    createBranch: ReturnType<typeof vi.fn>;
    planSwitch: ReturnType<typeof vi.fn>;
    switchBranch: ReturnType<typeof vi.fn>;
    planDelete: ReturnType<typeof vi.fn>;
    deleteBranch: ReturnType<typeof vi.fn>;
    undoDelete: ReturnType<typeof vi.fn>;
    branchRowInfo: ReturnType<typeof vi.fn>;
    commitPlan: ReturnType<typeof vi.fn>;
    commit: ReturnType<typeof vi.fn>;
    mergeRowInfo: ReturnType<typeof vi.fn>;
    planMerge: ReturnType<typeof vi.fn>;
    prepareMerge: ReturnType<typeof vi.fn>;
    discardMerge: ReturnType<typeof vi.fn>;
    concludeMerge: ReturnType<typeof vi.fn>;
    addPendingConclusion: ReturnType<typeof vi.fn>;
    commitMerge: ReturnType<typeof vi.fn>;
    readHeadProject: ReturnType<typeof vi.fn>;
    readHeadId: ReturnType<typeof vi.fn>;
  };
}

export function fakeHistory(
  initial: Partial<{ connection: HistoryConnection }> = {},
): FakeHistory {
  const connection = signal<HistoryConnection>(initial.connection ?? { status: 'ready' });
  const rows = signal<readonly HistoryEntry[]>([]);
  const done = signal(true);
  const shallow = signal(false);
  const summaries = signal<ReadonlyMap<string, RowSummary>>(new Map());
  const uncommitted = signal<UncommittedState>({ status: 'none' });
  const selection = signal<HistorySelection>({ kind: 'none' });
  const refreshing = signal(false);
  const branch = signal<CurrentBranch | null>({
    ref: 'refs/heads/main',
    name: 'main',
    hash: HASHES[0],
  });
  const branches = signal<BranchList>({ local: [], remotes: [] });
  const writeAccess = signal<WriteAccess>('prompt');
  const canWrite = signal(true);
  const mergeInProgress = signal<MergeInProgressState | null>(null);
  const switching = signal<SwitchProgress | null>(null);
  const endedMerges = signal<ReadonlySet<string>>(new Set());
  const pendingConclusions = signal<readonly { id: string; own: boolean }[]>([]);
  const branchActionsBlocked = computed(() => mergeInProgress.value !== null);
  const spies = {
    connect: vi.fn(() => Promise.resolve()),
    refresh: vi.fn(() => Promise.resolve()),
    pick: vi.fn(() => Promise.resolve()),
    allow: vi.fn(() => Promise.resolve()),
    loadMore: vi.fn(() => Promise.resolve()),
    select: vi.fn(() => true),
    selectChanges: vi.fn(() => true),
    clearSelection: vi.fn(),
    createBranch: vi.fn(() =>
      Promise.resolve({ status: 'created', name: 'x', switched: true }),
    ),
    planSwitch: vi.fn(() => Promise.resolve({ status: 'error' })),
    switchBranch: vi.fn(() => Promise.resolve({ status: 'error' })),
    planDelete: vi.fn(() => Promise.resolve({ status: 'error' })),
    deleteBranch: vi.fn(() => Promise.resolve({ status: 'error' })),
    undoDelete: vi.fn(() => Promise.resolve({ status: 'error' })),
    branchRowInfo: vi.fn(() => Promise.resolve(null)),
    commitPlan: vi.fn(() => Promise.resolve(DEFAULT_PLAN)),
    commit: vi.fn(() =>
      Promise.resolve({ status: 'committed', hash: HASHES[0], branch: 'main' }),
    ),
    mergeRowInfo: vi.fn(() => Promise.resolve(null)),
    planMerge: vi.fn((candidate: unknown) =>
      Promise.resolve({ status: 'error', candidate }),
    ),
    prepareMerge: vi.fn(() => Promise.resolve({ status: 'error' })),
    discardMerge: vi.fn(() => Promise.resolve({ status: 'discarded' })),
    concludeMerge: vi.fn(() => Promise.resolve({ status: 'concluded' })),
    addPendingConclusion: vi.fn((id: string, own: boolean) => {
      if (!pendingConclusions.value.some((c) => c.id === id)) {
        pendingConclusions.value = [...pendingConclusions.value, { id, own }];
      }
    }),
    commitMerge: vi.fn(() =>
      Promise.resolve({ status: 'committed', hash: HASHES[0], branch: 'main' }),
    ),
    readHeadProject: vi.fn(() => Promise.resolve(null)),
    readHeadId: vi.fn(() => Promise.resolve('aaaaaaa')),
  };
  return {
    connection,
    rows,
    done,
    shallow,
    summaries,
    uncommitted,
    selection,
    target: signal(null),
    refreshing,
    branch,
    branches,
    writeAccess,
    canWrite,
    mergeInProgress,
    endedMerges,
    pendingConclusions,
    branchActionsBlocked,
    switching,
    repo: () => null,
    idle: () => Promise.resolve(),
    dispose: () => {},
    ...spies,
    spies,
    set: {
      connection: (v: HistoryConnection) => (connection.value = v),
      refreshing: (v: boolean) => (refreshing.value = v),
      rows: (v: readonly HistoryEntry[]) => (rows.value = v),
      done: (v: boolean) => (done.value = v),
      shallow: (v: boolean) => (shallow.value = v),
      summaries: (v: ReadonlyMap<string, RowSummary>) => (summaries.value = v),
      uncommitted: (v: UncommittedState) => (uncommitted.value = v),
      selection: (v: HistorySelection) => (selection.value = v),
      branch: (v: CurrentBranch | null) => (branch.value = v),
      branches: (v: BranchList) => (branches.value = v),
      writeAccess: (v: WriteAccess) => (writeAccess.value = v),
      canWrite: (v: boolean) => (canWrite.value = v),
      switching: (v: SwitchProgress | null) => (switching.value = v),
      mergeInProgress: (v: MergeInProgressState | null) => {
        const was = mergeInProgress.value?.proposalId ?? null;
        if (was !== null && was !== (v?.proposalId ?? null)) {
          endedMerges.value = new Set([...endedMerges.value, was]);
        }
        mergeInProgress.value = v;
      },
    },
  } as unknown as FakeHistory;
}

/** A `ready` summary with the given counts. */
export function readySummary(counts: Partial<Record<string, number>>): RowSummary {
  const full = { created: 0, removed: 0, moved: 0, changed: 0, replaced: 0, ...counts };
  const total = Object.values(full).reduce((a, b) => a + b, 0);
  return { status: 'ready', counts: full, total } as RowSummary;
}

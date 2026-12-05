import { signal } from '@preact/signals';
import { vi } from 'vitest';
import type { HistoryEntry } from '../../../src/storage/git/history';
import type {
  GitHistory,
  HistoryConnection,
  HistorySelection,
  RowSummary,
  UncommittedState,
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
  const spies = {
    connect: vi.fn(() => Promise.resolve()),
    refresh: vi.fn(() => Promise.resolve()),
    pick: vi.fn(() => Promise.resolve()),
    allow: vi.fn(() => Promise.resolve()),
    loadMore: vi.fn(() => Promise.resolve()),
    select: vi.fn(() => true),
    selectChanges: vi.fn(() => true),
    clearSelection: vi.fn(),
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
    },
  } as unknown as FakeHistory;
}

/** A `ready` summary with the given counts. */
export function readySummary(counts: Partial<Record<string, number>>): RowSummary {
  const full = { created: 0, removed: 0, moved: 0, changed: 0, replaced: 0, ...counts };
  const total = Object.values(full).reduce((a, b) => a + b, 0);
  return { status: 'ready', counts: full, total } as RowSummary;
}

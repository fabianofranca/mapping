// Types of `metrics.mjs` for whoever imports it from TypeScript (tests/tooling/screenBench.test.ts).
export const MAX_POINTS: 2;
export const MOVED_AT: 3;
export const WRONG_COMPONENT_FLAG: 0.2;

export interface LogEntry {
  t: string;
  dir: 'c2s' | 's2c';
  msg?: unknown;
  raw?: string;
}

export interface ToolCall {
  index: number;
  position: number;
  id: unknown;
  name: string;
  args: Record<string, unknown>;
  startMs: number;
  endMs: number;
  answered: boolean;
  isError: boolean;
  text: string;
  data: unknown;
}

export interface PlanOnly {
  issues: Array<{ code: string; [key: string]: unknown }>;
  warnings: unknown[];
}

export interface Proposal extends PlanOnly {
  callIndex: number;
  title: string | null;
  description: string | null;
  operations: Array<Record<string, unknown>> | null;
  operationsFile: string | null;
  revisionOperations: unknown[];
  revisionFiles: string[];
  ref: string | null;
  project: string | null;
  containers: Array<{ alias: string | null; ref: string }>;
  containerCount: number;
  /** Containers the proposal creates that the compact answer does not list (no `as` alias): the bench does not draw or audit them. */
  unlistedContainers: number;
  revisions: number;
}

export type Outcome = 'proposed' | 'no-proposal' | 'timeout' | 'builder-error';

export interface ProcessMetrics {
  toolCalls: number;
  plannedBeforeProposing: boolean;
  drewBeforeProposing: boolean;
  rounds: number;
  libraryReads: number;
  toolErrors: number;
  proposals: number;
  proposed: boolean;
  durationMs: number;
  costUsd: number | null;
}

export interface Rubric {
  scale: { min: number; max: number };
  criteria: Array<{
    id: string;
    name: string;
    anchors: Record<'2' | '1' | '0', string>;
    computed: boolean;
    rules: string[];
  }>;
}

export interface Slot {
  score: number;
  max: number;
}
export interface LibraryTotals {
  criteria: Record<string, Slot>;
  total: Slot;
}
export interface Totals {
  libraries: Record<string, LibraryTotals>;
}

export interface CompareRow {
  library: string;
  criterion: string;
  before: number;
  after: number;
  max: number;
  diff: number;
  moved: boolean;
  dropped: boolean;
  uneven?: boolean;
}
export interface Comparison {
  libraries: string[];
  design: Array<{
    library: string;
    before: DesignLibrary | null;
    after: DesignLibrary | null;
  }>;
  rows: CompareRow[];
  moved: CompareRow[];
  uneven: CompareRow[];
  dropped: CompareRow[];
}

export interface WrongComponent {
  regions: number;
  wrong: number;
  share: number | null;
}

export function parseLog(text: string): LogEntry[];
export function toolCalls(entries: LogEntry[]): ToolCall[];
export function lastProposal(calls: ToolCall[]): Proposal | null;
export function outcome(
  calls: ToolCall[],
  flags?: { timedOut?: boolean; builderError?: boolean },
): Outcome;
export function processMetrics(
  calls: ToolCall[],
  extra?: { costUsd?: number | null; durationMs?: number | null },
): ProcessMetrics;
export function overflowCount(proposal: PlanOnly | null): number | null;
export function overflowScore(proposal: PlanOnly | null): 0 | 1 | 2;
export function typesOf(operations: unknown, options?: { roots?: boolean }): string[];
export function wrongComponents(builtTypes: string[], keyTypes: string[]): WrongComponent;
export function wrongComponentShare(
  items: Array<{ library: string; built: string[]; key: string[] }>,
): Record<string, WrongComponent & { flagged: boolean }>;
export function reviewedCriteria(rubric: Rubric, expectedStates: string[]): string[];
export function extractJson(text: string): Record<string, unknown> | null;
export function parseReview(
  text: string,
  rubric: Rubric,
  expectedStates: string[],
): {
  ok: boolean;
  scores: Record<string, number>;
  reasons: Record<string, string>;
  errors: string[];
};
export function pairScores(input: {
  review: Record<string, number> | null;
  proposal: PlanOnly | null;
  expectedStates: string[];
  rubric: Rubric;
}): Record<string, number | null>;
export function totals(
  pairs: Array<{ case: string; library: string; scores: Record<string, number | null> }>,
  rubric: Rubric,
): Record<string, LibraryTotals>;
export function compare(
  a: { libraries: Record<string, LibraryTotals> },
  b: { libraries: Record<string, LibraryTotals> },
): Comparison;
export function renderTable(
  result: { libraries: Record<string, LibraryTotals> },
  rubric: Rubric,
): string;
export function renderComparison(comparison: Comparison): string;

export interface DesignCounts {
  must: number;
  should: number;
  checks: Record<string, number>;
}
export interface DesignLibrary extends DesignCounts {
  pairs: number;
}
export function designTotals(
  counts: Array<DesignCounts | null | undefined>,
): DesignCounts | null;
export function designPerLibrary(
  rows: Array<{ library: string; design: DesignCounts | null | undefined }>,
): Record<string, DesignLibrary>;
export function renderDesign(
  design: Record<string, DesignLibrary> | undefined,
  libs: string[],
): string;

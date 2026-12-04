// Types of `metrics.mjs` for whoever imports it from TypeScript (tests/tooling/discoveryBench.test.ts).
export const MAX_POINTS: 2;
export const MOVED_AT: 3;
export const STUCK_ROUNDS: 3;
export const MODEL_PAGE: string;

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

export interface Issue {
  file?: string;
  path?: string;
  code?: string;
  message?: string;
  [key: string]: unknown;
}

export interface Round {
  index: number;
  valid: boolean;
  errors: Issue[];
  warnings: Issue[];
}

export interface StuckPath {
  file: string | null;
  path: string | null;
  code: string | null;
  message: string | null;
  rounds: number;
}

export interface ProcessMetrics {
  mappingCalls: number;
  designCalls: number;
  resources: string[];
  modelPageFirst: boolean;
  validationRounds: number;
  stuckPaths: StuckPath[];
  hints: Record<string, number>;
  errorsByCode: Record<string, number>;
  planTokensImportUsed: boolean;
  durationMs: number | null;
  costUsd: number | null;
}

export interface Score {
  score: number;
  max: number;
}

export interface Totals {
  valid: Score;
  fidelity: Score;
  criteria: Record<string, Score>;
  total: Score;
}

export interface Rubric {
  criteria: Array<{ id: string; name?: string; anchors: Record<string, string> }>;
}

export interface Review {
  ok: boolean;
  scores: Record<string, number>;
  reasons: Record<string, string>;
  errors: string[];
}

export interface ComparisonRow {
  part: string;
  before: number;
  after: number;
  max: number;
  diff: number;
  moved: boolean;
  dropped: boolean;
}

export interface Comparison {
  rows: ComparisonRow[];
  moved: ComparisonRow[];
  dropped: ComparisonRow[];
  process: unknown[];
}

export function extractJson(text: string): Record<string, unknown> | null;
export function parseLog(text: string): LogEntry[];
export function toolCalls(entries: LogEntry[]): ToolCall[];
export function resourceReads(entries: LogEntry[]): string[];
export function modelPageFirst(reads: string[]): boolean;
export function validationRounds(calls: ToolCall[]): Round[];
export function stuckPaths(rounds: Round[]): StuckPath[];
export function hintsReceived(calls: ToolCall[]): Record<string, number>;
export function errorsByCode(calls: ToolCall[]): Record<string, number>;
export function processMetrics(input: {
  mapping: ToolCall[];
  design: ToolCall[];
  reads: string[];
  costUsd?: number | null;
  durationMs?: number | null;
}): ProcessMetrics;
export function validScore(
  validation: { valid: boolean; errors?: unknown[]; warnings?: unknown[] } | null,
): 0 | 1 | 2;
export function reviewedCriteria(rubric: Rubric): string[];
export function parseReview(text: string, rubric: Rubric): Review;
export function caseGrade(
  input: { valid: number; fidelity: Record<string, number> | null },
  rubric: Rubric,
): {
  valid: Score;
  fidelity: { scores: Record<string, number>; score: number; max: number };
  total: Score;
};
export function totals(
  rows: Array<{ valid: number; fidelity: Record<string, number> | null }>,
  rubric: Rubric,
): Totals;
export function compare(
  a: { totals: Totals; cases?: unknown[] },
  b: { totals: Totals; cases?: unknown[] },
): Comparison;
export function renderTable(result: unknown, rubric: Rubric): string;
export function renderComparison(comparison: Comparison): string;

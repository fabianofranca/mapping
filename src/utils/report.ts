import { signal, type ReadonlySignal } from '@preact/signals';
import { withoutNames } from './problemText';

// "Diagnostics" in the comments of the code names the session's error log kept here; its text is
// copied from Settings › About.

/** How many errors are kept in memory (the most recent ones). */
export const ERROR_LOG_LIMIT = 20;

export interface ReportedError {
  /** Where the error happened (e.g. `save`, `folder.write`). */
  readonly context: string;
  readonly message: string;
  /** ISO date of the record (that of the last repetition, when grouped). */
  readonly at: string;
  /** How many times in a row the same error happened; absent when it was just one. */
  readonly count?: number;
}

const log = signal<readonly ReportedError[]>([]);

/** Errors recorded in this session, from oldest to most recent. */
export const reportedErrors: ReadonlySignal<readonly ReportedError[]> = log;

const total = signal(0);

/** Every error reported since the page loaded: repeats and the ones no longer kept included. */
export const reportedErrorCount: ReadonlySignal<number> = total;

function describe(error: unknown): string {
  if (error instanceof Error) {
    return error.name === 'Error' ? error.message : `${error.name}: ${error.message}`;
  }
  return typeof error === 'string' ? error : String(error);
}

/**
 * Records a failure that the app handles on its own (and so does not reach the user):
 * it goes to the console and to the "Diagnostics" list, which they can copy and
 * paste into a conversation. Never throws.
 */
export function reportError(
  context: string,
  error: unknown,
  now: () => string = () => new Date().toISOString(),
): void {
  console.error(`[${context}]`, error);
  const message = describe(error);
  const at = now();
  total.value = total.peek() + 1;
  const last = log.value.at(-1);
  // The same error in sequence (e.g. a loop) becomes one line with a counter.
  if (last?.context === context && last.message === message) {
    log.value = [
      ...log.value.slice(0, -1),
      { ...last, at, count: (last.count ?? 1) + 1 },
    ];
    return;
  }
  const entry: ReportedError = { context, message, at };
  log.value = [...log.value, entry].slice(-ERROR_LOG_LIMIT);
}

/**
 * Brings to Diagnostics what escapes the handlers: an uncaught error and a promise
 * rejected without `catch` (`main.tsx`). Returns the function that removes the listeners.
 */
export function listenForUncaughtErrors(target: EventTarget): () => void {
  const onError = (event: Event) => {
    const { error, message } = event as ErrorEvent;
    // Browser warning (without `error`) that the size observer deferred a notification to the
    // next frame: the drawing happens, nothing failed, and recording it lit up the Diagnostics alert.
    if (!error && /^ResizeObserver loop/.test(message)) return;
    reportError('window', error ?? message);
  };
  const onRejection = (event: Event) => {
    reportError('window', (event as PromiseRejectionEvent).reason);
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}

/**
 * Text to paste into a conversation: one error per line, the most recent first, without the names
 * the messages carry (`withoutNames`).
 */
export function formatReportedErrors(errors: readonly ReportedError[]): string {
  return [...errors]
    .reverse()
    .map((e) => {
      const repeated = e.count ? ` (×${e.count})` : '';
      return `${e.at} [${e.context}] ${withoutNames(e.message)}${repeated}`;
    })
    .join('\n');
}

/** A folder operation already measured (see `storage/folderCalls`). */
export interface FolderMeasureLine {
  readonly op: string;
  readonly calls: number;
  readonly ms: number;
}

/** `folder: open 412 calls 8300 ms; save 23 calls 900 ms`, ou `folder: no measurements`. */
function formatFolderLine(measures: readonly FolderMeasureLine[]): string {
  if (measures.length === 0) return 'folder: no measurements';
  const parts = measures.map((m) => `${m.op} ${m.calls} calls ${Math.round(m.ms)} ms`);
  return `folder: ${parts.join('; ')}`;
}

/**
 * Environment of whoever reports a problem, without names or paths (privacy). The
 * project fields are `null` outside the editor.
 */
export interface DiagnosticsInfo {
  readonly build: string;
  readonly channel: string;
  readonly schema: number;
  /** Remote image origins allowed in this browser. */
  readonly remoteImageOrigins?: number;
  readonly storage: string | null;
  /**
   * The latest measurements of each folder operation (`folder:`); `null` (or absent) outside a
   * folder project, where the line does not exist.
   */
  readonly folder?: readonly FolderMeasureLine[] | null;
  readonly userAgent: string;
  readonly window: { readonly width: number; readonly height: number };
  readonly language: string;
  readonly theme: string;
  readonly counts: {
    readonly containers: number;
    readonly markings: number;
    readonly annotations: number;
  } | null;
  readonly pendingSave: boolean | null;
}

/** Build, channel and schema, one per line (also the About "Copy"). */
export function formatBuildInfo(
  info: Pick<DiagnosticsInfo, 'build' | 'channel' | 'schema' | 'remoteImageOrigins'>,
): string {
  const lines = [
    `build: ${info.build}`,
    `channel: ${info.channel}`,
    `schema: ${info.schema}`,
  ];
  if (info.remoteImageOrigins !== undefined) {
    lines.push(`remoteImages: ${info.remoteImageOrigins} allowed origins`);
  }
  return lines.join('\n');
}

/** `34 (oldest not listed)` when some of the errors counted are no longer kept. */
function errorsValue(errors: readonly ReportedError[], counted: number): string {
  const listed = errors.reduce((sum, e) => sum + (e.count ?? 1), 0);
  const all = Math.max(listed, counted);
  return all > listed ? `${all} (oldest not listed)` : `${all}`;
}

function countsLine(counts: DiagnosticsInfo['counts']): string {
  const none = { containers: '-', markings: '-', annotations: '-' };
  const c = counts ?? none;
  return `containers: ${c.containers}, markings: ${c.markings}, annotations: ${c.annotations}`;
}

function headerLines(info: DiagnosticsInfo): string[] {
  const none = '-';
  const pending = info.pendingSave === null ? none : info.pendingSave ? 'yes' : 'no';
  return [
    formatBuildInfo(info),
    `storage: ${info.storage ?? none}`,
    ...(info.folder ? [formatFolderLine(info.folder)] : []),
    `userAgent: ${info.userAgent}`,
    `window: ${info.window.width}x${info.window.height}`,
    `language: ${info.language}`,
    `theme: ${info.theme}`,
    countsLine(info.counts),
    `pendingSave: ${pending}`,
  ];
}

/**
 * Text of "Copy" (Settings › About): the header with the environment, then the problem lines and
 * the errors. The keys stay in English and fixed, like a log, for whoever reads the report in any
 * language. `counted` is the total of errors reported, repeats and the ones no longer kept included.
 */
export function formatDiagnosticsReport(
  info: DiagnosticsInfo,
  errors: readonly ReportedError[],
  problems: readonly string[] = [],
  counted = 0,
): string {
  const header = [
    ...headerLines(info),
    `problems: ${problems.length}`,
    `errors: ${errorsValue(errors, counted)}`,
  ].join('\n');
  return [header, problems.join('\n'), formatReportedErrors(errors)]
    .filter((block) => block !== '')
    .join('\n\n');
}

export function clearReportedErrors(): void {
  log.value = [];
  total.value = 0;
}

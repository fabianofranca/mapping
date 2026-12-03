// Cancellation of the long tools (stage #3560, decision 11). The server is one single-threaded Node process: a tool
// handler that runs for seconds keeps the event loop, so the client's `notifications/cancelled` (and every other
// call) waits for it. The long tools call `checkpoint(signal)` at their steps: it gives the event loop back after
// `YIELD_AFTER_MS` of work (plus the step in progress: a step is not interrupted), and stops the work when the
// request's `AbortSignal` is aborted.

/**
 * Thrown by `checkpoint` when the request was cancelled (the client sent `notifications/cancelled`, or the connection
 * closed). It is not turned into an error answer: the SDK sends no response for an aborted request, so whatever
 * catches it only lets it go up.
 */
export class Cancelled extends Error {
  constructor() {
    super('the request was cancelled');
    this.name = 'Cancelled';
  }
}

/** The work between two yields: the most the event loop waits for a cancellation or another call. */
export const YIELD_AFTER_MS = 50;

let lastYield = performance.now();

/** Gives the event loop back for one turn: the timers, the I/O callbacks and the queued messages run. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((done) => setImmediate(done));
}

/**
 * A step of a long tool. Throws `Cancelled` when `signal` is aborted. When `YIELD_AFTER_MS` or more have passed since
 * the last yield, it yields with `setImmediate` (so a cancellation, a timer and another call get through) and checks
 * again. Without a `signal` (a caller that cannot be cancelled) it does nothing.
 */
export async function checkpoint(signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) return;
  if (signal.aborted) throw new Cancelled();
  if (performance.now() - lastYield < YIELD_AFTER_MS) return;
  await yieldToEventLoop();
  lastYield = performance.now();
  if (signal.aborted) throw new Cancelled();
}

/** Whether `error` is the cancellation of a request (nothing to answer: the client is gone or gave up). */
export function isCancelled(error: unknown): error is Cancelled {
  return error instanceof Cancelled;
}

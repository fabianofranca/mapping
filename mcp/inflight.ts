/** Counts the requests the client sent that the server has not answered yet (stage #3560, decision 12). */
export interface InflightTracker {
  /** Call with each message received from the client. */
  received(message: unknown): void;
  /** Call with each message sent to the client. */
  sent(message: unknown): void;
  /** Resolves when every request received has been answered. */
  whenIdle(): Promise<void>;
}

type Id = string | number;

function requestId(message: unknown): Id | null {
  if (typeof message !== 'object' || message === null) return null;
  const m = message as { id?: unknown; method?: unknown };
  const isId = typeof m.id === 'string' || typeof m.id === 'number';
  return typeof m.method === 'string' && isId ? (m.id as Id) : null;
}

function responseId(message: unknown): Id | null {
  if (typeof message !== 'object' || message === null) return null;
  const m = message as { id?: unknown; method?: unknown };
  const isId = typeof m.id === 'string' || typeof m.id === 'number';
  return m.method === undefined && isId ? (m.id as Id) : null;
}

export function createInflightTracker(): InflightTracker {
  const pending = new Set<Id>();
  let waiters: Array<() => void> = [];
  const release = () => {
    if (pending.size > 0) return;
    const ready = waiters;
    waiters = [];
    for (const resolve of ready) resolve();
  };
  return {
    received(message) {
      const id = requestId(message);
      if (id !== null) pending.add(id);
    },
    sent(message) {
      const id = responseId(message);
      if (id !== null && pending.delete(id)) release();
    },
    whenIdle() {
      if (pending.size === 0) return Promise.resolve();
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}

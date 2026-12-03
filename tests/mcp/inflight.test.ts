import { describe, expect, it } from 'vitest';
import { createInflightTracker } from '../../mcp/inflight';

describe('in-flight requests (stage #3560, decision 12)', () => {
  it('is idle with no request, and a notification never counts', async () => {
    const t = createInflightTracker();
    t.received({ jsonrpc: '2.0', method: 'notifications/initialized' });
    await expect(t.whenIdle()).resolves.toBeUndefined();
  });

  it('waits until every request received has been answered', async () => {
    const t = createInflightTracker();
    t.received({ jsonrpc: '2.0', id: 1, method: 'tools/call' });
    t.received({ jsonrpc: '2.0', id: 'b', method: 'tools/call' });
    let idle = false;
    void t.whenIdle().then(() => (idle = true));
    t.sent({ jsonrpc: '2.0', id: 1, result: {} });
    await Promise.resolve();
    expect(idle).toBe(false);
    t.sent({ jsonrpc: '2.0', id: 'b', error: { code: -1, message: 'x' } });
    await Promise.resolve();
    expect(idle).toBe(true);
  });

  it('a request the server sends to the client does not count as an answer', async () => {
    const t = createInflightTracker();
    t.received({ jsonrpc: '2.0', id: 1, method: 'tools/call' });
    t.sent({ jsonrpc: '2.0', id: 1, method: 'ping' });
    let idle = false;
    void t.whenIdle().then(() => (idle = true));
    await Promise.resolve();
    expect(idle).toBe(false);
  });
});

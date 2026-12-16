// B5 (delivery #5319, decision 20): the library's notices are pruned and shortened. Before (the epic after B4): 142
// notices, 30,136 bytes of compact JSON, 61 `diverges` over 160 characters, 53 `pending`. The numbers below are ceilings.
import { describe, expect, it } from 'vitest';
import { types } from '../support/material3Library';

interface Notice {
  kind: string;
  message: string;
  ref: string;
}
type WithNotices = { notices?: Notice[] };

const placed: { place: string; notice: Notice }[] = types.flatMap((t) => [
  ...((t as WithNotices).notices ?? []).map((notice) => ({ place: t.id, notice })),
  ...t.fields.flatMap((f) =>
    ((f as WithNotices).notices ?? []).map((notice) => ({
      place: `${t.id}.${f.key}`,
      notice,
    })),
  ),
]);
const notices = placed.map((p) => p.notice);

const CEILING_COUNT = 135;
const CEILING_BYTES = 25_300;
const MAX_DIVERGES = 160;

describe('the notices of the Material 3 (Compose) library', () => {
  it('stay within the pinned count and size', () => {
    const bytes = new TextEncoder().encode(
      notices.map((n) => JSON.stringify(n)).join(''),
    ).length;
    expect(notices.length).toBeLessThanOrEqual(CEILING_COUNT);
    expect(bytes).toBeLessThanOrEqual(CEILING_BYTES);
  });

  it('keep each `diverges` message to 160 characters', () => {
    const long = notices.filter(
      (n) => n.kind === 'diverges' && n.message.length > MAX_DIVERGES,
    );
    expect(long.map((n) => n.message)).toEqual([]);
  });

  it('never repeat a message on the same type or field', () => {
    const seen = new Set<string>();
    const repeated = placed.filter(({ place, notice }) => {
      const key = `${place}|${notice.message}`;
      return seen.has(key) ? true : !seen.add(key);
    });
    expect(repeated.map((p) => `${p.place}: ${p.notice.message}`)).toEqual([]);
  });

  it('leave out on purpose what the docs say is left out (no `pending` notice for it)', () => {
    const pending = notices.filter((n) => n.kind === 'pending').map((n) => n.message);
    for (const name of ['alignment', 'colorFilter', 'valueRange', 'pageSize']) {
      expect(pending.filter((m) => m.includes(`\`${name}\``))).toEqual([]);
    }
  });
});

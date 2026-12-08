import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  R25_LIBRARY_IDS,
  buildR25Library,
  makeR25Root,
  removeR25Root,
  type R25Library,
} from './r25Libraries';

// Phase AT7: the libraries of R25.61 to R25.135 build, with the files their steps write.

const root = makeR25Root();
afterAll(() => removeR25Root(root));

const NEW_IDS: R25Library[] = R25_LIBRARY_IDS.slice(R25_LIBRARY_IDS.indexOf('m3-cap'));
const CARD_ONLY = new Set<R25Library>([
  'm3-cap',
  'm3-fx',
  'm3-rot',
  'm3-sombras',
  'm3-herdada',
  'm3-just',
  'm3-let',
  'm3-hug',
  'm3-hug2',
]);

describe('R25 libraries R25.61 to R25.135', () => {
  it.each(NEW_IDS)('builds %s', (id) => {
    const dir = buildR25Library(root, id);
    expect(readdirSync(dir).some((f) => f.endsWith('.spec.json'))).toBe(true);
    expect(existsSync(join(dir, 'components/card.json'))).toBe(true);
    if (id.startsWith('m3-alinh'))
      expect(existsSync(join(dir, 'components/spacer.json'))).toBe(true);
    if (id.startsWith('m3-grade'))
      expect(existsSync(join(dir, 'components/navigation-bar.json'))).toBe(true);
    if (CARD_ONLY.has(id))
      expect(existsSync(join(dir, 'components/chip.json'))).toBe(true);
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Stage #5229, D1 and D20: the app says "alteração/alterações", never "mudança(s)".

const read = (path: string) => readFileSync(path, 'utf8');

describe('review vocabulary', () => {
  it('has no "mudança" in src/i18n', () => {
    const dir = join(__dirname, '../../src/i18n');
    const hits = readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) =>
        read(join(dir, f))
          .split('\n')
          .map((line, i) => ({ f, i: i + 1, line }))
          .filter(({ line }) => /mudan[çc]a/i.test(line))
          .map(({ f, i }) => `${f}:${i}`),
      );
    expect(hits).toEqual([]);
  });

  it('has no "mudança" in the guide\'s messages', () => {
    const text = read(join(__dirname, '../../scripts/guide/messages.ts'));
    expect(/mudan[çc]a/i.test(text)).toBe(false);
  });
});

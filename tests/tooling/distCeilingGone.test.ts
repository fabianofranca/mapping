// @vitest-environment node
// Stage #4973, phase DM3: the `dist/index.html` ceiling machinery is gone. The size step only measures (size and growth over the
// base in the summary, a warning above 100 KiB); no session raises a ceiling or files a ceiling `bug` for it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const GONE_FILES = [
  'scripts/ci/distBudget.mjs',
  'scripts/ci/dist-budget.json',
  'tests/tooling/distBudget.test.ts',
];
const SELF = 'tests/tooling/distCeilingGone.test.ts';
// The records keep their history; the guard test names the strings it forbids; the Portuguese allowlist quotes the ones the records still hold.
const EXEMPT = [
  /^changelog\//,
  /^docs\/design-system\//,
  new RegExp(`^${SELF}$`),
  /^tests\/tooling\/portugueseAllowlist\.ts$/,
];
const FORBIDDEN = [
  'distBudget.mjs',
  'dist-budget.json',
  'indexHtmlMaxBytes',
  'INDEX_HTML_MAX_BYTES',
  'Teto do dist/index.html acima dos limites',
  'Orçamento do dist/index.html',
  'Teto na última revisão do dono',
];

function trackedTextFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .split('\0')
    .filter((f) => f && existsSync(f) && !EXEMPT.some((r) => r.test(f)))
    .filter((f) => !/\.(png|jpe?g|gif|webp|ico|zip|woff2?|ttf|otf|pdf|wasm)$/i.test(f));
}

describe('the dist ceiling machinery is gone (stage #4973, decision 11)', () => {
  it.each(GONE_FILES)('%s does not exist', (file) => {
    expect(existsSync(file)).toBe(false);
  });

  it('no tracked text file outside the records names the ceiling machinery', () => {
    const hits: string[] = [];
    for (const file of trackedTextFiles()) {
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      if (text.includes('\0')) continue;
      for (const term of FORBIDDEN)
        if (text.includes(term)) hits.push(`${file}: ${term}`);
    }
    expect(hits).toEqual([]);
  });
});

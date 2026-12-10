// @vitest-environment node
// Stage #4973, phase DM1 (decisions 3 and 7): `scripts/ci/distSize.mjs` measures `dist/index.html` and its
// growth over the PR's base; it warns above 100 KiB and never fails.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GROWTH_WARNING_BYTES,
  report,
  // @ts-expect-error .mjs module without type declarations
} from '../../scripts/ci/distSize.mjs';

interface Report {
  summary: string;
  warning: string | null;
}
const run = report as (input: {
  size: number;
  baseSize?: number;
  baseLabel?: string;
  baseMissing?: string;
}) => Report;

const BASE = 3_000_000;

describe('GROWTH_WARNING_BYTES', () => {
  it('is 100 KiB (102,400 bytes)', () => {
    expect(GROWTH_WARNING_BYTES).toBe(102_400);
  });
});

describe('report()', () => {
  it('a growth of exactly 102,400 bytes gives no warning', () => {
    const r = run({ size: BASE + 102_400, baseSize: BASE, baseLabel: 'abc1234' });
    expect(r.warning).toBeNull();
  });

  it('a growth of 102,401 bytes gives the warning text of decision 7', () => {
    const r = run({ size: BASE + 102_401, baseSize: BASE, baseLabel: 'abc1234' });
    expect(r.warning).toBe(
      '::warning file=dist/index.html::dist/index.html grew 102401 bytes (100.0 KiB) over the base abc1234, above the 100 KiB warning: check for an accidental embed (a font, an image, a duplicated dependency).',
    );
  });

  it('a shrink gives a negative growth and no warning', () => {
    const r = run({ size: BASE - 2048, baseSize: BASE, baseLabel: 'abc1234' });
    expect(r.warning).toBeNull();
    expect(r.summary).toContain('growth -2048 bytes (-2.0 KiB).');
  });

  it('a missing base says why and gives no warning', () => {
    const r = run({ size: BASE, baseMissing: 'not a pull request' });
    expect(r.warning).toBeNull();
    expect(r.summary).toContain('Base: not measured (not a pull request).');
    expect(r.summary).not.toContain('growth');
  });

  it('the summary lines and the KiB with one decimal', () => {
    const r = run({ size: 3_145_728 + 1536, baseSize: 3_145_728, baseLabel: 'abc1234' });
    expect(r.summary.split('\n')).toEqual([
      '### dist/index.html',
      '',
      '3147264 bytes (3073.5 KiB).',
      '',
      'Base abc1234: 3145728 bytes (3072.0 KiB); growth +1536 bytes (+1.5 KiB).',
    ]);
  });
});

describe('the CLI', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const tmp = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'dist-size-'));
    dirs.push(d);
    return d;
  };
  const file = (dir: string, name: string, bytes: number): string => {
    const p = join(dir, name);
    writeFileSync(p, 'x'.repeat(bytes));
    return p;
  };
  const cli = (args: string[]) =>
    spawnSync('node', ['scripts/ci/distSize.mjs', ...args], { encoding: 'utf8' });

  it('writes the summary to --summary and prints no warning below the threshold', () => {
    const dir = tmp();
    const summary = join(dir, 'summary.md');
    writeFileSync(summary, 'before\n');
    const r = cli([
      '--file',
      file(dir, 'now.html', 5000),
      '--base-file',
      file(dir, 'base.html', 4000),
      '--base-label',
      'abc1234',
      '--summary',
      summary,
    ]);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('::warning');
    const text = readFileSync(summary, 'utf8');
    expect(text.startsWith('before\n')).toBe(true);
    expect(text).toContain('5000 bytes (4.9 KiB).');
    expect(text).toContain(
      'Base abc1234: 4000 bytes (3.9 KiB); growth +1000 bytes (+1.0 KiB).',
    );
  });

  it('prints the ::warning line only above the threshold and exits 0', () => {
    const dir = tmp();
    const r = cli([
      '--file',
      file(dir, 'now.html', 200_000),
      '--base-file',
      file(dir, 'base.html', 1000),
      '--base-label',
      'abc1234',
      '--summary',
      join(dir, 'summary.md'),
    ]);
    expect(r.status).toBe(0);
    const warnings = r.stdout.split('\n').filter((l) => l.startsWith('::warning'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('grew 199000 bytes');
  });

  it('without --summary the Markdown goes to stdout', () => {
    const dir = tmp();
    const r = cli([
      '--file',
      file(dir, 'now.html', 10),
      '--base-missing',
      'not a pull request',
    ]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('### dist/index.html');
    expect(r.stdout).toContain('Base: not measured (not a pull request).');
  });

  it('an unreadable --base-file degrades to "not measured" and still writes the size', () => {
    const dir = tmp();
    const r = cli([
      '--file',
      file(dir, 'now.html', 10),
      '--base-file',
      join(dir, 'missing.html'),
    ]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('10 bytes (0.0 KiB).');
    expect(r.stdout).toContain('Base: not measured (base file unreadable).');
    expect(r.stdout).not.toContain('::warning');
  });

  it('a usage error exits 2: no --file, unknown flag, unreadable --file, --base-file with --base-missing', () => {
    const dir = tmp();
    const now = file(dir, 'now.html', 10);
    const base = file(dir, 'base.html', 10);
    expect(cli([]).status).toBe(2);
    expect(cli(['--file', now, '--nope']).status).toBe(2);
    expect(cli(['--file', join(dir, 'missing.html')]).status).toBe(2);
    const both = cli(['--file', now, '--base-file', base, '--base-missing', 'x']);
    expect(both.status).toBe(2);
    expect(both.stderr).toContain('Usage');
  });
});

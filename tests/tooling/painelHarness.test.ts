// @vitest-environment node
// Phase B1 (stage #4717, decisions 14 to 16): the forked-worker harness of `tests/support/painel.ts` gives the same
// `{ code, out, err }` as a real `python3 painel.py` process, for a fixed list of calls, and a global set by one call
// does not reach the next. The panel's output is Portuguese (frozen vocabulary), so the file is a guard block.
// portuguese-guard:begin expected panel output, frozen vocabulary of decision 16 of #741
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  painel,
  painelOk,
  type PainelOptions,
  type PainelResult,
} from '../support/painel';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-01-01T00:00:00Z';

// The reference runs a real process per call: under the full suite's load the 5 s default is too short.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const temps: string[] = [];
function temp(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'painel-parity-'));
  temps.push(d);
  return d;
}
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

function real(args: string[], opts: PainelOptions = {}): PainelResult {
  const r = spawnSync('python3', [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: opts.cwd,
    env: opts.env as NodeJS.ProcessEnv | undefined,
    input: opts.input,
  });
  return { code: r.status ?? -1, out: r.stdout, err: r.stderr };
}

/** The same call through both, and the two results equal. */
function same(args: string[], opts: PainelOptions = {}): PainelResult {
  const viaHarness = painel(args, opts);
  expect(viaHarness).toEqual(real(args, opts));
  return viaHarness;
}

describe('painel harness parity', () => {
  it('--help prints the usage and exits 0', () => {
    const r = same(['--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('usage: painel.py');
  });

  it('an argparse usage error exits 2 with the message on stderr', () => {
    const r = same(['nope']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('invalid choice');
  });

  it('an `erro:` exit gives code 2', () => {
    const r = same(['--now', 'bad', 'show', temp()]);
    expect(r.code).toBe(2);
    expect(r.err).toContain('erro:');
  });

  it('`phase-plan -` reads the input', () => {
    const r = same(['phase-plan', '-'], {
      input: 'B1 | sub=#1 | effort=high | after=none | toca=src/a.ts\n',
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('fases=B1:#1:high:-');
  });

  it('`toca` runs with the cwd at the repository root', () => {
    const r = same(['toca', 'docs/FLOW.md'], { cwd: process.cwd() });
    expect(r.code).toBe(1);
    expect(r.out).toContain('inválida');
  });

  it('`init`, `row` and `show` on a temporary folder with --now', () => {
    const dir = temp();
    const realDir = temp();
    const viaHarness = [
      painel(['--now', NOW, 'init', dir]),
      painel(['--now', NOW, 'row', dir, '#123', 'status=aguardando']),
      painel(['show', dir]),
    ];
    const viaReal = [
      real(['--now', NOW, 'init', realDir]),
      real(['--now', NOW, 'row', realDir, '#123', 'status=aguardando']),
      real(['show', realDir]),
    ];
    const norm = (r: PainelResult, d: string): PainelResult => ({
      ...r,
      out: r.out.split(d).join('<dir>'),
      err: r.err.split(d).join('<dir>'),
    });
    expect(viaHarness.map((r) => norm(r, dir))).toEqual(
      viaReal.map((r) => norm(r, realDir)),
    );
    expect(viaHarness[2]!.code).toBe(0);
    expect(viaHarness[2]!.out).toContain('#123');
  });

  it('the extra `env` of a call reaches `painel.py` (and its children)', () => {
    const dir = temp();
    painelOk(['--now', NOW, 'init', dir]);
    // Only python3 on the PATH: `context --medir` cannot find `node`.
    const bin = path.join(temp(), 'bin');
    mkdirSync(bin);
    const py = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], {
      encoding: 'utf8',
    }).stdout.trim();
    symlinkSync(py, path.join(bin, 'python3'));
    const opts = { env: { ...process.env, PATH: bin } };
    const r = same(['context', dir, '--medir', '--threshold', '400000'], opts);
    expect(r.code).toBe(2);
    expect(r.err).toContain("'node'");
  });

  it('a global set by one call (--now) does not reach the next call', () => {
    const dir = temp();
    painelOk(['--now', NOW, 'init', dir]);
    painelOk(['--now', '2020-02-02T00:00:00Z', 'log', dir, 'first']);
    painelOk(['log', dir, 'second']);
    const log = JSON.parse(readFileSync(path.join(dir, 'log.json'), 'utf8')) as {
      at: string;
      text: string;
    }[];
    expect(log.find((e) => e.text === 'first')?.at).toBe('2020-02-02T00:00:00Z');
    // The second call took the real clock, not the first call's override.
    expect(log.find((e) => e.text === 'second')?.at).not.toBe('2020-02-02T00:00:00Z');
    expect(log.find((e) => e.text === 'second')?.at.startsWith('20')).toBe(true);
  });

  it('`painelOk` returns stdout and throws with stderr and code on a non-zero exit', () => {
    expect(painelOk(['--help'])).toContain('usage: painel.py');
    expect(() => painelOk(['nope'])).toThrow(/invalid choice/);
  });
});
// portuguese-guard:end

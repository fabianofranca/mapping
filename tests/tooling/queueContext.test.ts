// @vitest-environment node
// Stage #1874, phase CX1, redone by stage #3635, phase CL2: `painel.py context --medir --threshold <n>` measures the context
// with `contextUsage.mjs` and writes the tokens and the limit (`min(350000, n - 80000)`) with the source; the by-hand tokens are
// still accepted (source `manual`, or `get_session`), and `show` states the source, flags the context above the limit, the
// by-hand measure and the stale measure (over 70 min).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-11-10T10:00:00Z';
const THRESHOLD = '367000';
const MEDIR = ['--medir', '--threshold', THRESHOLD];
const MEDIR_1M = ['--medir', '--max', '1000000'];
const AVISO_MAO = ' — medido à mão: meça com context --medir';
// Tests that spawn several painel.py subprocesses: headroom for CI under load.
const TEMPO = 30_000;

let dir = '';
let scratch = '';
let config = '';

function runAt(
  now: string,
  args: string[],
  env: Record<string, string | undefined> = {},
) {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  delete clean.CLAUDE_CODE_SESSION_ID;
  delete clean.CLAUDE_CONFIG_DIR;
  return spawnSync('python3', [SCRIPT, '--now', now, ...args], {
    encoding: 'utf8',
    env: { ...clean, ...env },
  });
}

/** Runs with the fixture transcript and the `abc` session; `sessao: false` removes the session variable. */
function ctx(
  args: string[],
  opts: { now?: string; sessao?: boolean; config?: string } = {},
) {
  const env: Record<string, string | undefined> = {
    CLAUDE_CONFIG_DIR: opts.config ?? config,
  };
  if (opts.sessao !== false) env.CLAUDE_CODE_SESSION_ID = 'abc';
  return runAt(opts.now ?? NOW, args, env);
}

function ok(args: string[], now = NOW): string {
  const r = runAt(now, args);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

function meta(): Record<string, unknown> {
  const all = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as Array<
    Record<string, unknown>
  >;
  return all[0] ?? {};
}

function setMeta(patch: Record<string, unknown>) {
  const file = path.join(dir, 'meta.json');
  const all = JSON.parse(readFileSync(file, 'utf8')) as Array<Record<string, unknown>>;
  all[0] = { ...all[0], ...patch };
  writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
}

/** `contexto: …` do `show`, no instante `now`. */
function line(now = NOW): string {
  const out = ok(['show', dir], now);
  return out.split('\n').find((l) => l.startsWith('contexto:')) ?? '';
}

function transcript(id: string, tokens: number): string {
  const folder = path.join(scratch, 'projects', 'p');
  mkdirSync(folder, { recursive: true });
  const entry = {
    type: 'assistant',
    isSidechain: false,
    message: {
      model: 'claude-sonnet-5-5',
      role: 'assistant',
      usage: {
        input_tokens: 2,
        cache_read_input_tokens: tokens - 2 - 100,
        cache_creation_input_tokens: 100,
      },
    },
  };
  writeFileSync(path.join(folder, `${id}.jsonl`), JSON.stringify(entry) + '\n');
  return scratch;
}

beforeAll(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'queue-context-cfg-'));
  config = transcript('abc', 112_697);
});
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'queue-context-'));
  ok(['init', dir]);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('painel.py context --medir (CL2, decisions 6 and 7 of #3635)', () => {
  it('measures the session transcript: writes tokens, limit, source sessao and contextAt, and prints medido:', () => {
    const r = ctx(['context', dir, ...MEDIR]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('medido: contexto=112697 limit=287000 fonte=sessao');
    expect(meta().contextTokens).toBe(112_697);
    expect(meta().contextLimit).toBe(287_000);
    expect(meta().contextFonte).toBe('sessao');
    expect(meta().contextAt).toBe(NOW);
  });

  it('removes a legacy context percentage', () => {
    setMeta({ context: 20 });
    ctx(['context', dir, ...MEDIR]);
    expect('context' in meta()).toBe(false);
  });

  it('--max is the same value as --threshold: a 1M window gives the 350000 ceiling', () => {
    const r = ctx(['context', dir, ...MEDIR_1M]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('limit=350000');
    expect(meta().contextLimit).toBe(350_000);
  });

  it('a threshold of 1000000 keeps the 350000 ceiling, and one of 400000 gives 320000', () => {
    ctx(['context', dir, '--medir', '--threshold', '1000000']);
    expect(meta().contextLimit).toBe(350_000);
    ctx(['context', dir, '--medir', '--threshold', '400000']);
    expect(meta().contextLimit).toBe(320_000);
  });

  it('without CLAUDE_CODE_SESSION_ID writes the source recente', () => {
    const r = ctx(['context', dir, ...MEDIR], { sessao: false });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('fonte=recente');
    expect(meta().contextFonte).toBe('recente');
  });

  it('without a transcript: code 2, the script reason and the exception path on stderr, meta unchanged', () => {
    const antes = readFileSync(path.join(dir, 'meta.json'), 'utf8');
    const r = ctx(['context', dir, ...MEDIR], {
      config: path.join(scratch, 'nao-existe'),
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('sem medida (transcript abc.jsonl não achado em');
    expect(r.stderr).toContain('--fonte get_session --threshold');
    expect(readFileSync(path.join(dir, 'meta.json'), 'utf8')).toBe(antes);
  });
});

describe('painel.py context — usage errors and by-hand tokens (CL2, decision 6 of #3635)', () => {
  const casos: Array<[string, string[]]> = [
    ['--medir without --threshold or --max', ['--medir']],
    [
      '--threshold and --max together',
      ['--medir', '--threshold', THRESHOLD, '--max', '1000000'],
    ],
    ['--max without --medir and without tokens', ['--max', '1000000']],
    ['--medir with <tokens>', ['20000', ...MEDIR]],
    ['neither <tokens> nor --medir', []],
    ['<tokens> without --threshold or --max', ['20000']],
    ['<tokens> and --medir without a threshold', ['20000', '--medir']],
    ['--fonte with --medir', [...MEDIR, '--fonte', 'get_session']],
    [
      '--fonte with another value',
      ['20000', '--fonte', 'sessao', '--threshold', THRESHOLD],
    ],
    ['--max with a Unicode digit', ['--medir', '--max', '²']],
    ['--threshold at or below the margin', ['--medir', '--threshold', '80000']],
    ['<tokens> with a percent sign', ['20%', '--threshold', THRESHOLD]],
    ['<tokens> negative', ['-1', '--threshold', THRESHOLD]],
    ['<tokens> with a decimal', ['5.5', '--threshold', THRESHOLD]],
    ['by-hand --threshold at the margin', ['20000', '--threshold', '80000']],
    [
      'by-hand --threshold and --max together',
      ['20000', '--threshold', THRESHOLD, '--max', '1000000'],
    ],
  ];
  it.each(casos)('%s: code 2 and nothing written', (_nome, args) => {
    const antes = readFileSync(path.join(dir, 'meta.json'), 'utf8');
    const r = ctx(['context', dir, ...args]);
    expect(r.status, r.stdout).toBe(2);
    expect(readFileSync(path.join(dir, 'meta.json'), 'utf8')).toBe(antes);
  });

  it('bad <tokens> without a threshold names the tokens, not the missing flag', () => {
    const r = ctx(['context', dir, '55%']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('tokens needs an integer');
  });

  it('context <tokens> --threshold writes the source manual, the limit, and show flags the by-hand measure', () => {
    ok(['context', dir, '200000', '--threshold', THRESHOLD]);
    expect(meta().contextTokens).toBe(200_000);
    expect(meta().contextLimit).toBe(287_000);
    expect(meta().contextFonte).toBe('manual');
    expect(line()).toBe(`contexto: 200000 of 287000 tokens (${NOW}, manual)${AVISO_MAO}`);
  });

  it('context <tokens> --fonte get_session --threshold writes get_session and no source notice', () => {
    ok(['context', dir, '200000', '--fonte', 'get_session', '--threshold', THRESHOLD]);
    expect(meta().contextFonte).toBe('get_session');
    expect(line()).toBe(`contexto: 200000 of 287000 tokens (${NOW}, get_session)`);
  });

  it('context <tokens> --max (the max_tokens of a 1M window) writes the 350000 ceiling', () => {
    ok(['context', dir, '0', '--fonte', 'get_session', '--max', '1000000']);
    expect(meta().contextTokens).toBe(0);
    expect(meta().contextLimit).toBe(350_000);
  });

  it('the measure printed by the script shows on `show` with no notice', () => {
    ctx(['context', dir, ...MEDIR]);
    expect(line()).toBe(`contexto: 112697 of 287000 tokens (${NOW}, sessao)`);
  });
});

describe('painel.py show — context warnings (CX1 decision 5, CL2 decision 7 of #3635)', () => {
  it('stale measure: exactly 70 min is not, 71 min is', () => {
    ctx(['context', dir, ...MEDIR]);
    expect(line('2026-11-10T11:10:00Z')).toBe(
      `contexto: 112697 of 287000 tokens (${NOW}, sessao)`,
    );
    expect(line('2026-11-10T11:11:00Z')).toBe(
      `contexto: 112697 of 287000 tokens (${NOW}, sessao) — medida velha (há 71 min): meça com context --medir`,
    );
  });

  it('an old record without contextFonte shows — and the hand-given notice', () => {
    setMeta({ contextTokens: 20_000, contextLimit: 350_000, contextAt: NOW });
    expect(line()).toBe(`contexto: 20000 of 350000 tokens (${NOW}, —)${AVISO_MAO}`);
  });

  it('at the limit there is no alert, one token above it the switch alert comes before the source notice', () => {
    ok(['context', dir, '287000', '--threshold', THRESHOLD]);
    expect(line()).toBe(`contexto: 287000 of 287000 tokens (${NOW}, manual)${AVISO_MAO}`);
    ok(['context', dir, '287001', '--threshold', THRESHOLD]);
    expect(line()).toBe(
      `contexto: 287001 of 287000 tokens (${NOW}, manual) — above the limit: troque de sessão agora ("Troca de sessão")${AVISO_MAO}`,
    );
  });

  it('with a 1M window the limit is 350000: the same point as the old 35%', () => {
    ok(['context', dir, '350000', '--fonte', 'get_session', '--max', '1000000']);
    expect(line()).not.toContain('above the limit');
    ok(['context', dir, '350001', '--fonte', 'get_session', '--max', '1000000']);
    expect(line()).toContain('above the limit: troque de sessão agora');
  });

  it('a meta with only the legacy context percentage prints contexto: —', () => {
    setMeta({ context: 40, contextAt: NOW, contextFonte: 'manual' });
    expect(line()).toBe('contexto: —');
  });

  it('with no record the line stays contexto: —', () => {
    expect(line()).toBe('contexto: —');
  });
});

describe('painel.py AUTOCOMPACT_MARGIN (CL2, decision 6 of #3635)', () => {
  it('equals the one exported by scripts/ci/contextUsage.mjs', async () => {
    const mod = (await import(path.resolve('scripts/ci/contextUsage.mjs'))) as {
      AUTOCOMPACT_MARGIN: number;
    };
    const source = readFileSync(
      '.agents/skills/implementar-fila/painel/painel.py',
      'utf8',
    );
    const match = /^AUTOCOMPACT_MARGIN = (\d+)/m.exec(source);
    expect(match?.[1]).toBe(String(mod.AUTOCOMPACT_MARGIN));
  });
});

describe('painel.py apply with context --medir (CX1, decision 2)', () => {
  it(
    'a linha context --medir --threshold grava como o comando solto',
    () => {
      const lote = path.join(scratch, 'lote.txt');
      writeFileSync(lote, `context ${MEDIR.join(' ')}\n`);
      const r = ctx(['apply', dir, lote]);
      expect(r.status, r.stderr).toBe(0);
      expect(meta().contextTokens).toBe(112_697);
      expect(meta().contextLimit).toBe(287_000);
      expect(meta().contextFonte).toBe('sessao');
    },
    TEMPO,
  );

  it('a medida que falha derruba o lote inteiro, sem gravar', () => {
    const lote = path.join(scratch, 'lote2.txt');
    writeFileSync(lote, `log "x"\ncontext ${MEDIR.join(' ')}\n`);
    const antes = readFileSync(path.join(dir, 'log.json'), 'utf8');
    const r = ctx(['apply', dir, lote], { config: path.join(scratch, 'nao-existe') });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('linha 2');
    expect(readFileSync(path.join(dir, 'log.json'), 'utf8')).toBe(antes);
  });
});

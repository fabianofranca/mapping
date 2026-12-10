// @vitest-environment jsdom
// Phase QS3 (stage #3402, sub-issue #3409, decision 9): standalone fetch adapter
// for `.claude/skills/implementar-fila/painel/index.html` when `dash` is absent.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PAGE = '.claude/skills/implementar-fila/painel/index.html';

type Row = Record<string, unknown>;
type CalcSpec = { inputs: string[]; fn: (...datasets: Row[][]) => Row[] };
type DataResult = { status: 'ok'; data: Row[] } | { status: 'failed'; message: string };

interface FixtureData {
  queue: Row[];
  meta: Row[];
  log: Row[];
}

function makeFixture(): FixtureData {
  return {
    queue: [
      {
        order: 1,
        issue: '#10',
        title: 'Completed stage',
        kind: 'etapa',
        status: 'concluída',
        pr: '101',
        started: '2026-11-28T10:00:00Z',
        ended: '2026-11-28T11:30:00Z',
        phases: 'F1:ok',
        phasesTotal: 1,
        phasesDone: 1,
      },
      {
        order: 2,
        issue: '#20',
        title: 'Active stage',
        kind: 'etapa',
        status: 'em andamento',
        stage: 'Fase',
        pr: '102',
        started: '2026-11-28T12:00:00Z',
        phases: 'F1:ok|F2:rodando',
        phasesTotal: 2,
        phasesDone: 1,
      },
    ],
    meta: [
      {
        runStart: '2026-11-28T10:00:00Z',
        updatedAt: '2026-11-28T12:15:00Z',
        current: 'Running #20 F2',
        vagas: 'Vagas 1/2',
        vagasItens: ['Vagas 1/2'],
        grafoNos: [
          {
            issue: '#20',
            titulo: 'Active stage',
            estado: 'andamento',
            grupo: 'em andamento',
            motivo: 'F2 running',
          },
        ],
        grafoSetas: [],
        sessions: [
          {
            id: 's1',
            kind: 'fase',
            issue: '#10',
            created: '2026-11-28T10:05:00Z',
            cost: { usd: 1.5, at: '2026-11-28T11:20:00Z' },
          },
          {
            id: 's2',
            kind: 'fase',
            issue: '#20',
            created: '2026-11-28T12:05:00Z',
            cost: { usd: 2.25, at: '2026-11-28T12:15:00Z' },
          },
        ],
        uso: [
          {
            papel: 'fase',
            modelo: 'Sonnet',
            esforco: 'high',
            sessoes: 2,
            custoMediano: 1.875,
            taxaRetrabalho: 0,
            taxaFalha: 0,
          },
        ],
        canarios: [
          {
            id: 'B',
            papel: 'fase',
            de: 'Sonnet high',
            modelo: 'Sonnet',
            esforco: 'medium',
            contadas: 1,
            n: 5,
            retrabalhos: 0,
            volta: 2,
            estado: 'ativo',
            resumo: { veredito: 'promover' },
          },
        ],
        requests: [
          {
            id: 'SUP-1',
            tipo: 'A',
            pedido: 'adjust panel title',
            estado: 'aplicado',
            at: '2026-11-28T11:00:00Z',
          },
        ],
        rules: [
          { id: 'R1', origem: 'dono', texto: 'wait for green CI before merge' },
          {
            id: 'R0',
            origem: 'SUP-1',
            texto: 'retired rule',
            endedAt: '2026-11-27T10:00:00Z',
          },
        ],
      },
    ],
    log: [
      { at: '2026-11-28T10:00:00Z', text: 'Queue started' },
      { at: '2026-11-28T12:15:00Z', text: 'Started #20 F2' },
    ],
  };
}

function mountPage(): string {
  const parsed = new DOMParser().parseFromString(readFileSync(PAGE, 'utf8'), 'text/html');
  const script = parsed.querySelector('script')?.textContent ?? '';
  document.body.replaceChildren(...Array.from(parsed.body.childNodes));
  return script;
}

function runWithDash(fixture: FixtureData): void {
  const script = mountPage();
  const datasets: Record<string, Row[]> = {
    queue: fixture.queue,
    meta: fixture.meta,
    log: fixture.log,
  };
  const calcs = new Map<string, CalcSpec>();
  let onDataCb: () => void = () => undefined;
  const data = (id: string): DataResult => {
    const calc = calcs.get(id);
    if (!calc) return { status: 'ok', data: datasets[id] ?? [] };
    try {
      return {
        status: 'ok',
        data: calc.fn(...calc.inputs.map((i) => datasets[i] ?? [])),
      };
    } catch (error) {
      return { status: 'failed', message: String((error as Error).message) };
    }
  };
  const dash = {
    calc: (id: string, spec: CalcSpec) => calcs.set(id, spec),
    data,
    onData: (cb: () => void) => {
      onDataCb = cb;
    },
  };
  new Function('dash', 'setInterval', script)(dash, () => 0);
  onDataCb();
}

function runStandalone(search = ''): void {
  const script = mountPage();
  const url = search ? `/dashboard/index.html${search}` : '/dashboard/index.html';
  window.history.replaceState({}, '', url);
  // Execute with `dash` completely absent (undefined in script scope).
  new Function('setInterval', script)(() => 0);
}

async function flushPromises(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function snapshotDom() {
  const text = (sel: string) => document.querySelector(sel)?.textContent?.trim() ?? '';
  const listItems = (sel: string) =>
    Array.from(document.querySelectorAll(`${sel} li`)).map(
      (li) => li.textContent?.trim() ?? '',
    );
  const tableRows = (sel: string) =>
    Array.from(document.querySelectorAll(`${sel} tbody tr`)).map((tr) =>
      Array.from(tr.children).map((td) => td.textContent?.trim() ?? ''),
    );
  return {
    cur: text('#mp-cur'),
    total: text('#mp-total'),
    totlab: text('#mp-totlab'),
    barWidth:
      (document.querySelector('#mp-bar') as HTMLElement | null)?.style.width ?? '',
    grafo: text('#mp-grafo'),
    concluidasResumo: text('#mp-concluidas-resumo'),
    concluidasLista: text('#mp-concluidas-lista'),
    custoTotal: text('#mp-custo-total'),
    custoRows: tableRows('#mp-custo'),
    usoRows: tableRows('#mp-uso'),
    canarios: listItems('#mp-canarios'),
    pedidos: listItems('#mp-pedidos'),
    regras: listItems('#mp-regras'),
    log: listItems('#mp-log'),
  };
}

function mockFetchForFixture(fixture: FixtureData) {
  return vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(
    async (input) => {
      const url = String(input);
      const body = url.endsWith('/queue.json')
        ? fixture.queue
        : url.endsWith('/meta.json')
          ? fixture.meta
          : url.endsWith('/log.json')
            ? fixture.log
            : null;
      if (!body) {
        return { ok: false, status: 404, json: async () => ({}) } as Response;
      }
      return { ok: true, status: 200, json: async () => body } as Response;
    },
  );
}

describe('painel/index.html standalone fetch adapter (QS3, #3409)', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    window.history.replaceState({}, '', '/dashboard/index.html');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    window.history.replaceState({}, '', '/dashboard/index.html');
  });

  it('populates all panel sections via fetch when dash is undefined, matching dash mode identically', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T13:00:00Z'));
    const fixture = makeFixture();

    runWithDash(fixture);
    const expected = snapshotDom();

    const fetchMock = mockFetchForFixture(fixture);
    vi.stubGlobal('fetch', fetchMock);

    runStandalone();
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledWith('../state/queue.json', { cache: 'no-store' });
    expect(fetchMock).toHaveBeenCalledWith('../state/meta.json', { cache: 'no-store' });
    expect(fetchMock).toHaveBeenCalledWith('../state/log.json', { cache: 'no-store' });

    const actual = snapshotDom();
    expect(actual).toEqual(expected);
    expect(actual.total).toBe('03:00:00');
    expect(actual.barWidth).toBe('50%');
    expect(actual.custoTotal).toBe('US$ 3.75 in 2 sessions');
    expect(actual.usoRows.length).toBeGreaterThan(0);
    expect(actual.canarios.length).toBe(1);
    expect(actual.pedidos).toEqual(['SUP-1 (type A): adjust panel title — aplicado']);
    expect(actual.regras).toEqual(['R1 (dono): wait for green CI before merge']);
    expect(actual.log.length).toBe(2);
  });

  it('honors a valid relative ?state= query override and rejects unsafe values back to ../state', async () => {
    const fixture = makeFixture();

    for (const [search, expectedBase] of [
      ['?state=custom/state', 'custom/state'],
      ['?state=custom/state/', 'custom/state'],
      ['?state=./nested/state', './nested/state'],
      ['?state=../state', '../state'],
      ['?state=', '../state'],
      ['?state=https://evil.test/s', '../state'],
      ['?state=//evil.test/s', '../state'],
      ['?state=foo\\bar', '../state'],
      ['?state=/etc/passwd', '../state'],
      ['?state=../../etc', '../state'],
      ['?state=a/../../b', '../state'],
      ['?state=../', '../state'],
    ] as const) {
      const fetchMock = mockFetchForFixture(fixture);
      vi.stubGlobal('fetch', fetchMock);

      runStandalone(search);
      await flushPromises();

      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urls).toEqual([
        `${expectedBase}/queue.json`,
        `${expectedBase}/meta.json`,
        `${expectedBase}/log.json`,
      ]);
      expect(
        fetchMock.mock.calls.every((c) => (c[1] as RequestInit)?.cache === 'no-store'),
      ).toBe(true);
    }
  });

  it('displays a concise error in #mp-cur on HTTP error, network failure, malformed JSON, or non-array JSON without unhandled rejections', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      // 1) Non-200 HTTP response
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: false, status: 503, json: async () => [] }) as Response),
      );
      runStandalone();
      await flushPromises();
      expect(document.querySelector('#mp-cur')?.textContent).toMatch(/503/);

      // 2) Network rejection
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new Error('network down');
        }),
      );
      runStandalone();
      await flushPromises();
      expect(document.querySelector('#mp-cur')?.textContent).toMatch(/network down/);

      // 3) Malformed JSON payload (SyntaxError from res.json)
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            ({
              ok: true,
              status: 200,
              json: async () => {
                throw new SyntaxError('Unexpected token');
              },
            }) as unknown as Response,
        ),
      );
      runStandalone();
      await flushPromises();
      expect(document.querySelector('#mp-cur')?.textContent).toMatch(/Unexpected token/);

      // 4) Non-array JSON payload
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            ({ ok: true, status: 200, json: async () => ({ bad: true }) }) as Response,
        ),
      );
      runStandalone();
      await flushPromises();
      expect(document.querySelector('#mp-cur')?.textContent).toMatch(
        /array|invalid|failed/i,
      );

      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('never calls fetch when dash is provided (Claude Artifact / existing harness compatibility)', async () => {
    const fixture = makeFixture();
    const fetchMock = mockFetchForFixture(fixture);
    vi.stubGlobal('fetch', fetchMock);

    runWithDash(fixture);
    await flushPromises();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector('#mp-cur')?.textContent).toContain('Running #20 F2');
    expect(document.querySelector('#mp-custo-total')?.textContent).toBe(
      'US$ 3.75 in 2 sessions',
    );
  });
});

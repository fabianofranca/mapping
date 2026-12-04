// Pure functions of the discovery measurement (stage #3088, decisions 33 and 36): they read the recorder logs and the
// reviewer's answers and do no I/O, so `tests/tooling/discoveryBench.test.ts` runs them over built logs.
//
// The logs are the ones `../screen-bench/recorder.mjs` writes: one for the Mapping server and one for the design
// stand-in. `parseLog` and `toolCalls` are the screen benchmark's, used unchanged.
import { extractJson, parseLog, toolCalls } from '../screen-bench/metrics.mjs';

export { extractJson, parseLog, toolCalls };

/** The top score of a rubric criterion and of the `valid` part, and the diff that counts as "moved". */
export const MAX_POINTS = 2;
export const MOVED_AT = 3;
/** The consecutive validation rounds with the same problem at the same path that make a path "stuck". */
export const STUCK_ROUNDS = 3;
/** The model page of the format: reading it first is a metric (decision 33). */
export const MODEL_PAGE = 'mapping-docs://MODEL.md';

/** The hint codes and texts the measured server may put in a validation (decisions 4, 5 and 19). */
const HINT_CODES = [
  'component.unknownKeyUse',
  'component.unknownKeyUseEither',
  'component.expectedOneOfUse',
  'component.expectedLayoutFlowUse',
  'component.expectedSizeUse',
  'component.expectedSizingUse',
  'spec.tokenKeyDtcg',
];
const HINT_TEXTS = [
  '; this format uses',
  '; this format writes',
  'looks like a DTCG document',
];

// --------------------------------------------------------------------------------------------------
// The Mapping server's log.

/** The `uri` of every `resources/read` the client sent, in order. */
export function resourceReads(entries) {
  return entries.flatMap((entry) =>
    entry.dir === 'c2s' &&
    entry.msg?.method === 'resources/read' &&
    typeof entry.msg.params?.uri === 'string'
      ? [entry.msg.params.uri]
      : [],
  );
}

/** Whether the first resource read is the model page. */
export function modelPageFirst(reads) {
  return reads[0] === MODEL_PAGE;
}

const issueKey = (issue) =>
  [issue.file ?? '', issue.path ?? '', issue.code ?? issue.message ?? ''].join('\u0000');

/**
 * The `validate_library` calls of the log, each as `{ index, valid, errors, warnings }`. An answer that is not the
 * validation's own (an error result) counts as invalid with no listed issue.
 */
export function validationRounds(calls) {
  return calls
    .filter((c) => c.name === 'validate_library' && c.answered)
    .map((c, index) => {
      const data = c.data && typeof c.data === 'object' ? c.data : {};
      return {
        index,
        valid: data.valid === true,
        errors: Array.isArray(data.errors) ? data.errors : [],
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      };
    });
}

/**
 * The paths that kept the same problem (file, path and code) for `STUCK_ROUNDS` rounds in a row:
 * `[{ file, path, code, rounds }]` with the longest run of each.
 */
export function stuckPaths(rounds) {
  const runs = new Map();
  const found = new Map();
  for (const round of rounds) {
    const present = new Map(round.errors.map((e) => [issueKey(e), e]));
    for (const key of [...runs.keys()]) if (!present.has(key)) runs.delete(key);
    for (const [key, issue] of present) {
      const length = (runs.get(key) ?? 0) + 1;
      runs.set(key, length);
      if (length >= STUCK_ROUNDS && length > (found.get(key)?.rounds ?? 0))
        found.set(key, {
          file: issue.file ?? null,
          path: issue.path ?? null,
          code: issue.code ?? null,
          message: issue.message ?? null,
          rounds: length,
        });
    }
  }
  return [...found.values()];
}

function issuesOf(call) {
  const data = call.data && typeof call.data === 'object' ? call.data : {};
  return [
    ...(Array.isArray(data.errors) ? data.errors : []),
    ...(Array.isArray(data.warnings) ? data.warnings : []),
  ];
}

/** The hints the server put in its answers: per code and per text, in how many answers (calls) one appeared. */
export function hintsReceived(calls) {
  const counts = {};
  for (const call of calls) {
    const seen = new Set();
    for (const issue of issuesOf(call)) {
      const text = String(issue.message ?? '');
      if (HINT_CODES.includes(issue.code)) seen.add(issue.code);
      for (const hint of HINT_TEXTS) if (text.includes(hint)) seen.add(hint);
    }
    for (const key of seen) counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** The tool errors by code: an `{ error: { code } }` body, or the `code` of each issue of a failed validation. */
export function errorsByCode(calls) {
  const counts = {};
  const bump = (code) => (counts[code] = (counts[code] ?? 0) + 1);
  for (const call of calls) {
    if (!call.isError) continue;
    const data = call.data && typeof call.data === 'object' ? call.data : {};
    if (typeof data.error?.code === 'string') bump(data.error.code);
    else if (Array.isArray(data.errors) && data.errors.length > 0)
      for (const issue of data.errors) bump(String(issue.code ?? 'unknown'));
    else bump('unknown');
  }
  return counts;
}

/**
 * The process metrics of decision 33 ("where it got stuck"): reported, not scored. `mapping` and `design` are the
 * tool calls of the two logs; `reads` the resources read.
 */
export function processMetrics({
  mapping,
  design,
  reads,
  costUsd = null,
  durationMs = null,
}) {
  const rounds = validationRounds(mapping);
  return {
    mappingCalls: mapping.length,
    designCalls: design.length,
    resources: reads,
    modelPageFirst: modelPageFirst(reads),
    validationRounds: rounds.length,
    stuckPaths: stuckPaths(rounds),
    hints: hintsReceived(mapping),
    errorsByCode: errorsByCode(mapping),
    planTokensImportUsed: mapping.some((c) => c.name === 'plan_tokens_import'),
    durationMs,
    costUsd,
  };
}

// --------------------------------------------------------------------------------------------------
// The grade (decision 33).

/** 2: valid with no warning; 1: valid with warnings; 0: invalid or missing (`null`). */
export function validScore(validation) {
  if (!validation || validation.valid !== true) return 0;
  return (validation.warnings ?? []).length === 0 ? 2 : 1;
}

/** The ids of the criteria the reviewer scores. */
export const reviewedCriteria = (rubric) => rubric.criteria.map((c) => c.id);

/** Validates the reviewer's answer: every criterion an integer from 0 to 2 with a non-empty reason. */
export function parseReview(text, rubric) {
  const errors = [];
  const scores = {};
  const reasons = {};
  const json = extractJson(text);
  if (!json || typeof json.scores !== 'object' || json.scores === null)
    return { ok: false, scores, reasons, errors: ['the answer has no `scores` object'] };
  for (const id of reviewedCriteria(rubric)) {
    const entry = json.scores[id];
    if (!entry || typeof entry !== 'object') {
      errors.push(`missing criterion ${id}`);
      continue;
    }
    if (!Number.isInteger(entry.score) || entry.score < 0 || entry.score > MAX_POINTS) {
      errors.push(`criterion ${id}: score must be an integer from 0 to ${MAX_POINTS}`);
      continue;
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      errors.push(`criterion ${id}: reason must be a non-empty string`);
      continue;
    }
    scores[id] = entry.score;
    reasons[id] = entry.reason.trim();
  }
  return { ok: errors.length === 0, scores, reasons, errors };
}

/** A case's grade: the `valid` score, the fidelity per criterion and the sums. */
export function caseGrade({ valid, fidelity }, rubric) {
  const ids = reviewedCriteria(rubric);
  const per = Object.fromEntries(ids.map((id) => [id, fidelity?.[id] ?? 0]));
  const fidelityScore = ids.reduce((sum, id) => sum + per[id], 0);
  return {
    valid: { score: valid, max: MAX_POINTS },
    fidelity: { scores: per, score: fidelityScore, max: ids.length * MAX_POINTS },
    total: { score: valid + fidelityScore, max: MAX_POINTS + ids.length * MAX_POINTS },
  };
}

/** The parts summed over the cases: `{ valid, fidelity, criteria: { id }, total }`, each `{ score, max }`. */
export function totals(rows, rubric) {
  const ids = reviewedCriteria(rubric);
  const criteria = Object.fromEntries(
    ids.map((id) => [
      id,
      {
        score: rows.reduce((sum, r) => sum + (r.fidelity?.[id] ?? 0), 0),
        max: rows.length * MAX_POINTS,
      },
    ]),
  );
  const valid = {
    score: rows.reduce((sum, r) => sum + r.valid, 0),
    max: rows.length * MAX_POINTS,
  };
  const fidelity = {
    score: ids.reduce((sum, id) => sum + criteria[id].score, 0),
    max: ids.length * rows.length * MAX_POINTS,
  };
  return {
    valid,
    fidelity,
    criteria,
    total: { score: valid.score + fidelity.score, max: valid.max + fidelity.max },
  };
}

// --------------------------------------------------------------------------------------------------
// compare and the tables.

/** The parts of a `totals` as rows: `valid`, each criterion, `fidelity` and `total`. */
function partsOf(t) {
  return [
    ['valid', t.valid],
    ...Object.entries(t.criteria),
    ['fidelity', t.fidelity],
    ['total', t.total],
  ];
}

/** The difference of two results, part by part: `moved` is a gain of `MOVED_AT` or more, `dropped` any loss. */
export function compare(a, b) {
  const before = new Map(partsOf(a.totals));
  const rows = partsOf(b.totals).flatMap(([part, now]) => {
    const was = before.get(part);
    if (!was) return [];
    const diff = now.score - was.score;
    const summary = part === 'fidelity' || part === 'total';
    return [
      {
        part,
        before: was.score,
        after: now.score,
        max: now.max,
        diff,
        moved: !summary && diff >= MOVED_AT,
        dropped: !summary && diff < 0,
      },
    ];
  });
  return {
    rows,
    moved: rows.filter((r) => r.moved),
    dropped: rows.filter((r) => r.dropped),
    process: processDiff(a, b),
  };
}

/** The process metrics of two results side by side, per case: rounds, calls, time and cost. */
function processDiff(a, b) {
  const byCase = new Map((a.cases ?? []).map((c) => [c.case, c]));
  return (b.cases ?? []).flatMap((now) => {
    const was = byCase.get(now.case);
    if (!was) return [];
    const pick = (c) => ({
      rounds: c.process?.validationRounds ?? null,
      stuck: (c.process?.stuckPaths ?? []).length,
      durationMs: c.process?.durationMs ?? null,
      costUsd: c.process?.costUsd ?? null,
    });
    return [{ case: now.case, before: pick(was), after: pick(now) }];
  });
}

const cell = (s) => (s && s.max > 0 ? `${s.score}/${s.max}` : '—');

/** The Markdown table of a result: the parts per case and the sums. */
export function renderTable(result, rubric) {
  const names = new Map(rubric.criteria.map((c) => [c.id, c.name ?? c.id]));
  const ids = reviewedCriteria(rubric);
  const header = [
    'Case',
    'Outcome',
    'Valid',
    ...ids.map((id) => names.get(id)),
    'Fidelity',
  ];
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ];
  for (const c of result.cases)
    lines.push(
      `| ${c.case} | ${c.outcome} | ${cell(c.valid)} | ${ids
        .map((id) => `${c.fidelity.scores[id]}/${MAX_POINTS}`)
        .join(' | ')} | ${cell({ score: c.fidelity.score, max: c.fidelity.max })} |`,
    );
  const t = result.totals;
  lines.push(
    `| **Total** | | **${cell(t.valid)}** | ${ids.map((id) => `**${cell(t.criteria[id])}**`).join(' | ')} | **${cell(t.fidelity)}** |`,
  );
  const parts = [
    '',
    '| Part | Score |',
    '| --- | --- |',
    `| Valid | ${cell(t.valid)} |`,
    `| Fidelity | ${cell(t.fidelity)} |`,
    `| **Total** | **${cell(t.total)}** |`,
  ];
  const stuck = result.cases.flatMap((c) =>
    (c.process?.stuckPaths ?? []).map(
      (s) =>
        `- ${c.case}: ${s.file ?? '?'} ${s.path ?? ''} ${s.code ?? s.message ?? ''} (${s.rounds} rounds)`,
    ),
  );
  const where = ['', `Stuck paths: ${stuck.length === 0 ? 'none' : ''}`, ...stuck];
  return [...lines, ...parts, ...where].join('\n');
}

/** The Markdown of a comparison: the parts side by side, the flags and the process metrics. */
export function renderComparison(comparison) {
  const lines = ['| Part | Before | After | Difference |', '| --- | --- | --- | --- |'];
  for (const r of comparison.rows) {
    const sign = r.diff > 0 ? '+' : '';
    const marks = `${r.moved ? ' moved' : ''}${r.dropped ? ' dropped' : ''}`;
    lines.push(
      `| ${r.part} | ${r.before} | ${r.after}/${r.max} | ${sign}${r.diff}${marks} |`,
    );
  }
  const list = (rows) => (rows.length ? rows.map((r) => r.part).join(', ') : 'none');
  lines.push('', `Moved (+${MOVED_AT} or more): ${list(comparison.moved)}`);
  lines.push(`Dropped: ${list(comparison.dropped)}`);
  if (comparison.process.length > 0) {
    lines.push(
      '',
      '| Case | Rounds | Stuck paths | Minutes | Cost (USD) |',
      '| --- | --- | --- | --- | --- |',
    );
    const pair = (x, y, fmt = (v) => String(v ?? '—')) => `${fmt(x)} → ${fmt(y)}`;
    const minutes = (ms) => (ms === null ? '—' : (ms / 60000).toFixed(1));
    const usd = (v) => (v === null ? '—' : v.toFixed(2));
    for (const p of comparison.process)
      lines.push(
        `| ${p.case} | ${pair(p.before.rounds, p.after.rounds)} | ${pair(p.before.stuck, p.after.stuck)} | ${pair(p.before.durationMs, p.after.durationMs, minutes)} | ${pair(p.before.costUsd, p.after.costUsd, usd)} |`,
      );
  }
  return lines.join('\n');
}

// Pure functions of the screen-quality benchmark (stage #3584, decisions 22 to 24): they read a recorder log
// and score files and do no I/O, so `tests/tooling/screenBench.test.ts` runs them over recorded logs.
//
// The log is the one `recorder.mjs` writes (JSON lines `{ t, dir: 'c2s' | 's2c', msg | raw }`). A log may hold
// several server sessions one after the other (the client restarted); a request is matched with the
// response of the same server session, so ids that restart at each `initialize` do not mix.

/** The rubric's top score and the owner's threshold for "this criterion moved" (decision 7: 3 points). */
export const MAX_POINTS = 2;
export const MOVED_AT = 3;
/** The share of wrongly picked components above which the roadmap revisits image similarity search. */
export const WRONG_COMPONENT_FLAG = 0.2;

const LIBRARY_READS = new Set([
  'list_components',
  'get_component',
  'get_library_document',
  'get_specialization',
]);
const DRAWS = new Set(['render_container', 'render_marking']);

/** Parses the text of a recorder log; a line that is not JSON is skipped. */
export function parseLog(text) {
  const entries = [];
  for (const line of String(text).split('\n')) {
    if (line.trim() === '') continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // a half-written last line (the process was killed): ignored
    }
  }
  return entries;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function resultText(result) {
  const parts = Array.isArray(result?.content) ? result.content : [];
  return parts
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n');
}

/** A tool that answered with a protocol error, `isError`, an `{ error }` body or an invalid plan. */
function failed(response, data) {
  if (response?.error) return true;
  if (response?.result?.isError === true) return true;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    if (data.error !== undefined) return true;
    if (data.valid === false) return true;
  }
  return false;
}

/**
 * The `tools/call` requests of the log, in order, each with its response:
 * `{ index, id, name, args, startMs, endMs, answered, isError, text, data }`.
 */
export function toolCalls(entries) {
  const calls = [];
  let open = new Map();
  entries.forEach((entry, position) => {
    const msg = entry.msg;
    if (!msg || typeof msg !== 'object') return;
    const at = Date.parse(entry.t);
    if (entry.dir === 'c2s' && msg.method === 'initialize') open = new Map();
    if (entry.dir === 'c2s' && msg.method === 'tools/call') {
      const call = {
        index: calls.length,
        position,
        id: msg.id,
        name: msg.params?.name ?? '',
        args: msg.params?.arguments ?? {},
        startMs: at,
        endMs: at,
        answered: false,
        isError: false,
        text: '',
        data: null,
      };
      calls.push(call);
      if (msg.id !== undefined) open.set(msg.id, call);
    } else if (
      entry.dir === 's2c' &&
      msg.method === undefined &&
      msg.id !== undefined &&
      open.has(msg.id)
    ) {
      const call = open.get(msg.id);
      open.delete(msg.id);
      call.answered = true;
      call.endMs = at;
      call.text = msg.error ? String(msg.error.message ?? '') : resultText(msg.result);
      call.data = parseJson(call.text);
      call.isError = failed(msg, call.data);
    }
  });
  return calls;
}

/** The plan issues a propose/plan result lists: `[{ annotation, code, ... }]` from `issues.new`. */
function planIssues(data) {
  const out = [];
  for (const group of Array.isArray(data?.issues?.new) ? data.issues.new : []) {
    for (const issue of Array.isArray(group?.issues) ? group.issues : [])
      out.push({ annotation: group.annotation ?? null, ...issue });
  }
  return out;
}

/** The warnings a propose/revise result carries: `warnings` and the new notices. */
function planWarnings(data) {
  return [
    ...(Array.isArray(data?.warnings) ? data.warnings : []),
    ...(Array.isArray(data?.notices?.new) ? data.notices.new : []),
  ];
}

/**
 * The last successful `propose_changes`: the title, the description, the operations (inline, or the
 * `operationsFile` path that the caller reads), the proposal reference and its own plan (`issues` and
 * `warnings`). `null` without one. A successful `revise_proposal` that came after it (not a dry run) corrects the
 * same proposal: its operations are appended (`revisions` counts them; `drop` is not replayed) and its plan, when it
 * carries one, replaces the first one, because the drawings show the revised proposal.
 */
export function lastProposal(calls) {
  for (let i = calls.length - 1; i >= 0; i--) {
    const call = calls[i];
    if (call.name !== 'propose_changes' || !call.answered || call.isError) continue;
    const data = call.data ?? {};
    const revisions = calls
      .slice(i + 1)
      .filter(
        (c) => c.name === 'revise_proposal' && c.answered && !c.isError && !c.args.dryRun,
      );
    const revised = revisions.at(-1)?.data ?? null;
    const planned = revised?.issues ? revised : data;
    const revisedOperations = revisions.flatMap((c) =>
      Array.isArray(c.args.operations) ? c.args.operations : [],
    );
    const operations = Array.isArray(call.args.operations)
      ? [...call.args.operations, ...revisedOperations]
      : null;
    return {
      callIndex: call.index,
      title: call.args.title ?? null,
      description: call.args.description ?? null,
      operations,
      revisionOperations: revisedOperations,
      revisionFiles: revisions
        .map((c) => c.args.operationsFile)
        .filter((f) => typeof f === 'string'),
      operationsFile:
        typeof call.args.operationsFile === 'string' ? call.args.operationsFile : null,
      ref: data.proposal?.ref ?? null,
      project: call.args.project ?? null,
      containers: containersOf(data),
      containerCount: containerCount(data),
      unlistedContainers: Math.max(0, containerCount(data) - containersOf(data).length),
      issues: planIssues(planned),
      warnings: planWarnings(planned),
      revisions: revisions.length,
    };
  }
  return null;
}

/**
 * The containers a proposal creates, each with its alias and final reference. The full answer lists them in `created`;
 * the compact one (stage #4002, B2) has no `created`, and the containers the batch aliased come from `aliases`.
 */
function containersOf(data) {
  if (Array.isArray(data.created)) {
    return data.created
      .filter((c) => c?.kind === 'container' && typeof c.ref === 'string')
      .map((c) => ({ alias: c.alias ?? null, ref: c.ref }));
  }
  return Object.entries(data.aliases ?? {})
    .filter(([, c]) => typeof c?.ref === 'string' && /\/i\/[0-9a-f]+$/.test(c.ref))
    .map(([alias, c]) => ({ alias, ref: c.ref }));
}

/** How many containers the proposal creates: `created` when the answer has it, else the counts of `changes`. */
function containerCount(data) {
  if (Array.isArray(data.created)) return containersOf(data).length;
  const created = data.changes?.containers?.created;
  return typeof created === 'number' ? created : containersOf(data).length;
}

/**
 * `proposed` when a `propose_changes` succeeded (also when the limit hit afterwards), else `timeout` or
 * `builder-error` as the runner saw it, else `no-proposal`.
 */
export function outcome(calls, { timedOut = false, builderError = false } = {}) {
  if (lastProposal(calls)) return 'proposed';
  if (timedOut) return 'timeout';
  if (builderError) return 'builder-error';
  return 'no-proposal';
}

/**
 * The process metrics of decision 23. They are reported, not scored: planned and drew before proposing, rounds
 * (`plan_changes` calls), library reads, tool errors, proposals, duration and cost (the client's, when it reports).
 */
export function processMetrics(calls, { costUsd = null, durationMs = null } = {}) {
  const proposal = lastProposal(calls);
  const firstProposeAt = calls.findIndex(
    (c) => c.name === 'propose_changes' && c.answered && !c.isError,
  );
  const before = firstProposeAt < 0 ? calls : calls.slice(0, firstProposeAt);
  const started = calls.length ? calls[0].startMs : 0;
  const ended = calls.length ? Math.max(...calls.map((c) => c.endMs)) : 0;
  return {
    toolCalls: calls.length,
    plannedBeforeProposing: before.some((c) => c.name === 'plan_changes'),
    drewBeforeProposing: before.some((c) => DRAWS.has(c.name)),
    rounds: calls.filter((c) => c.name === 'plan_changes').length,
    libraryReads: calls.filter((c) => LIBRARY_READS.has(c.name)).length,
    toolErrors: calls.filter((c) => c.isError).length,
    proposals: calls.filter(
      (c) => c.name === 'propose_changes' && c.answered && !c.isError,
    ).length,
    proposed: proposal !== null,
    durationMs: durationMs ?? Math.max(0, ended - started),
    costUsd,
  };
}

/** How many `component-overflow` items a proposal's own plan carries. */
export function overflowCount(proposal) {
  if (!proposal) return null;
  const inWarnings = proposal.warnings.filter(
    (w) =>
      w?.code === 'component-overflow' ||
      w?.issues?.some?.((i) => i?.code === 'component-overflow'),
  ).length;
  return (
    proposal.issues.filter((i) => i.code === 'component-overflow').length + inWarnings
  );
}

/** The `overflow` criterion, computed from the log: 2 none, 1 exactly one, 0 more or no proposal. */
export function overflowScore(proposal) {
  const count = overflowCount(proposal);
  if (count === null) return 0;
  return count === 0 ? 2 : count === 1 ? 1 : 0;
}

/** The types of the nodes below the root of an intent tree, plus the root's when `roots` is set. */
function treeTypes(node, roots, out) {
  if (typeof node?.type === 'string' && roots) out.push(node.type);
  for (const child of Array.isArray(node?.children) ? node.children : [])
    treeTypes(child, true, out);
}

/** The types of the markings a batch creates (a `create_marking` or the nodes of a `create_tree`), as `[type, ...]` (roots, the markings with no `inside`, and a tree's root, are left out). */
export function typesOf(operations, { roots = false } = {}) {
  const out = [];
  for (const op of Array.isArray(operations) ? operations : []) {
    if (op?.op === 'create_tree') {
      treeTypes(op.tree, roots, out);
      continue;
    }
    if (op?.op !== 'create_marking') continue;
    const type = op.annotation?.type;
    if (typeof type !== 'string') continue;
    if (!roots && op.inside === undefined) continue;
    out.push(type);
  }
  return out;
}

function multiset(types) {
  const counts = new Map();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
}

/**
 * Regions of the answer key that the build has no matching type for: the multiset of types the build used against
 * the key's. `{ regions, wrong, share }`; `share` is `null` for an empty key.
 */
export function wrongComponents(builtTypes, keyTypes) {
  const built = multiset(builtTypes);
  let matched = 0;
  for (const [type, count] of multiset(keyTypes))
    matched += Math.min(count, built.get(type) ?? 0);
  const regions = keyTypes.length;
  return {
    regions,
    wrong: regions - matched,
    share: regions === 0 ? null : (regions - matched) / regions,
  };
}

/**
 * The share per library over the references drawn in that library: `items` is
 * `[{ library, built: [type], key: [type] }]`. Above 20% a library is flagged.
 */
export function wrongComponentShare(items) {
  const byLibrary = {};
  for (const item of items) {
    const one = wrongComponents(item.built, item.key);
    const total = (byLibrary[item.library] ??= { regions: 0, wrong: 0 });
    total.regions += one.regions;
    total.wrong += one.wrong;
  }
  for (const total of Object.values(byLibrary)) {
    total.share = total.regions === 0 ? null : total.wrong / total.regions;
    total.flagged = total.share !== null && total.share > WRONG_COMPONENT_FLAG;
  }
  return byLibrary;
}

/** The ids of the criteria the reviewer scores (every one but `overflow`), the `states` only when the case expects states. */
export function reviewedCriteria(rubric, expectedStates) {
  return rubric.criteria
    .map((c) => c.id)
    .filter((id) => id !== 'overflow' && (id !== 'states' || expectedStates.length > 0));
}

/** Extracts the reviewer's JSON object from its text (it may come inside a code fence or after a sentence). */
export function extractJson(text) {
  const raw = String(text);
  const direct = parseJson(raw.trim());
  if (direct && typeof direct === 'object') return direct;
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(raw);
  if (fence) {
    const inside = parseJson(fence[1].trim());
    if (inside && typeof inside === 'object') return inside;
  }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const slice = parseJson(raw.slice(start, end + 1));
    if (slice && typeof slice === 'object') return slice;
  }
  return null;
}

/**
 * Validates a reviewer answer: `{ "scores": { "<criterion>": { "score": 0|1|2, "reason": "<one line>" } } }` for
 * every reviewed criterion. Returns `{ ok, scores, reasons, errors }`; `scores` holds only valid entries.
 */
export function parseReview(text, rubric, expectedStates) {
  const errors = [];
  const json = extractJson(text);
  const scores = {};
  const reasons = {};
  if (
    !json ||
    typeof json !== 'object' ||
    typeof json.scores !== 'object' ||
    json.scores === null
  ) {
    return { ok: false, scores, reasons, errors: ['the answer has no `scores` object'] };
  }
  for (const id of reviewedCriteria(rubric, expectedStates)) {
    const entry = json.scores[id];
    if (!entry || typeof entry !== 'object') {
      errors.push(`missing criterion ${id}`);
      continue;
    }
    const value = entry.score;
    if (!Number.isInteger(value) || value < 0 || value > MAX_POINTS) {
      errors.push(`criterion ${id}: score must be an integer from 0 to ${MAX_POINTS}`);
      continue;
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      errors.push(`criterion ${id}: reason must be a non-empty string`);
      continue;
    }
    scores[id] = value;
    reasons[id] = entry.reason.trim();
  }
  return { ok: errors.length === 0, scores, reasons, errors };
}

/**
 * The nine scores of a pair: the reviewer's eight and the log's `overflow`. A pair with no proposal scores 0 in
 * every criterion; `states` is `null` (not scored) when the case expects none.
 */
export function pairScores({ review, proposal, expectedStates, rubric }) {
  const out = {};
  for (const { id } of rubric.criteria) {
    if (id === 'states' && expectedStates.length === 0) out[id] = null;
    else if (id === 'overflow') out[id] = overflowScore(proposal);
    else out[id] = proposal && review ? (review[id] ?? 0) : 0;
  }
  return out;
}

/**
 * The totals per library and criterion with their maximums. `pairs` is `[{ case, library, scores }]` (a `null`
 * score, a `states` of a case that expects none, leaves out the point and the maximum).
 */
export function totals(pairs, rubric) {
  const libraries = {};
  for (const pair of pairs) {
    const lib = (libraries[pair.library] ??= {
      criteria: {},
      total: { score: 0, max: 0 },
    });
    for (const { id } of rubric.criteria) {
      const value = pair.scores[id];
      const slot = (lib.criteria[id] ??= { score: 0, max: 0 });
      if (value === null || value === undefined) continue;
      slot.score += value;
      slot.max += MAX_POINTS;
      lib.total.score += value;
      lib.total.max += MAX_POINTS;
    }
  }
  return libraries;
}

/** Sums the counts `audit_container` gave for several containers (`null` entries are failed calls); null with none. */
export function designTotals(counts) {
  const given = counts.filter((c) => c && typeof c === 'object');
  if (given.length === 0) return null;
  const total = { must: 0, should: 0, checks: {} };
  for (const c of given) {
    total.must += c.must ?? 0;
    total.should += c.should ?? 0;
    for (const [check, n] of Object.entries(c.checks ?? {}))
      total.checks[check] = (total.checks[check] ?? 0) + n;
  }
  return total;
}

/** Per library, the audit counts of its cases (`rows`: `{ library, design }`); a pair with no audit is left out. */
export function designPerLibrary(rows) {
  const libraries = {};
  for (const { library, design } of rows) {
    if (!design) continue;
    const slot = (libraries[library] ??= { must: 0, should: 0, checks: {}, pairs: 0 });
    slot.must += design.must;
    slot.should += design.should;
    slot.pairs += 1;
    for (const [check, n] of Object.entries(design.checks ?? {}))
      slot.checks[check] = (slot.checks[check] ?? 0) + n;
  }
  return libraries;
}

/** The Markdown table of the audit counts per library (`—` for a library with no audit). */
export function renderDesign(design, libs) {
  const lines = ['| Library | must | should | pairs |', '| --- | --- | --- | --- |'];
  for (const l of libs) {
    const d = design?.[l];
    lines.push(
      d ? `| ${l} | ${d.must} | ${d.should} | ${d.pairs} |` : `| ${l} | — | — | — |`,
    );
  }
  return lines.join('\n');
}

/**
 * Compares two result files (`totals` per library): per library and criterion the difference, with the three flags
 * of decision 24: `moved` (up by 3 points or more), `uneven` (moved on one library and not on the other: the change
 * depends on metadata or names) and `dropped` (down by any amount).
 */
export function compare(a, b) {
  const rows = [];
  const libs = Object.keys(b.libraries ?? {}).filter((l) => a.libraries?.[l]);
  const criteria = new Set();
  for (const l of libs)
    for (const id of Object.keys(b.libraries[l].criteria)) criteria.add(id);
  for (const l of libs) {
    for (const id of [...criteria, 'total']) {
      const before = id === 'total' ? a.libraries[l].total : a.libraries[l].criteria[id];
      const after = id === 'total' ? b.libraries[l].total : b.libraries[l].criteria[id];
      if (!before || !after) continue;
      const diff = after.score - before.score;
      rows.push({
        library: l,
        criterion: id,
        before: before.score,
        after: after.score,
        max: after.max,
        diff,
        moved: id !== 'total' && diff >= MOVED_AT,
        dropped: id !== 'total' && diff < 0,
      });
    }
  }
  for (const row of rows) {
    if (row.criterion === 'total') continue;
    const others = rows.filter(
      (r) =>
        r.criterion === row.criterion &&
        r.library !== row.library &&
        r.criterion !== 'total',
    );
    row.uneven = row.moved && others.length > 0 && others.some((o) => !o.moved);
  }
  const design = libs.map((library) => ({
    library,
    before: a.design?.[library] ?? null,
    after: b.design?.[library] ?? null,
  }));
  return {
    libraries: libs,
    design,
    rows,
    moved: rows.filter((r) => r.moved),
    uneven: rows.filter((r) => r.uneven),
    dropped: rows.filter((r) => r.dropped),
  };
}

/** The Markdown table of a result: a row per criterion, a column per library. */
export function renderTable(result, rubric) {
  const libs = Object.keys(result.libraries);
  const header = `| Criterion | ${libs.join(' | ')} |`;
  const rule = `| --- | ${libs.map(() => '---').join(' | ')} |`;
  const names = new Map(rubric.criteria.map((c) => [c.id, c.name ?? c.id]));
  const rows = rubric.criteria.map(({ id }) => {
    const cells = libs.map((l) => {
      const s = result.libraries[l].criteria[id];
      return s && s.max > 0 ? `${s.score}/${s.max}` : '—';
    });
    return `| ${names.get(id)} | ${cells.join(' | ')} |`;
  });
  const total = libs.map(
    (l) => `**${result.libraries[l].total.score}/${result.libraries[l].total.max}**`,
  );
  return [header, rule, ...rows, `| **Total** | ${total.join(' | ')} |`].join('\n');
}

/** The Markdown of a comparison: the table of differences and the three flags. */
export function renderComparison(comparison) {
  const libs = comparison.libraries;
  const ids = [...new Set(comparison.rows.map((r) => r.criterion))];
  const lines = [
    `| Criterion | ${libs.join(' | ')} |`,
    `| --- | ${libs.map(() => '---').join(' | ')} |`,
  ];
  for (const id of ids) {
    const cells = libs.map((l) => {
      const r = comparison.rows.find((x) => x.library === l && x.criterion === id);
      if (!r) return '—';
      const sign = r.diff > 0 ? '+' : '';
      const marks = `${r.moved ? ' moved' : ''}${r.uneven ? ' uneven' : ''}${r.dropped ? ' dropped' : ''}`;
      return `${r.before}→${r.after} (${sign}${r.diff})${marks}`;
    });
    lines.push(`| ${id} | ${cells.join(' | ')} |`);
  }
  const list = (rows) =>
    rows.length ? rows.map((r) => `${r.library}/${r.criterion}`).join(', ') : 'none';
  lines.push('', `Moved (+${MOVED_AT} or more): ${list(comparison.moved)}`);
  lines.push(
    `Uneven (moved on one library, not on the other): ${list(comparison.uneven)}`,
  );
  lines.push(`Dropped: ${list(comparison.dropped)}`);
  if (comparison.design?.length) {
    const cell = (d) => (d ? `must ${d.must}, should ${d.should}` : '—');
    lines.push(
      '',
      'Design audit (findings summed over the proposals)',
      '',
      '| Library | before | after |',
      '| --- | --- | --- |',
      ...comparison.design.map(
        (r) => `| ${r.library} | ${cell(r.before)} | ${cell(r.after)} |`,
      ),
    );
  }
  return lines.join('\n');
}

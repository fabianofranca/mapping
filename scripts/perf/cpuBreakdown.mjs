// Breakdown of a V8 `.cpuprofile` (stage #4508, SC1), used by `npm run perf:batch`.
//   breakdown(profile, names): per function name, its inclusive ms (each sample counted once per name, even
//   when the function is on the stack several times) and its share of the profile's total.
//   topSelf(profile, k): the k largest self times, by function name.
// esbuild's numeric suffix (`run2`) is stripped, so a bundled name matches the source name.

/** The names `npm run perf:batch` reports (decision 5 of stage #4508). */
export const BREAKDOWN_NAMES = [
  'run',
  'creationParents',
  'settleFrom',
  'natureChanges',
  'deriveMaterialized',
  'componentPlacement',
  'wantedSize',
  'levelObstacles',
  'fitComponentSize',
  'projectIndex',
  'idInUse',
  'setBatchValues',
  'layOutPending',
  'batchReport',
  '(garbage collector)',
];

/** A function name without esbuild's numeric suffix (`run2` -> `run`); `(garbage collector)` stays. */
export function baseName(name) {
  return name.replace(/(?<=[A-Za-z_$])\d+$/, '');
}

/** Self time in ms per node id, from `samples` and `timeDeltas` (microseconds; the delta is the time before a sample). */
function sampleTimes(profile) {
  const { samples = [], timeDeltas = [] } = profile;
  const times = [];
  for (let i = 0; i < samples.length; i++) {
    // The interval a sample stands for is the delta to the next one (the last one reuses its own delta).
    const delta = timeDeltas[i + 1] ?? timeDeltas[i] ?? 0;
    times.push({ id: samples[i], ms: delta / 1000 });
  }
  return times;
}

/** node id -> { name, parent id | null }. */
function nodeTable(profile) {
  const table = new Map();
  for (const node of profile.nodes) {
    table.set(node.id, {
      name: baseName(node.callFrame.functionName || '(anonymous)'),
      parent: null,
    });
  }
  for (const node of profile.nodes)
    for (const child of node.children ?? []) table.get(child).parent = node.id;
  return table;
}

/** Total ms of the profile (the sum of the samples' intervals). */
export function totalMs(profile) {
  return sampleTimes(profile).reduce((sum, s) => sum + s.ms, 0);
}

/** Inclusive ms and share (0 to 1) of each wanted name: `{ name, ms, share }[]`, in the order of `names`. */
export function breakdown(profile, names) {
  const table = nodeTable(profile);
  const wanted = new Set(names);
  const ms = new Map(names.map((n) => [n, 0]));
  let total = 0;
  for (const { id, ms: time } of sampleTimes(profile)) {
    total += time;
    const seen = new Set();
    for (let at = id; at !== null && at !== undefined; at = table.get(at)?.parent) {
      const name = table.get(at)?.name;
      if (name && wanted.has(name) && !seen.has(name)) {
        seen.add(name);
        ms.set(name, ms.get(name) + time);
      }
    }
  }
  return names.map((name) => ({
    name,
    ms: ms.get(name),
    share: total > 0 ? ms.get(name) / total : 0,
  }));
}

/** The k largest self times by function name: `{ name, ms, share }[]`, largest first. */
export function topSelf(profile, k) {
  const table = nodeTable(profile);
  const self = new Map();
  let total = 0;
  for (const { id, ms } of sampleTimes(profile)) {
    total += ms;
    const name = table.get(id)?.name ?? '(unknown)';
    self.set(name, (self.get(name) ?? 0) + ms);
  }
  return [...self]
    .map(([name, ms]) => ({ name, ms, share: total > 0 ? ms / total : 0 }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, k);
}

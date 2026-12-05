import {
  DESIGN_CHECKS,
  type DesignFinding,
  type DesignSkip,
} from '../src/model/design/audit';
import type { DrawingModeMap } from '../src/model';
import type { Refs } from './items';

// The JSON of `audit_container` (stage #3587, DA5, decision 18): a finding, a skip, the counts and the answer. The
// model's values go through as the checks rounded them (one decimal; the contrast ratio keeps two, so a ratio under its
// minimum never shows as the minimum). Pure over the model's audit, no I/O.

type Json = Record<string, unknown>;

/** What a finding names its markings by in a preview: the alias the batch gave and whether the batch creates it. */
export interface MarkingNames {
  /** The marking ids the previewed batch or proposal creates. */
  readonly created: ReadonlySet<string>;
  /** The `$alias` of a created marking, by id. */
  readonly alias: ReadonlyMap<string, string>;
}

/** `{ ref, name }` of a marking, plus `alias` and `provisional` in a preview. */
function markingView(refs: Refs, names: MarkingNames | undefined, id: string): Json {
  const alias = names?.alias.get(id);
  return {
    ref: refs.ref('m', id),
    name: refs.markingName(id),
    ...(alias === undefined ? {} : { alias }),
    ...(names?.created.has(id) === true ? { provisional: true } : {}),
  };
}

/** A mode of a finding as a map over every declared axis (the check's `{}` is the container's effective mode). */
const fullMode = (
  base: Readonly<Record<string, string>>,
  mode: DrawingModeMap,
): Json => ({
  ...base,
  ...mode,
});

/** One finding as the tool shows it. `effective` completes the modes a finding lists. */
export function findingView(
  refs: Refs,
  names: MarkingNames | undefined,
  effective: Readonly<Record<string, string>>,
  f: DesignFinding,
): Json {
  return {
    check: f.check,
    rule: f.rule,
    severity: f.severity,
    markings: f.markings.map((id) => markingView(refs, names, id)),
    ...(f.annotation === undefined ? {} : { annotation: refs.ref('a', f.annotation) }),
    measured: f.measured,
    expected: f.expected,
    ...(f.basis === undefined ? {} : { basis: f.basis }),
    ...(f.changed === undefined ? {} : { changed: f.changed }),
    ...(f.drawingModes === undefined
      ? {}
      : { drawingModes: f.drawingModes.map((m) => fullMode(effective, m)) }),
    ...(f.origin === undefined ? {} : { origin: f.origin }),
    message: f.message,
    hint: f.hint,
  };
}

/** One skip as the tool shows it (the model's shape: the reason code, and the library's own reason apart). */
export function skipView(s: DesignSkip): Json {
  return {
    check: s.check,
    rule: s.rule,
    reason: s.reason,
    ...(s.inputs === undefined ? {} : { inputs: s.inputs }),
    ...(s.spec === undefined ? {} : { spec: s.spec }),
    ...(s.libraryReason === undefined ? {} : { libraryReason: s.libraryReason }),
    ...(s.count === undefined ? {} : { count: s.count }),
    message: s.message,
  };
}

/** `counts`: the findings by severity and by check (in the order of the checks), over every finding. */
export function countsView(findings: readonly DesignFinding[]): Json {
  const byCheck = new Map<string, number>();
  for (const f of findings) byCheck.set(f.check, (byCheck.get(f.check) ?? 0) + 1);
  const checks: Record<string, number> = {};
  for (const { code } of DESIGN_CHECKS) {
    const n = byCheck.get(code);
    if (n !== undefined) checks[code] = n;
  }
  return {
    must: findings.filter((f) => f.severity === 'must').length,
    should: findings.filter((f) => f.severity === 'should').length,
    checks,
  };
}

import type { ComponentDrawings } from '../../componentDrawings';
import type { Project } from '../../types';
import { designRule } from '../rules';
import { accessibilityFindings } from './accessibility';
import {
  DESIGN_CHECKS,
  INPUT_SKIPS,
  runnerOf,
  orderFindings,
  runOf,
  type CheckInput,
  type DesignCheck,
} from './checks';
import {
  auditedMarkings,
  libraryOf,
  ruleState,
  type ActiveRule,
  type DesignLibrary,
  type RuleState,
} from './scope';
import {
  findingKey,
  type DesignAudit,
  type DesignAuditContext,
  type DesignFinding,
  type DesignSkip,
} from './types';

// The audit of one container (stage #3587, decision 1): the library the container reads, the checks that run
// (the ones the library turned off or asked not to check give one skip each), the findings in the order of
// decision 6 and without repeats. Pure, no browser API. The checks themselves live in their own files and are
// registered in `CHECK_RUNNERS`; the accessibility ones come from the adapter (`accessibility.ts`).

export * from './types';
export * from './checks';
export * from './scope';
export * from './accessibility';

/** The accessibility checks run through the adapter, not through a runner. */
export const ACCESSIBILITY_CHECKS: ReadonlySet<string> = new Set([
  'touch-target-small',
  'touch-target-overlap',
  'accessible-label-missing',
]);

/** The checks of the run: the codes of `context.checks` that exist, in the order of the list; all without `checks`. */
function pickChecks(codes: readonly string[] | undefined): readonly DesignCheck[] {
  if (codes === undefined) return DESIGN_CHECKS;
  const asked = new Set(codes);
  return DESIGN_CHECKS.filter((c) => asked.has(c.code));
}

/** The skip of a check in a container with nothing to audit (decision 3). */
function noInstances(check: DesignCheck): DesignSkip {
  return {
    check: check.code,
    rule: check.rules[0] ?? '',
    reason: 'no-instances',
    message: 'The container has no component instance to audit.',
  };
}

/** The skip of a check whose rule the library turned off or asked not to check. */
function skipFor(
  check: DesignCheck,
  rule: string,
  state: Exclude<RuleState, { state: 'active' }>,
): DesignSkip {
  const what =
    state.state === 'off'
      ? `turned the rule "${rule}" off`
      : `asked not to check the rule "${rule}"`;
  return {
    check: check.code,
    rule,
    reason: state.state,
    spec: state.spec,
    libraryReason: state.reason,
    message: `The library "${state.spec}" ${what}: ${state.reason}`,
  };
}

/** What a check does in a library: its active rules, or the skip when none of its rules is active. */
type Plan =
  | { readonly skip: DesignSkip }
  | { readonly rules: Readonly<Record<string, ActiveRule>> };

/**
 * The plan of a check (decision 5). A check with one rule is skipped when the rule is off or not audited. `type-scale`
 * enforces two rules: it is skipped only when BOTH are off or not audited; with one left it runs with that rule alone
 * (`CheckInput.rules` holds only the active ones).
 */
function planOf(check: DesignCheck, library: DesignLibrary | null): Plan {
  const active: Record<string, ActiveRule> = {};
  let first: DesignSkip | undefined;
  for (const id of check.rules) {
    const rule = designRule(id);
    if (rule === undefined) continue;
    const state = ruleState(library, rule);
    if (state.state === 'active') active[id] = state;
    else first ??= skipFor(check, id, state);
  }
  return Object.keys(active).length === 0 && first !== undefined
    ? { skip: first }
    : { rules: active };
}

/** The findings of the runners of the checks that run, in the order of the checks, and the skips they found. */
function runChecks(
  base: Omit<CheckInput, 'rules'>,
  plans: readonly {
    readonly check: DesignCheck;
    readonly rules: Readonly<Record<string, ActiveRule>>;
  }[],
): { findings: DesignFinding[]; skipped: DesignSkip[] } {
  const findings: DesignFinding[] = [];
  const skipped: DesignSkip[] = [];
  for (const { check, rules } of plans) {
    if (ACCESSIBILITY_CHECKS.has(check.code)) continue;
    const run = runnerOf(check.code)?.({ ...base, rules });
    if (run === undefined) continue;
    const result = runOf(run);
    findings.push(...result.findings);
    skipped.push(...result.skipped);
  }
  return { findings, skipped };
}

/** The accessibility findings of the checks that run (decision 17). */
function accessibilityOf(
  project: Project,
  containerId: string,
  drawings: ComponentDrawings,
  plans: readonly {
    readonly check: DesignCheck;
    readonly rules: Readonly<Record<string, ActiveRule>>;
  }[],
): DesignFinding[] {
  const running = plans.filter((p) => ACCESSIBILITY_CHECKS.has(p.check.code));
  if (running.length === 0) return [];
  const codes = new Set(running.map((p) => p.check.code));
  const rules = Object.assign({}, ...running.map((p) => p.rules)) as Record<
    string,
    ActiveRule
  >;
  return accessibilityFindings(project, containerId, drawings, rules).filter((f) =>
    codes.has(f.check),
  );
}

/** The skips in the order of `DESIGN_CHECKS` (stable inside a check). */
function inCheckOrder(skipped: readonly DesignSkip[]): DesignSkip[] {
  const rank = (s: DesignSkip): number =>
    DESIGN_CHECKS.findIndex((c) => c.code === s.check);
  return [...skipped].sort((a, b) => rank(a) - rank(b));
}

/** Two findings with the same key are one: the first stays (decision 6). */
function withoutRepeats(findings: readonly DesignFinding[]): DesignFinding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = findingKey(f);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The design audit of one container (decision 1): the library it reads (`library.spec`, `null` with none), one
 * `skipped` entry per check that did not run (no instance, or the library turned its rule off or asked not to check it)
 * and the findings of the others, `must` before `should`, then in the order of the checks and of the drawing, each
 * key once. A container with no audited marking has no finding.
 */
export function auditContainer(
  project: Project,
  containerId: string,
  context: DesignAuditContext,
): DesignAudit {
  const library = libraryOf(project, containerId);
  const audit = { spec: library?.id ?? null };
  const checks = pickChecks(context.checks);
  const subjects = auditedMarkings(project, containerId, context.drawings);
  if (subjects.length === 0) {
    return { findings: [], skipped: checks.map(noInstances), library: audit };
  }
  const skipped: DesignSkip[] = [];
  const plans: { check: DesignCheck; rules: Readonly<Record<string, ActiveRule>> }[] = [];
  const base = { project, containerId, context, library, subjects };
  for (const check of checks) {
    const plan = planOf(check, library);
    const skip =
      'skip' in plan
        ? plan.skip
        : INPUT_SKIPS.get(check.code)?.({ ...base, rules: plan.rules });
    if (skip !== undefined) skipped.push(skip);
    else if ('rules' in plan) plans.push({ check, rules: plan.rules });
  }
  const ran = runChecks(base, plans);
  const found = [
    ...ran.findings,
    ...accessibilityOf(project, containerId, context.drawings, plans),
  ];
  const findings = withoutRepeats(orderFindings(found, context.drawings));
  return {
    findings,
    skipped: inCheckOrder([...skipped, ...ran.skipped]),
    library: audit,
  };
}

export * from './siblings';
export * from './texts';

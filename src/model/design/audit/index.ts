import type { ComponentDrawings } from '../../componentDrawings';
import type { Project } from '../../types';
import { designRule } from '../rules';
import {
  copyBackground,
  stockProject,
  stockDrawingProject,
  withoutAloneFindings,
  stockSizesByInstance,
} from './stock';
import { ACCESSIBILITY_CHECKS, accessibilityFindings } from './accessibility';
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
  skipTexts,
} from './types';

// The audit of one container (stage #3587, decision 1): the library the container reads, the checks that run
// (the ones the library turned off or asked not to check give one skip each), the findings in the order of
// decision 6 and without repeats. Pure, no browser API. The checks themselves live in their own files and are
// registered in `CHECK_RUNNERS`; the accessibility ones come from the adapter (`accessibility.ts`).

export * from './types';
export * from './checks';
export * from './scope';
export * from './accessibility';
export * from './stock';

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
    ...skipTexts('design.skip.no-instances'),
  };
}

/** The skip of a check whose rule the library turned off or asked not to check. */
function skipFor(
  check: DesignCheck,
  rule: string,
  state: Exclude<RuleState, { state: 'active' }>,
): DesignSkip {
  return {
    check: check.code,
    rule,
    reason: state.state,
    spec: state.spec,
    libraryReason: state.reason,
    ...skipTexts(state.state === 'off' ? 'design.skip.off' : 'design.skip.not-audited', {
      spec: state.spec,
      rule,
      reason: state.reason,
    }),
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

/** The checks that run and the findings and skips of one project state (the screen's, or the stock project's). */
function runAll(
  project: Project,
  containerId: string,
  context: DesignAuditContext,
  library: DesignLibrary | null,
  subjects: ReturnType<typeof auditedMarkings>,
  stockSizes?: CheckInput['stockSizes'],
): { findings: DesignFinding[]; skipped: DesignSkip[] } {
  const skipped: DesignSkip[] = [];
  const plans: { check: DesignCheck; rules: Readonly<Record<string, ActiveRule>> }[] = [];
  const base = {
    project,
    containerId,
    context,
    library,
    subjects,
    ...(stockSizes === undefined ? {} : { stockSizes }),
  };
  for (const check of pickChecks(context.checks)) {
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
  return { findings: found, skipped: [...skipped, ...ran.skipped] };
}

const MAX_SIZES_RULE = 'typography.max-sizes';

/**
 * The stock text sizes worth reporting: they are the library's only when leaving them out of the count is what keeps
 * `typography.max-sizes` from firing (a type that draws a size and a screen that stays under the limit says nothing).
 */
function sizesThatMattered(
  project: Project,
  containerId: string,
  context: DesignAuditContext,
  library: DesignLibrary | null,
  subjects: ReturnType<typeof auditedMarkings>,
  sizes: NonNullable<CheckInput['stockSizes']>,
): NonNullable<CheckInput['stockSizes']> {
  if (
    sizes.size === 0 ||
    ruleState(library, designRule(MAX_SIZES_RULE)!).state !== 'active'
  ) {
    return new Map();
  }
  const counted = (c: DesignAuditContext, s?: CheckInput['stockSizes']) =>
    runAll(
      project,
      containerId,
      { ...c, checks: ['type-scale'] },
      library,
      subjects,
      s,
    ).findings.some((f) => f.rule === MAX_SIZES_RULE);
  return counted(context) && !counted(context, sizes) ? sizes : new Map();
}

/** The marking ids a single-instance finding names, among the audited ones. */
function namedBy(
  findings: readonly DesignFinding[],
  subjects: ReturnType<typeof auditedMarkings>,
): ReturnType<typeof auditedMarkings> {
  const ids = new Set(
    findings.flatMap((f) => (f.markings.length === 1 ? f.markings : [])),
  );
  return subjects.filter((m) => ids.has(m.id));
}

/**
 * The instances to draw alone (decision 25 of #5441): those a single-instance finding names; with the max-sizes
 * rule firing, every one, since their drawn sizes decide whether it still does.
 */
function toDrawAlone(
  first: readonly DesignFinding[],
  subjects: ReturnType<typeof auditedMarkings>,
): ReturnType<typeof auditedMarkings> {
  return first.some((f) => f.rule === MAX_SIZES_RULE)
    ? subjects
    : namedBy(first, subjects);
}

/** What the instance drawn alone also has is the library's (decision 24 of #5441); none without a drawer. */
function withLibrary(
  project: Project,
  containerId: string,
  context: DesignAuditContext,
  library: DesignLibrary | null,
  subjects: ReturnType<typeof auditedMarkings>,
): { found: DesignFinding[]; skipped: DesignSkip[] } {
  const first = runAll(project, containerId, context, library, subjects);
  const setup =
    context.drawStock === undefined
      ? null
      : stockProject(
          project,
          containerId,
          toDrawAlone(first.findings, subjects),
          copyBackground(library),
        );
  if (setup === null || context.drawStock === undefined) {
    return { found: first.findings, skipped: first.skipped };
  }
  const drawings = context.drawStock(stockDrawingProject(setup));
  const sizes = stockSizesByInstance(setup, drawings);
  const reported = sizesThatMattered(
    project,
    containerId,
    context,
    library,
    subjects,
    sizes,
  );
  const screen =
    reported.size === 0
      ? first
      : runAll(project, containerId, context, library, subjects, reported);
  const aloneSubjects = auditedMarkings(setup.project, setup.containerId, drawings);
  // The copy is judged in the modes the screen is: a text the library draws pale in `dark` only is the library's there too.
  const aloneModes = context.modes?.map((m) => ({
    mode: m.mode,
    drawings: context.drawStock!(stockDrawingProject(setup), m.mode),
  }));
  const alone = runAll(
    setup.project,
    setup.containerId,
    { ...context, drawings, ...(aloneModes === undefined ? {} : { modes: aloneModes }) },
    library,
    aloneSubjects,
  );
  return {
    found: withoutAloneFindings(setup, screen.findings, alone.findings),
    skipped: screen.skipped,
  };
}

/**
 * The design audit of one container (decision 1): the library it reads (`library.spec`, `null` with none), one
 * `skipped` entry per check that did not run (no instance, or the library turned its rule off or asked not to check it)
 * and the findings of the others, `must` before `should`, then in the order of the checks and of the drawing, each
 * key once. With `context.drawStock`, a finding the same instance drawn alone also has is not reported (it is the
 * library's). A container with no audited marking has no finding.
 */
export function auditContainer(
  project: Project,
  containerId: string,
  context: DesignAuditContext,
): DesignAudit {
  const library = libraryOf(project, containerId);
  const spec = library?.id ?? null;
  const subjects = auditedMarkings(project, containerId, context.drawings);
  if (subjects.length === 0) {
    return {
      findings: [],
      skipped: pickChecks(context.checks).map(noInstances),
      library: { spec },
    };
  }
  const ran = withLibrary(project, containerId, context, library, subjects);
  return {
    findings: withoutRepeats(orderFindings(ran.found, context.drawings)),
    skipped: inCheckOrder(ran.skipped),
    library: { spec },
  };
}

export * from './siblings';
export * from './texts';
export * from './news';
export * from './library';

import {
  accessibilityAudit,
  actualUnitsOf,
  type AuditFinding,
  type TouchTargetOverlapFinding,
  type TouchTargetSmallFinding,
} from '../../accessibility';
import type { ComponentDrawings } from '../../componentDrawings';
import type { AnnotationIssue } from '../../issues';
import { projectIndex } from '../../projectIndex';
import type { Project } from '../../types';
import { designRule } from '../rules';
import { round1, type ActiveRule } from './scope';
import { findingTexts, type DesignFinding } from './types';

// The accessibility findings of the design audit (stage #3587, decision 17): `touch-target-small` and
// `touch-target-overlap` (rule `layout.touch-target`) and `accessible-label-missing` (rule
// `accessibility.accessible-name`) are the items of `accessibilityAudit` for the annotations whose marking is in the
// container, turned into `DesignFinding`s. Nothing in `src/model/accessibility.ts` changes: the audit reads the
// library's own `accessibility.touchTarget`, so these checks have no runner and the numbers are not re-parameterized.
//
// Keys. `touch-target-small` and `accessible-label-missing` are about one marking. `touch-target-overlap` is
// about a pair, and the audit gives one item per annotation of the pair: both findings name the same two markings,
// so the annotation id is their discriminator and each stays a finding of its own (it is the control the agent
// has to fix). `accessible-label-missing` adds the part and the row to the discriminator, so two empty labels of
// one annotation stay two findings.

const TOUCH_RULE = 'layout.touch-target';
const NAME_RULE = 'accessibility.accessible-name';

/** The severity the catalog gives a rule (`must` for both accessibility rules). */
const severityOf = (rule: string): 'must' | 'should' =>
  designRule(rule)?.severity ?? 'must';

type Rules = Readonly<Record<string, ActiveRule>>;

/** `changed` of the rule state, only when the state carries it. */
function changedOf(
  rules: Rules | undefined,
  rule: string,
): Pick<DesignFinding, 'changed'> {
  const changed = rules?.[rule]?.changed;
  return changed === undefined ? {} : { changed };
}

function smallFinding(
  f: TouchTargetSmallFinding,
  rules: Rules | undefined,
): DesignFinding {
  const size = {
    width: actualUnitsOf(f.actual.width),
    height: actualUnitsOf(f.actual.height),
  };
  const blocker = f.spacing?.other;
  return {
    check: 'touch-target-small',
    rule: TOUCH_RULE,
    severity: severityOf(TOUCH_RULE),
    markings: [f.markingId],
    annotation: f.annotationId,
    measured: {
      size,
      ...(blocker === undefined ? {} : { blockedBy: blocker.markingId }),
    },
    expected: { min: { width: f.min.width, height: f.min.height } },
    ...changedOf(rules, TOUCH_RULE),
    ...findingTexts(
      [
        blocker === undefined
          ? 'design.touch-target-small.message'
          : 'design.touch-target-small.blocked',
        {
          width: size.width,
          height: size.height,
          minWidth: f.min.width,
          minHeight: f.min.height,
        },
      ],
      ['design.touch-target-small.hint', {}],
    ),
  };
}

/** The two markings of a pair in drawing order (a marking the drawings do not know goes last). */
function pairOf(
  a: string,
  b: string,
  position: ReadonlyMap<string, number>,
): readonly string[] {
  const at = (id: string): number => position.get(id) ?? Number.MAX_SAFE_INTEGER;
  return at(b) < at(a) ? [b, a] : [a, b];
}

function overlapFinding(
  f: TouchTargetOverlapFinding,
  position: ReadonlyMap<string, number>,
  rules: Rules | undefined,
): DesignFinding {
  const overlap = { width: round1(f.overlap.width), height: round1(f.overlap.height) };
  return {
    check: 'touch-target-overlap',
    rule: TOUCH_RULE,
    severity: severityOf(TOUCH_RULE),
    markings: pairOf(f.markingId, f.other.markingId, position),
    annotation: f.annotationId,
    measured: { overlap },
    expected: { overlap: 0 },
    ...changedOf(rules, TOUCH_RULE),
    discriminator: f.annotationId,
    ...findingTexts(
      ['design.touch-target-overlap.message', overlap],
      ['design.touch-target-overlap.hint', {}],
    ),
  };
}

/** What names the empty label: the field, and the part and the row when it is a part of a table. */
function labelMeasured(issue: AnnotationIssue): Record<string, unknown> {
  return {
    field: issue.key ?? '',
    ...(issue.column === undefined ? {} : { column: issue.column }),
    ...(issue.rowId === undefined ? {} : { row: issue.rowId }),
    ...(issue.part === undefined ? {} : { part: issue.part.id }),
  };
}

function labelFinding(
  issue: AnnotationIssue,
  annotationId: string,
  markingId: string,
  rules: Rules | undefined,
): DesignFinding {
  return {
    check: 'accessible-label-missing',
    rule: NAME_RULE,
    severity: severityOf(NAME_RULE),
    markings: [markingId],
    annotation: annotationId,
    measured: labelMeasured(issue),
    expected: { label: 'filled' },
    ...changedOf(rules, NAME_RULE),
    discriminator: [annotationId, issue.part?.id ?? '', issue.rowId ?? ''].join(':'),
    ...findingTexts(
      issue.part === undefined
        ? ['design.accessible-label-missing.control', { key: issue.key ?? '' }]
        : [
            'design.accessible-label-missing.part',
            { part: issue.part.name, key: issue.key ?? '' },
          ],
      ['design.accessible-label-missing.hint', {}],
    ),
  };
}

function itemFinding(
  item: AuditFinding,
  position: ReadonlyMap<string, number>,
  rules: Rules | undefined,
): DesignFinding {
  return item.code === 'touch-target-small'
    ? smallFinding(item, rules)
    : overlapFinding(item, position, rules);
}

/** The drawing order of the markings (`drawings` iterates in drawing order). */
function drawingPositions(drawings: ComponentDrawings): ReadonlyMap<string, number> {
  const position = new Map<string, number>();
  let i = 0;
  for (const id of drawings.keys()) position.set(id, i++);
  return position;
}

/**
 * The accessibility items of the container as design findings, severity `must` (decision 17): `touch-target-small`,
 * `touch-target-overlap` and `accessible-label-missing`, for the annotations whose marking is in the container, in
 * the order of the accessibility audit. `rules` (the active rule states of the accessibility checks) only gives
 * `changed`: a library that changed a parameter of the rule says so on its findings.
 */
export function accessibilityFindings(
  project: Project,
  containerId: string,
  drawings: ComponentDrawings,
  rules?: Rules,
): readonly DesignFinding[] {
  const { markings, annotations } = projectIndex(project);
  const position = drawingPositions(drawings);
  const out: DesignFinding[] = [];
  for (const [annotationId, audit] of accessibilityAudit(project, { drawings })) {
    const annotation = annotations.get(annotationId);
    const marking = annotation && markings.get(annotation.markingId);
    if (marking === undefined || marking.containerId !== containerId) continue;
    for (const issue of audit.issues) {
      if (issue.code === 'accessible-label-missing') {
        out.push(labelFinding(issue, annotationId, marking.id, rules));
      }
    }
    for (const item of audit.findings) out.push(itemFinding(item, position, rules));
  }
  return out;
}

/** The accessibility checks run through the adapter, not through a runner. */
export const ACCESSIBILITY_CHECKS: ReadonlySet<string> = new Set([
  'touch-target-small',
  'touch-target-overlap',
  'accessible-label-missing',
]);

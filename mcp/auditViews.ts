import {
  actualUnitsOf,
  densityText,
  designRule,
  type AuditFinding,
  type TouchTargetOverlapFinding,
  type TouchTargetSmallFinding,
} from '../src/model';
import type { Refs } from './items';

// The accessibility audit's warnings as the MCP shows them (stage #1128, decision 9 of #1081): `audit` in the
// annotation and marking views, and `touch-target-small` and `touch-target-overlap` in the `warnings` of
// `plan_changes` / `propose_changes`.

type Json = Record<string, unknown>;

/** One decimal, no trailing zero (`36`, `36.5`): a size in component units. */
const unitsOf = (n: number): number => Number(n.toFixed(1));

/** A size `{ width, height }` with each side rounded by `round`. */
const sizeOf = (
  size: { readonly width: number; readonly height: number },
  round: (n: number) => number,
): Json => ({ width: round(size.width), height: round(size.height) });

/**
 * `touch-target-small`: the size in units, the minimum in units and in image pixels, and the density (pixels per unit).
 * With the WCAG 2.5.8 spacing (stage #1998, TA4) the neighbor that blocks the circle comes in `spacing.other`.
 */
function smallView(refs: Refs, f: TouchTargetSmallFinding): Json {
  const spacing =
    f.spacing === undefined
      ? {}
      : {
          spacing: {
            other: {
              marking: refs.ref('m', f.spacing.other.markingId),
              annotation: refs.ref('a', f.spacing.other.annotationId),
            },
          },
        };
  return {
    code: f.code,
    annotation: refs.ref('a', f.annotationId),
    actual: sizeOf(f.actual, actualUnitsOf),
    min: sizeOf(f.min, unitsOf),
    minPx: sizeOf(f.minPx, (n) => n),
    density: Number(f.density.toFixed(3)),
    ...spacing,
  };
}

/** `touch-target-overlap`: the other annotation and marking, the intersection in units (one decimal) and in pixels. */
function overlapView(refs: Refs, f: TouchTargetOverlapFinding): Json {
  return {
    code: f.code,
    annotation: refs.ref('a', f.annotationId),
    other: {
      marking: refs.ref('m', f.other.markingId),
      annotation: refs.ref('a', f.other.annotationId),
    },
    overlap: sizeOf(f.overlap, unitsOf),
    overlapPx: sizeOf(f.overlapPx, (n) => n),
    density: Number(f.density.toFixed(3)),
  };
}

/**
 * The audit's warnings of an annotation (`touch-target-small`, `touch-target-overlap`). A warning, not a pending
 * item: it is never in `issues`.
 */
export function auditView(refs: Refs, findings: readonly AuditFinding[]): Json[] {
  return findings.map((f) =>
    f.code === 'touch-target-overlap' ? overlapView(refs, f) : smallView(refs, f),
  );
}

/** The text of a warning: `36 × 40; minimum 44 × 44 units (132 × 132 px at 3x)`, plus ` — too close to Icon B` with the spacing. */
function smallMessage(refs: Refs, f: TouchTargetSmallFinding): string {
  const { actual, min, minPx } = f;
  const close =
    f.spacing === undefined
      ? ''
      : ` — too close to ${refs.markingName(f.spacing.other.markingId)}`;
  return `${actualUnitsOf(actual.width)} × ${actualUnitsOf(actual.height)}; minimum ${unitsOf(min.width)} × ${unitsOf(min.height)} units (${minPx.width} × ${minPx.height} px at ${densityText(f.density)}x)${close}`;
}

/** The text of an overlap: `overlaps the touch area of Icon B by 4 × 48 units (4 × 48 px at 1x)`. */
function overlapMessage(refs: Refs, f: TouchTargetOverlapFinding): string {
  const { overlap, overlapPx } = f;
  return `overlaps the touch area of ${refs.markingName(f.other.markingId)} by ${unitsOf(overlap.width)} × ${unitsOf(overlap.height)} units (${overlapPx.width} × ${overlapPx.height} px at ${densityText(f.density)}x)`;
}

const warningMessage = (refs: Refs, f: AuditFinding): string =>
  f.code === 'touch-target-overlap' ? overlapMessage(refs, f) : smallMessage(refs, f);

/** The rule both touch codes enforce (stage #3587, decision 22). */
const TOUCH_RULE = 'layout.touch-target';

/**
 * A finding as an entry of the plan's `warnings`: the audit's fields plus the marking, a message, and the rule and
 * severity of the touch rule (stage #3587, decision 22; the `audit` of `get_marking` and `get_annotation` has neither).
 */
export function auditWarning(refs: Refs, finding: AuditFinding): Json {
  const [view] = auditView(refs, [finding]);
  const { code, annotation, ...rest } = view!;
  return {
    code,
    annotation,
    marking: refs.ref('m', finding.markingId),
    ...rest,
    message: warningMessage(refs, finding),
    rule: TOUCH_RULE,
    severity: designRule(TOUCH_RULE)?.severity ?? 'must',
  };
}

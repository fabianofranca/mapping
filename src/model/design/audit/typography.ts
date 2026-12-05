import { TOLERANCE, round1, type ActiveRule } from './scope';
import type { CheckInput, CheckRun } from './checks';
import { resolvedDesignOf } from './inputs';
import { drawnTexts, type DrawnText } from './texts';
import type { DesignFinding, DesignSkip } from './types';

// The text-size checks of the design audit (stage #3587, decisions 14 and 15): `text-too-small` and `type-scale`.
// A text is a visible `text` node of an audited marking's drawing; its size is the node's `fontSize`, or each run's.
// Sizes are in component units, as the drawing instantiated them. Pure, no browser API.

const MIN_RULE = 'typography.min-size';
const MAX_RULE = 'typography.max-sizes';
const ROLES_RULE = 'typography.roles-only';

/** A text of a marking with the size that matters to a check. */
interface Sized {
  readonly markingId: string;
  readonly text: DrawnText;
}

/** The texts of the audited markings, in drawing order. */
function textsOf(input: CheckInput): readonly Sized[] {
  return input.subjects.flatMap((marking) => {
    const drawing = input.context.drawings.get(marking.id);
    if (drawing === undefined) return [];
    return drawnTexts(drawing).map((text) => ({ markingId: marking.id, text }));
  });
}

const smallest = (text: DrawnText): number => Math.min(...text.sizes);

/** `text-too-small`: one finding per marking that has a text below `min`, on its smallest text. */
export function textTooSmall(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[MIN_RULE];
  if (active === undefined) return [];
  const min = active.params.min ?? 12;
  const worst = new Map<string, Sized>();
  for (const sized of textsOf(input)) {
    const known = worst.get(sized.markingId);
    if (
      smallest(sized.text) < min - TOLERANCE &&
      (known === undefined || smallest(sized.text) < smallest(known.text))
    ) {
      worst.set(sized.markingId, sized);
    }
  }
  return [...worst.values()].map(({ markingId, text }) => {
    const size = round1(smallest(text));
    return {
      check: 'text-too-small',
      rule: MIN_RULE,
      severity: active.rule.severity,
      markings: [markingId],
      measured: { size, sample: text.sample },
      expected: { min },
      ...(active.changed === undefined ? {} : { changed: active.changed }),
      message: `The text "${text.sample}" is ${size} units, below the ${min} the rule asks for.`,
      hint: 'Raise the text to at least the minimum size, or use a role of the library that is large enough.',
    };
  });
}

/** The distinct sizes of the texts, one decimal, ascending. */
function distinctSizes(texts: readonly Sized[]): number[] {
  const sizes = new Set<number>();
  for (const { text } of texts) for (const size of text.sizes) sizes.add(round1(size));
  return [...sizes].sort((a, b) => a - b);
}

/** The finding about the number of sizes on the screen (no marking). */
function tooManySizes(
  active: ActiveRule,
  texts: readonly Sized[],
): readonly DesignFinding[] {
  const max = active.params.max ?? 4;
  const sizes = distinctSizes(texts);
  if (sizes.length <= max) return [];
  return [
    {
      check: 'type-scale',
      rule: MAX_RULE,
      severity: active.rule.severity,
      markings: [],
      measured: { sizes },
      expected: { max },
      ...(active.changed === undefined ? {} : { changed: active.changed }),
      discriminator: sizes.join(','),
      message: `The screen uses ${sizes.length} text sizes (${sizes.join(', ')}), more than the ${max} the rule allows.`,
      hint: 'Use fewer sizes: map each text to one role of the type scale and drop the sizes in between.',
    },
  ];
}

/** The skip of the role part when the library's type roles are not declared (the count still runs). */
function rolesSkip(): DesignSkip {
  return {
    check: 'type-scale',
    rule: ROLES_RULE,
    reason: 'unknown-input',
    inputs: ['typography.roles'],
    message:
      'The type roles of the library are unknown: it declares no `design.typography.roles` and takes no sizes from its tokens, so the sizes of the texts could not be compared with its type scale. ' +
      'Declare `design.typography.roles` in the specialization; `get_design_guidance` with `draft: true` writes it.',
  };
}

/** The first text of the marking whose size is no size of the library's roles. */
function offRole(texts: readonly Sized[], sizes: readonly number[]): Sized | undefined {
  return texts.find(({ text }) =>
    text.sizes.some((s) => !sizes.some((role) => Math.abs(role - s) <= TOLERANCE)),
  );
}

/** The role part: one finding per marking with a text size outside the library's sizes. */
function outsideRoles(
  active: ActiveRule,
  texts: readonly Sized[],
  sizes: readonly number[],
  basis: string,
): readonly DesignFinding[] {
  const byMarking = new Map<string, Sized[]>();
  for (const sized of texts)
    byMarking.set(sized.markingId, [...(byMarking.get(sized.markingId) ?? []), sized]);
  const out: DesignFinding[] = [];
  for (const [markingId, own] of byMarking) {
    const hit = offRole(own, sizes);
    if (hit === undefined) continue;
    const size = round1(
      hit.text.sizes.find((s) => !sizes.some((r) => Math.abs(r - s) <= TOLERANCE)) ?? 0,
    );
    out.push({
      check: 'type-scale',
      rule: ROLES_RULE,
      severity: active.rule.severity,
      markings: [markingId],
      measured: { size, sample: hit.text.sample },
      expected: { sizes },
      basis,
      ...(active.changed === undefined ? {} : { changed: active.changed }),
      message: `The text "${hit.text.sample}" is ${size} units, which is no size of the library's type roles (${sizes.join(', ')}).`,
      hint: "Use the size of one of the library's type roles for this text.",
    });
  }
  return out;
}

/** `type-scale`: the count of sizes against `max`, and the sizes against the library's roles when it declares them. */
export function typeScale(input: CheckInput): CheckRun {
  const texts = textsOf(input);
  const findings: DesignFinding[] = [];
  const skipped: DesignSkip[] = [];
  const max = input.rules[MAX_RULE];
  if (max !== undefined) findings.push(...tooManySizes(max, texts));
  const roles = input.rules[ROLES_RULE];
  if (roles === undefined) return { findings, skipped };
  const { typography } = resolvedDesignOf(input);
  const declared = typography.source === 'declared' || typography.source === 'tokens';
  if (!declared || typography.sizes.length === 0) {
    skipped.push(rolesSkip());
  } else {
    findings.push(...outsideRoles(roles, texts, typography.sizes, typography.source));
  }
  return { findings, skipped };
}

import type { ModelMessageTemplateCode } from '../../messages';
import type { Rect } from '../../types';
import type { CheckInput } from './checks';
import { round1, TOLERANCE, type ActiveRule } from './scope';
import { siblingSetsOf } from './inputs';
import type { SiblingSet } from './siblings';
import { findingTexts, type DesignFinding, type FindingOrigin } from './types';

// The alignment check of the design audit (stage #3587, decision 12): `alignment-near-miss`. A column is looked at
// by its left, center and right edges, a row and each band of a grid by their top, middle and bottom ones. The
// alignment line is the edge kind and value that most members share (within the tolerance); a member whose same
// edge is off that line by `minOffset` to `maxOffset` units is a near miss (a farther one is deliberate). The
// edges are found by sorting the values and sliding a window over them, never by comparing the markings two by
// two. Pure, no browser API.

const RULE = 'alignment.near-miss';

/** Floating-point slack on a comparison that is exact on paper. */
const SLACK = 1e-9;

type Axis = 'x' | 'y';
const EDGE_NAMES: Readonly<Record<Axis, readonly [string, string, string]>> = {
  x: ['left', 'center', 'right'],
  y: ['top', 'middle', 'bottom'],
};

/** The message and hint codes of each edge name (a variant code each, decision 4 of #3637). */
const ALIGNMENT_MESSAGES: Readonly<
  Record<
    string,
    {
      readonly message: ModelMessageTemplateCode;
      readonly hint: ModelMessageTemplateCode;
    }
  >
> = {
  left: {
    message: 'design.alignment-near-miss.left',
    hint: 'design.alignment-near-miss.hintLeft',
  },
  center: {
    message: 'design.alignment-near-miss.center',
    hint: 'design.alignment-near-miss.hintCenter',
  },
  right: {
    message: 'design.alignment-near-miss.right',
    hint: 'design.alignment-near-miss.hintRight',
  },
  top: {
    message: 'design.alignment-near-miss.top',
    hint: 'design.alignment-near-miss.hintTop',
  },
  middle: {
    message: 'design.alignment-near-miss.middle',
    hint: 'design.alignment-near-miss.hintMiddle',
  },
  bottom: {
    message: 'design.alignment-near-miss.bottom',
    hint: 'design.alignment-near-miss.hintBottom',
  },
};

/** A member and its three edge values on the axis (start, center, end). */
interface Edges {
  readonly id: string;
  readonly values: readonly [number, number, number];
}

/** One alignment group: a column, a row or a band of a grid. */
interface Group {
  readonly axis: Axis;
  readonly members: readonly Edges[];
}

/** The line most members share: its edge kind (0 start, 1 center, 2 end), value and how many members are on it. */
interface Line {
  readonly kind: 0 | 1 | 2;
  readonly value: number;
  readonly aligned: number;
}

const KINDS = [0, 1, 2] as const;

function edgesOf(id: string, rect: Rect, axis: Axis): Edges {
  const [start, size] = axis === 'x' ? [rect.x, rect.width] : [rect.y, rect.height];
  return { id, values: [start, start + size / 2, start + size] };
}

/** The groups of a set: a column by its left edges, a row or each band of a grid by its top edges. */
function groupsOf(set: SiblingSet): readonly Group[] {
  const edges = (ids: readonly string[], axis: Axis): Group => ({
    axis,
    members: ids.map((id) => edgesOf(id, set.boxes.get(id)!, axis)),
  });
  const ids = set.members.map((m) => m.id);
  switch (set.arrangement) {
    case 'column':
      return [edges(ids, 'x')];
    case 'row':
      return [edges(ids, 'y')];
    case 'grid':
      return (set.bands ?? []).map((band) => edges(band, 'y'));
    default:
      return [];
  }
}

/** The value of `sorted` shared by the most values within the tolerance (the smallest on a tie), with its count. */
function densest(sorted: readonly number[]): { value: number; count: number } | null {
  let best: { value: number; count: number } | null = null;
  let lo = 0;
  let hi = 0;
  for (const value of sorted) {
    while (sorted[lo]! < value - TOLERANCE - SLACK) lo++;
    while (hi < sorted.length && sorted[hi]! <= value + TOLERANCE + SLACK) hi++;
    const count = hi - lo;
    if (best === null || count > best.count) best = { value, count };
  }
  return best;
}

/** The line of a group: the most shared edge, ties to start, then center, then end, then the smallest value. */
function lineOf(group: Group): Line | null {
  let best: Line | null = null;
  for (const kind of KINDS) {
    const found = densest(group.members.map((m) => m.values[kind]).sort((a, b) => a - b));
    if (found === null || found.count < 2) continue;
    if (best === null || found.count > best.aligned) {
      best = { kind, value: found.value, aligned: found.count };
    }
  }
  return best;
}

/** Is any edge of the member, of a kind other than the line's, on the line's value? */
function onLineByAnotherEdge(member: Edges, line: Line): boolean {
  return KINDS.some(
    (kind) =>
      kind !== line.kind &&
      Math.abs(member.values[kind] - line.value) <= TOLERANCE + SLACK,
  );
}

function nearMissFinding(
  active: ActiveRule,
  origin: FindingOrigin,
  group: Group,
  line: Line,
  member: Edges,
): DesignFinding {
  const edge = EDGE_NAMES[group.axis][line.kind];
  const at = round1(member.values[line.kind]);
  const offset = round1(Math.abs(member.values[line.kind] - line.value));
  const lineAt = round1(line.value);
  return {
    check: 'alignment-near-miss',
    rule: RULE,
    severity: active.rule.severity,
    markings: [member.id],
    measured: { edge, offset, at },
    expected: { at: lineAt, aligned: line.aligned },
    ...(active.changed === undefined ? {} : { changed: active.changed }),
    origin,
    discriminator: edge,
    ...findingTexts(
      [
        ALIGNMENT_MESSAGES[edge]!.message,
        { at, offset, line: lineAt, aligned: line.aligned },
      ],
      [ALIGNMENT_MESSAGES[edge]!.hint, { line: lineAt }],
    ),
  };
}

/** The near misses of one group against its own line. */
function groupFindings(
  active: ActiveRule,
  origin: FindingOrigin,
  group: Group,
): DesignFinding[] {
  const line = lineOf(group);
  if (line === null) return [];
  const min = active.params.minOffset ?? 1;
  const max = active.params.maxOffset ?? 3;
  const out: DesignFinding[] = [];
  for (const member of group.members) {
    const distance = Math.abs(member.values[line.kind] - line.value);
    if (distance <= TOLERANCE + SLACK) continue;
    if (distance < min - SLACK || distance > max + SLACK) continue;
    if (onLineByAnotherEdge(member, line)) continue;
    out.push(nearMissFinding(active, origin, group, line, member));
  }
  return out;
}

/** `alignment-near-miss`: an edge a few units off the alignment line of its column, row or grid band. */
export function alignmentNearMiss(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[RULE];
  if (active === undefined) return [];
  return siblingSetsOf(input).flatMap((set) =>
    groupsOf(set).flatMap((group) => groupFindings(active, set.origin, group)),
  );
}

import { containerBackgroundColor } from '../../containerBackground';
import type { ComponentDrawings } from '../../componentDrawings';
import { effectiveDrawingMode, sameDrawingMode } from '../../drawingMode';
import { projectIndex } from '../../projectIndex';
import type { DrawingModeMap as DrawingMode, Marking } from '../../types';
import { backdropReader, type BackdropRead } from './backdrop';
import {
  compositeOver,
  contrastRatio,
  hexOf,
  rgbaOf,
  type Rgb,
  type Rgba,
} from './colorMath';
import type { CheckInput, CheckRun } from './checks';
import type { ActiveRule } from './scope';
import { drawnTexts, type DrawnRun, type DrawnText } from './texts';
import type { DesignFinding, DesignSkip } from './types';

// The contrast check of the design audit (stage #3587, decision 16): `contrast-low`, the one `must` check. The color
// of a text composited over what is painted under it (`backdrop.ts`), the WCAG 2.x ratio against the minimum of its
// size, one finding per marking on its worst text and the drawing modes it fails in. A text over a gradient, an image
// or a blend mode is not judged and the `backdrop-unknown` skip counts it. Pure, no browser API.

export * from './colorMath';

const CHECK = 'contrast-low';
const RULE = 'color.text-contrast';

/** The sentence of the hint about what the rule cannot know (decision 16: no automatic exemption). */
const HINT =
  'Darken the text or lighten the background until the ratio reaches the minimum; the rule does not cover inactive controls or pure decoration, so if that is what this is, say so in the rationale.';

/** One piece of a text with a size, a weight and a color: the whole text, or one run of a rich text. */
interface Sample {
  readonly size: number;
  readonly weight: number;
  /** The text color with its alpha (the paint's opacity included). */
  readonly color: Rgba;
  /** The inline box behind a run, when it has one. */
  readonly background?: Rgba;
}

/** The first solid paint that draws, with its alpha. */
function paintColor(text: DrawnText): Rgba | undefined {
  for (const paint of text.paint) {
    if (paint.type !== 'solid') continue;
    const rgba = rgbaOf(paint.color);
    const a = (rgba?.a ?? 0) * (paint.opacity ?? 1);
    if (rgba !== undefined && a > 0) return { ...rgba, a };
  }
  return undefined;
}

function runSample(run: DrawnRun): Sample | undefined {
  const color = rgbaOf(run.color);
  if (color === undefined || color.a <= 0) return undefined;
  const background = run.background === undefined ? undefined : rgbaOf(run.background);
  return {
    size: run.size,
    weight: run.weight,
    color,
    ...(background === undefined || background.a <= 0 ? {} : { background }),
  };
}

/** The pieces of a text the check judges: each run of a rich text, else the text with its first solid paint. */
function samplesOf(text: DrawnText): readonly Sample[] {
  if (text.runs !== undefined) {
    return text.runs.flatMap((r) => runSample(r) ?? []);
  }
  const color = paintColor(text);
  const size = text.sizes[0];
  return color === undefined || size === undefined
    ? []
    : [{ size, weight: text.weight, color }];
}

/** A text that fails, with the numbers the finding shows. */
interface Failure {
  readonly ratio: number;
  readonly min: number;
  readonly text: Rgb;
  readonly background: Rgb;
  readonly size: number;
  readonly weight: number;
  readonly sample: string;
}

/** The minimum ratio of a piece: `minLarge` for large text (by size, or by a lower size with a bold weight). */
function minimumFor(sample: Sample, p: Readonly<Record<string, number>>): number {
  const large =
    sample.size >= (p.largeSize ?? 24) ||
    (sample.weight >= 700 && sample.size >= (p.largeBoldSize ?? 18.66));
  return (large ? p.minLarge : p.min) ?? (large ? 3 : 4.5);
}

/** The ratio and the colors of a piece over the backdrop (opacities and the run's own box included). */
function judge(
  sample: Sample,
  read: BackdropRead,
  active: ActiveRule,
  sampleText: string,
): Failure | undefined {
  if (!read.backdrop.known) return undefined;
  const alpha = sample.color.a * read.opacity;
  if (alpha <= 0) return undefined;
  const background =
    sample.background === undefined
      ? read.backdrop.color
      : compositeOver(
          { ...sample.background, a: sample.background.a * read.opacity },
          read.backdrop.color,
        );
  const text = compositeOver({ ...sample.color, a: alpha }, background);
  const min = minimumFor(sample, active.params);
  const ratio = contrastRatio(text, background);
  return ratio < min
    ? {
        ratio,
        min,
        text,
        background,
        size: sample.size,
        weight: sample.weight,
        sample: sampleText,
      }
    : undefined;
}

/** What one drawing mode gave: the worst failing text of each marking, and the texts it could not judge. */
interface ModeResult {
  readonly failures: ReadonlyMap<string, Failure>;
  /** `markingId:nodeId` of each text whose backdrop is unknown. */
  readonly unknown: ReadonlySet<string>;
}

/** The worst of two failures: the one furthest under its minimum. */
const worse = (a: Failure | undefined, b: Failure): Failure =>
  a === undefined || b.ratio / b.min < a.ratio / a.min ? b : a;

function judgeMode(
  input: CheckInput,
  active: ActiveRule,
  drawings: ComponentDrawings,
  pinned: DrawingMode | undefined,
): ModeResult {
  const { markings } = projectIndex(input.project);
  const read = backdropReader({
    drawings,
    parentOf: (id) => markings.get(id)?.parentId ?? undefined,
    containerBackground: containerBackgroundColor(
      input.project,
      input.containerId,
      pinned,
    ),
  });
  const failures = new Map<string, Failure>();
  const unknown = new Set<string>();
  for (const marking of input.subjects) {
    const drawing = drawings.get(marking.id);
    if (drawing === undefined) continue;
    for (const text of drawnTexts(drawing)) {
      const samples = samplesOf(text);
      if (samples.length === 0) continue;
      const seen = read(marking.id, text);
      if (!seen.backdrop.known) {
        unknown.add(`${marking.id}:${text.nodeId}`);
        continue;
      }
      for (const sample of samples) {
        const failure = judge(sample, seen, active, text.sample);
        if (failure !== undefined)
          failures.set(marking.id, worse(failures.get(marking.id), failure));
      }
    }
  }
  return { failures, unknown };
}

/** The modes the check reads: the effective one first, then the context's other modes without repeats. */
function modesOf(
  input: CheckInput,
): readonly { mode: DrawingMode; drawings: ComponentDrawings; pinned?: DrawingMode }[] {
  const effective = effectiveDrawingMode(input.project, input.containerId) ?? {};
  const out: { mode: DrawingMode; drawings: ComponentDrawings; pinned?: DrawingMode }[] =
    [{ mode: effective, drawings: input.context.drawings }];
  for (const extra of input.context.modes ?? []) {
    if (out.some((m) => sameDrawingMode(m.mode, extra.mode))) continue;
    out.push({ mode: extra.mode, drawings: extra.drawings, pinned: extra.mode });
  }
  return out;
}

/** The ratio as people read it: two decimals, never rounded up to the minimum it is under. */
function shownRatio(ratio: number, min: number): number {
  const rounded = Math.round(ratio * 100) / 100;
  return rounded >= min ? Math.floor(ratio * 100) / 100 : rounded;
}

function findingOf(
  marking: Marking,
  failure: Failure,
  modes: readonly DrawingMode[],
  active: ActiveRule,
): DesignFinding {
  const ratio = shownRatio(failure.ratio, failure.min);
  const text = hexOf(failure.text);
  const background = hexOf(failure.background);
  return {
    check: CHECK,
    rule: RULE,
    severity: active.rule.severity,
    markings: [marking.id],
    measured: {
      ratio,
      text,
      background,
      size: Math.round(failure.size * 10) / 10,
      weight: failure.weight,
      sample: failure.sample,
    },
    expected: { min: failure.min },
    ...(active.changed === undefined ? {} : { changed: active.changed }),
    drawingModes: modes,
    message: `The text "${failure.sample}" has a contrast of ${ratio}:1 (${text} on ${background}), below the ${failure.min}:1 the rule asks for.`,
    hint: HINT,
  };
}

function backdropSkip(count: number): DesignSkip {
  return {
    check: CHECK,
    rule: RULE,
    reason: 'backdrop-unknown',
    count,
    message: `${count} ${count === 1 ? 'text sits' : 'texts sit'} over a gradient, an image or a blend mode, so the color behind ${count === 1 ? 'it' : 'them'} is unknown and ${count === 1 ? 'its' : 'their'} contrast was not judged.`,
  };
}

/** `contrast-low`: a text whose color is too close to what is painted under it. */
export function contrastLow(input: CheckInput): CheckRun {
  const active = input.rules[RULE];
  if (active === undefined) return { findings: [], skipped: [] };
  const modes = modesOf(input);
  const results = modes.map((m) => judgeMode(input, active, m.drawings, m.pinned));
  const unknown = new Set(results.flatMap((r) => [...r.unknown]));
  const findings: DesignFinding[] = [];
  for (const marking of input.subjects) {
    const failing = results.flatMap((r, i) => {
      const failure = r.failures.get(marking.id);
      return failure === undefined ? [] : [{ failure, mode: modes[i]!.mode }];
    });
    if (failing.length === 0) continue;
    findings.push(
      findingOf(
        marking,
        failing[0]!.failure,
        failing.map((f) => f.mode),
        active,
      ),
    );
  }
  return { findings, skipped: unknown.size === 0 ? [] : [backdropSkip(unknown.size)] };
}

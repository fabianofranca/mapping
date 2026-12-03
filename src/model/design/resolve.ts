import { tokenFacts } from './designInputs';
import { resolveActions } from './resolveActions';
import {
  DEFAULT_SCREEN_MARGIN_BREAKPOINT,
  DEFAULT_SCREEN_MARGIN_NARROW,
  DEFAULT_SCREEN_MARGIN_WIDE,
  resolveScale,
  resolveScreenMargin,
} from './resolveSpacing';
import { resolveTypography } from './resolveTypography';
import type {
  DesignComponents,
  DesignSource,
  DesignSpec,
  ResolvedDesign,
  ScaleStep,
} from './resolveTypes';

// `resolveDesign` (stage #3585, decision 15): the four values a library gives, each with the `source` it
// came from. Pure, no browser API; nothing here throws on a library without `design`, tokens, components or
// types. Each value is resolved alone: a library that declares only `actions.primary` gets the other three
// inferred.

const NO_COMPONENTS: DesignComponents = new Map();

/**
 * The four library values of `spec`. `components` is the parsed component file of each type that has one;
 * it may be empty. Token values are read in the default selection of every axis.
 */
export function resolveDesign(
  spec: DesignSpec,
  components: DesignComponents = NO_COMPONENTS,
): ResolvedDesign {
  const facts = tokenFacts(spec.tokens);
  return {
    spacing: {
      scale: resolveScale(spec.design, facts, components),
      screenMargin: resolveScreenMargin(spec.design, facts, components),
    },
    typography: resolveTypography(spec.design, facts, components),
    actions: resolveActions(spec),
  };
}

/** The container a screen margin is asked for: its width in units and its effective container classes. */
export interface ScreenMarginContainer {
  readonly width: number;
  /** Set id → class id, as `effectiveContainerClasses` gives it. */
  readonly classes: Readonly<Record<string, string>>;
}

export interface ScreenMargin extends ScaleStep {
  readonly source: DesignSource;
}

/** The value a declared map gives to the container's class in its set, if it lists it. */
function byClass(
  margin: ResolvedDesign['spacing']['screenMargin'],
  container: ScreenMarginContainer,
): ScaleStep | undefined {
  if (margin.by === undefined || margin.values === undefined) return undefined;
  const id = container.classes[margin.by];
  return id !== undefined && Object.hasOwn(margin.values, id)
    ? margin.values[id]
    : undefined;
}

/**
 * The screen margin of one container (decision 16): the value the library declares or infers for it, else
 * the default by width: 16 units below 600 units, 24 from 600 up. A class a declared map leaves out, and a
 * container with no class in the map's set, use the default by width (`source: 'default'`).
 */
export function screenMarginOf(
  resolved: Pick<ResolvedDesign, 'spacing'>,
  container: ScreenMarginContainer,
): ScreenMargin {
  const margin = resolved.spacing.screenMargin;
  const own = margin.value ?? byClass(margin, container);
  if (own !== undefined) return { ...own, source: margin.source };
  const wide = container.width >= DEFAULT_SCREEN_MARGIN_BREAKPOINT;
  return {
    value: wide ? DEFAULT_SCREEN_MARGIN_WIDE : DEFAULT_SCREEN_MARGIN_NARROW,
    source: 'default',
  };
}

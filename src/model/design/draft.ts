import type { SpecDesign, SpecDesignNumber } from '../specDesign';
import { tokenFacts, type TokenFacts } from './designInputs';
import { resolveDesign } from './resolve';
import type {
  DesignComponents,
  DesignSource,
  DesignSpec,
  ResolvedDesign,
} from './resolveTypes';

// `draftDesign` (stage #3585, decision 17): a `design` section for the library's author to confirm. The
// declared keys stay as they are; every value the server inferred from the tokens, the components or the
// types is written in the format's forms. A value that is the default or unknown is left out and listed in
// `missing`. Pure, no browser API.

/** The four values of a library, named as `design` and the rules' `inputs` name them. */
export const DESIGN_VALUE_KEYS = [
  'spacing.scale',
  'spacing.screenMargin',
  'typography.roles',
  'actions.primary',
] as const;
export type DesignValueKey = (typeof DESIGN_VALUE_KEYS)[number];

export interface DesignDraft {
  /** The section to paste at the root of the specialization, or `null` when nothing can be drafted. */
  readonly design: SpecDesign | null;
  /** The source of each value. */
  readonly sources: Readonly<Record<DesignValueKey, DesignSource>>;
  /** The values the draft leaves out, in the order of `DESIGN_VALUE_KEYS`. */
  readonly missing: readonly DesignValueKey[];
}

const NO_COMPONENTS: DesignComponents = new Map();

const isInferred = (source: DesignSource): boolean =>
  source === 'tokens' || source === 'components' || source === 'types';

/** The group whose members are exactly these tokens, if there is one. */
function exactGroup(names: readonly string[], facts: TokenFacts): string | undefined {
  const wanted = new Set(names);
  for (const [group, members] of facts.groups) {
    if (members.length === wanted.size && members.every((m) => wanted.has(m.name)))
      return group;
  }
  return undefined;
}

/** A group when the tokens are exactly one, else a list of the tokens by `ref`. */
function tokenForm<T>(
  names: readonly string[],
  facts: TokenFacts,
  ref: (name: string) => T,
): { $tokens: string } | T[] {
  const group = exactGroup(names, facts);
  return group === undefined ? names.map(ref) : { $tokens: group };
}

function scaleOf(
  resolved: ResolvedDesign,
  facts: TokenFacts,
): SpecDesignNumber[] | { $tokens: string } {
  const { steps, source } = resolved.spacing.scale;
  if (source === 'components') return steps.map((step) => step.value);
  const names = steps.flatMap((step) => step.token ?? []);
  return tokenForm<SpecDesignNumber>(names, facts, (name) => ({ $token: name }));
}

function spacingOf(
  resolved: ResolvedDesign,
  sources: DesignDraft['sources'],
  facts: TokenFacts,
  declared: SpecDesign['spacing'],
): SpecDesign['spacing'] | undefined {
  const spacing: NonNullable<SpecDesign['spacing']> = { ...declared };
  if (declared?.scale === undefined && isInferred(sources['spacing.scale']))
    spacing.scale = scaleOf(resolved, facts);
  const margin = resolved.spacing.screenMargin;
  if (
    declared?.screenMargin === undefined &&
    isInferred(sources['spacing.screenMargin']) &&
    margin.value !== undefined
  ) {
    spacing.screenMargin = margin.value.value;
  }
  return Object.keys(spacing).length > 0 ? spacing : undefined;
}

function typographyOf(
  resolved: ResolvedDesign,
  sources: DesignDraft['sources'],
  facts: TokenFacts,
  declared: SpecDesign['typography'],
): SpecDesign['typography'] | undefined {
  const typography: NonNullable<SpecDesign['typography']> = { ...declared };
  // Sizes found in the components have no token to name: the format has no form for them.
  if (declared?.roles === undefined && sources['typography.roles'] === 'tokens') {
    const names = resolved.typography.roles.map((role) => role.token);
    typography.roles = tokenForm<string>(names, facts, (name) => name);
  }
  return Object.keys(typography).length > 0 ? typography : undefined;
}

function actionsOf(
  resolved: ResolvedDesign,
  sources: DesignDraft['sources'],
  declared: SpecDesign['actions'],
): SpecDesign['actions'] | undefined {
  const actions: NonNullable<SpecDesign['actions']> = { ...declared };
  if (declared?.primary === undefined && sources['actions.primary'] === 'types') {
    actions.primary = resolved.actions.primary.map((action) => ({
      type: action.type,
      ...(action.where === undefined
        ? {}
        : {
            where: Object.fromEntries(
              Object.entries(action.where).map(([k, v]) => [k, [...v]]),
            ),
          }),
    }));
  }
  return Object.keys(actions).length > 0 ? actions : undefined;
}

function sourcesOf(resolved: ResolvedDesign): DesignDraft['sources'] {
  return {
    'spacing.scale': resolved.spacing.scale.source,
    'spacing.screenMargin': resolved.spacing.screenMargin.source,
    'typography.roles': resolved.typography.source,
    'actions.primary': resolved.actions.source,
  };
}

/** Is this value written in the declared section, whatever the resolver made of it? */
function isDeclaredKey(design: SpecDesign | undefined, key: DesignValueKey): boolean {
  const [section, name] = key.split('.') as [keyof SpecDesign, string];
  const value: unknown = design?.[section];
  return typeof value === 'object' && value !== null && name in value;
}

/**
 * The values the draft cannot write: the default, unknown, sizes with no token to name, and a declared
 * value that did not resolve (the draft keeps what the author wrote; the author has to fix it).
 */
function missingOf(
  sources: DesignDraft['sources'],
  declared: SpecDesign | undefined,
): DesignValueKey[] {
  return DESIGN_VALUE_KEYS.filter((key) => {
    const source = sources[key];
    return (
      source === 'default' ||
      source === 'unknown' ||
      (key === 'typography.roles' && source === 'components') ||
      (source !== 'declared' && isDeclaredKey(declared, key))
    );
  });
}

/**
 * A `design` section for the library's author to confirm (decision 17). The declared keys stay as they are
 * (the rules too); the values inferred from tokens, components or types are written in the format's forms;
 * the rest is listed in `missing`. Pasted at the root of the specialization, it passes
 * `validate_specialization`, and resolving it again gives `declared` with the same values.
 */
export function draftDesign(
  spec: DesignSpec,
  components: DesignComponents = NO_COMPONENTS,
): DesignDraft {
  const resolved = resolveDesign(spec, components);
  const facts = tokenFacts(spec.tokens);
  const sources = sourcesOf(resolved);
  const declared = spec.design;
  const design: SpecDesign = { ...declared };
  const spacing = spacingOf(resolved, sources, facts, declared?.spacing);
  const typography = typographyOf(resolved, sources, facts, declared?.typography);
  const actions = actionsOf(resolved, sources, declared?.actions);
  delete design.spacing;
  delete design.typography;
  delete design.actions;
  if (spacing !== undefined) design.spacing = spacing;
  if (typography !== undefined) design.typography = typography;
  if (actions !== undefined) design.actions = actions;
  return {
    design: Object.keys(design).length > 0 ? design : null,
    sources,
    missing: missingOf(sources, declared),
  };
}

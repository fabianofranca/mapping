import type { SpecDesign } from '../specDesign';
import { nameWords, tokenPurposeOf } from '../vocabulary';
import { isObject, walkObjects, type TokenFact, type TokenFacts } from './designInputs';
import type { DesignComponents, ResolvedTypography, TypeRole } from './resolveTypes';

// `typography.roles` (stage #3585, decision 16): the type roles and the text sizes. The first step that
// gives a result wins; every step is pure and none of them throws.

/** A number token whose name has one of these words is not a text size (decision 16). */
const NOT_A_SIZE = new Set([
  'weight',
  'height',
  'leading',
  'tracking',
  'spacing',
  'family',
]);

const readsAsType = (text: string | undefined): boolean =>
  text !== undefined && tokenPurposeOf(text) === 'type';

/** Is this number token a text size? A `<role>-size` that reads as type, or a type group's token. */
export function isTextSize(fact: TokenFact): boolean {
  if (fact.kind !== 'number' || fact.value === undefined || fact.value <= 0) return false;
  const words = nameWords(fact.name);
  if (words.includes('size')) return readsAsType(fact.name) || readsAsType(fact.group);
  return readsAsType(fact.group) && !words.some((word) => NOT_A_SIZE.has(word));
}

/** A number token of a declared group that is not a size (`body-weight`, `body-line-height`): not a role. */
const isCompanionNumber = (fact: TokenFact): boolean =>
  fact.kind === 'number' && nameWords(fact.name).some((word) => NOT_A_SIZE.has(word));

/** The role name of a number token: its name without the word `size` (`body-size` is `body`). */
export function roleNameOf(fact: TokenFact): string {
  if (fact.kind === 'composite') return fact.name;
  const parts = fact.name.split('-').filter((part) => part !== 'size');
  return parts.length > 0 ? parts.join('-') : fact.name;
}

function numberOf(facts: TokenFacts, name: string): number | undefined {
  const fact = facts.byName.get(name);
  return fact?.kind === 'number' ? fact.value : undefined;
}

function compositeRole(fact: TokenFact): TypeRole | undefined {
  const size = fact.fields.size;
  if (size === undefined) return undefined;
  const { lineHeight, weight } = fact.fields;
  return {
    name: fact.name,
    size,
    ...(lineHeight === undefined ? {} : { lineHeight }),
    ...(weight === undefined ? {} : { weight }),
    token: fact.name,
  };
}

function numberRole(fact: TokenFact, facts: TokenFacts): TypeRole | undefined {
  if (fact.value === undefined) return undefined;
  const name = roleNameOf(fact);
  const lineHeight = numberOf(facts, `${name}-line-height`);
  const weight = numberOf(facts, `${name}-weight`);
  return {
    name,
    size: fact.value,
    ...(lineHeight === undefined ? {} : { lineHeight }),
    ...(weight === undefined ? {} : { weight }),
    token: fact.name,
  };
}

/** The role of a token: a composite with a number `size`, or a number token (the size itself). */
function roleOf(fact: TokenFact | undefined, facts: TokenFacts): TypeRole | undefined {
  if (fact === undefined) return undefined;
  if (fact.kind === 'composite') return compositeRole(fact);
  return fact.kind === 'number' ? numberRole(fact, facts) : undefined;
}

/** Roles without repeats of a name (the first wins). */
function distinctRoles(roles: readonly (TypeRole | undefined)[]): TypeRole[] {
  const seen = new Set<string>();
  const out: TypeRole[] = [];
  for (const role of roles) {
    if (role === undefined || seen.has(role.name)) continue;
    seen.add(role.name);
    out.push(role);
  }
  return out;
}

const sizesOf = (roles: readonly TypeRole[]): number[] =>
  [...new Set(roles.map((role) => role.size))].sort((a, b) => a - b);

function fromRoles(
  roles: TypeRole[],
  source: 'declared' | 'tokens',
): ResolvedTypography | undefined {
  return roles.length > 0 ? { roles, sizes: sizesOf(roles), source } : undefined;
}

function declaredRoles(
  design: SpecDesign | undefined,
  facts: TokenFacts,
): ResolvedTypography | undefined {
  const raw = design?.typography?.roles;
  if (raw === undefined) return undefined;
  const facing = Array.isArray(raw)
    ? raw.map((name) => facts.byName.get(name))
    : (facts.groups.get(raw.$tokens) ?? []).filter((fact) => !isCompanionNumber(fact));
  return fromRoles(distinctRoles(facing.map((fact) => roleOf(fact, facts))), 'declared');
}

function tokenRoles(facts: TokenFacts): ResolvedTypography | undefined {
  const roles = facts.list.map((fact) => {
    if (fact.left) return undefined;
    if (fact.kind === 'composite') {
      return readsAsType(fact.name) || readsAsType(fact.group)
        ? compositeRole(fact)
        : undefined;
    }
    return isTextSize(fact) ? numberRole(fact, facts) : undefined;
  });
  return fromRoles(distinctRoles(roles), 'tokens');
}

/** The distinct `font.size` number literals of the `text` nodes: sizes only, no role. */
function componentSizes(components: DesignComponents): ResolvedTypography | undefined {
  const sizes = new Set<number>();
  for (const component of components.values()) {
    walkObjects(component.template, (node) => {
      if (node.type !== 'text' || !isObject(node.font)) return;
      const size = node.font.size;
      if (typeof size === 'number' && size > 0) sizes.add(size);
    });
  }
  if (sizes.size === 0) return undefined;
  return { roles: [], sizes: [...sizes].sort((a, b) => a - b), source: 'components' };
}

export function resolveTypography(
  design: SpecDesign | undefined,
  facts: TokenFacts,
  components: DesignComponents,
): ResolvedTypography {
  return (
    declaredRoles(design, facts) ??
    tokenRoles(facts) ??
    componentSizes(components) ?? { roles: [], sizes: [], source: 'unknown' }
  );
}

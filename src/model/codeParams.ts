// What the value of `code.<platform>.params` can say (formatVersion 16; stage #1079): a parameter
// name (`text`), a path (`colors.containerColor`: the `containerColor` argument of the factory of
// `calls.colors`) or a positional one (`#0`: the first unnamed argument). In a specialization
// older than 16 the value is opaque text (parameter name, JSON field name...): whoever interprets
// it checks the version first (`interpretsParamTargets`). Pure function, no browser.

import { isColorValue } from './specStyles';

/** The specialization version from which the value of `params` is interpreted. */
export const PARAM_TARGETS_FORMAT_VERSION = 16;

export type ParamTarget =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'path'; readonly call: string; readonly name: string }
  | { readonly kind: 'position'; readonly position: number };

const POSITION_RE = /^#(\d+)$/;

/** Interprets the value of a `params` (only valid in `formatVersion` 16 or later). */
export function paramTarget(value: string): ParamTarget {
  const position = POSITION_RE.exec(value);
  if (position?.[1] !== undefined)
    return { kind: 'position', position: Number(position[1]) };
  const dot = value.indexOf('.');
  if (dot > 0 && dot < value.length - 1) {
    return { kind: 'path', call: value.slice(0, dot), name: value.slice(dot + 1) };
  }
  return { kind: 'name', name: value };
}

/** Does the specialization of this version interpret path and positional in `params`? */
export function interpretsParamTargets(formatVersion: number): boolean {
  return formatVersion >= PARAM_TARGETS_FORMAT_VERSION;
}

/** The template (`{value}.dp`) with the value filled in; the value goes in as text. */
export const FORMAT_PLACEHOLDER = '{value}';

/**
 * The placeholder of a `color` field's `formats` template (`SPEC_VALUE_MAPPING_FORMAT_VERSION`): the six hex digits of
 * the value, upper case, without the `#` (`Color(0xFF{hex})` gives `Color(0xFF6750A4)`).
 */
export const HEX_PLACEHOLDER = '{hex}';

/**
 * The template with the value filled in. With `hex` (a `color` field of a version that reads `{hex}`), `{hex}` takes
 * the value's six hex digits in upper case; a value that is not a `#RRGGBB` color cannot be written that way and is
 * passed as is.
 */
export function applyFormat(
  template: string,
  value: string | number | boolean,
  hex = false,
): string {
  const text = String(value);
  if (!hex || !template.includes(HEX_PLACEHOLDER)) {
    return template.split(FORMAT_PLACEHOLDER).join(text);
  }
  if (!isColorValue(value)) return text;
  return template
    .split(HEX_PLACEHOLDER)
    .join(text.slice(1).toUpperCase())
    .split(FORMAT_PLACEHOLDER)
    .join(text);
}

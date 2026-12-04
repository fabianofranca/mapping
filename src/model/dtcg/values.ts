// DTCG values and the format's values, in both directions (FD2 reads them, FD3 will write them): colors,
// dimensions, font weights and font families. Pure functions, no browser or Node API.

import { parseFormatColor } from '../components/tokens';

/** A conversion that failed: the fixed reason goes to the import report. */
export type Conversion<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

const ok = <T>(value: T): Conversion<T> => ({ ok: true, value });
const fail = (reason: string): Conversion<never> => ({ ok: false, reason });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- colors ------------------------------------------------------------------------------------

const byte = (n: number): string =>
  Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');

/** `#rrggbb`, or `#rrggbbaa` when the alpha (0 to 1) is below 1. */
export function hexOf(r: number, g: number, b: number, alpha = 1): string {
  const body = `#${byte(r)}${byte(g)}${byte(b)}`;
  return alpha >= 1 ? body : `${body}${byte(alpha * 255)}`;
}

const DRAFT_COLOR = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\()/i;

/** Does the text look like a draft color (`#…` or `rgb(`/`rgba(`)? Used to infer the type of a bare string. */
export const looksLikeColor = (text: string): boolean => DRAFT_COLOR.test(text.trim());

/** A draft string color: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`. */
function draftColor(text: string): Conversion<string> {
  const value = text.trim();
  const rgba = DRAFT_COLOR.test(value) ? parseFormatColor(value) : undefined;
  return rgba === undefined
    ? fail(`color "${value}" is not a color form`)
    : ok(hexOf(rgba.r, rgba.g, rgba.b, rgba.a));
}

const channel = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** The sRGB components of a 2025.10 color object (`[r, g, b]`, 0 to 1), when it has them. */
function srgbComponents(
  raw: Record<string, unknown>,
): [number, number, number] | undefined {
  if (raw.colorSpace !== 'srgb' || !Array.isArray(raw.components)) return undefined;
  const [r, g, b] = (raw.components as unknown[]).map(channel);
  return r === undefined || g === undefined || b === undefined ? undefined : [r, g, b];
}

function objectColor(raw: Record<string, unknown>): Conversion<string> {
  const rgb = srgbComponents(raw);
  const alpha = raw.alpha === undefined ? 1 : channel(raw.alpha);
  if (rgb !== undefined && alpha !== undefined) {
    return ok(hexOf(rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, alpha));
  }
  if (typeof raw.hex === 'string') return draftColor(raw.hex);
  if (raw.colorSpace === 'srgb')
    return fail('the srgb color has invalid components or alpha');
  const space = typeof raw.colorSpace === 'string' ? raw.colorSpace : 'unknown';
  return fail(`color space "${space}" has no hex`);
}

/** A DTCG color (the 2025.10 object or a draft string) as `#rrggbb` or `#rrggbbaa`. */
export function colorFromDtcg(value: unknown): Conversion<string> {
  if (typeof value === 'string') return draftColor(value);
  return isObject(value)
    ? objectColor(value)
    : fail('the color is not a string or an object');
}

/** A literal color of the format as a 2025.10 `srgb` object (with its `hex`); `undefined` if it is not a color. */
export function colorToDtcg(color: string): Record<string, unknown> | undefined {
  const rgba = parseFormatColor(color);
  if (rgba === undefined) return undefined;
  const unit = (n: number): number => Math.min(1, Math.max(0, n));
  const round = (n: number): number => Math.round(unit(n / 255) * 1e4) / 1e4;
  return {
    colorSpace: 'srgb',
    components: [round(rgba.r), round(rgba.g), round(rgba.b)],
    ...(rgba.a < 1 ? { alpha: Math.round(unit(rgba.a) * 1e4) / 1e4 } : {}),
    hex: hexOf(rgba.r, rgba.g, rgba.b),
  };
}

// ---- dimensions --------------------------------------------------------------------------------

/** The size of a `rem` in px. */
export const REM_PX = 16;

const DIMENSION_TEXT = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i;

function pixels(value: unknown, unit: unknown): Conversion<number> {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail('the dimension has no numeric value');
  }
  if (unit === 'px') return ok(value);
  if (unit === 'rem') return ok(value * REM_PX);
  return fail(`unit "${typeof unit === 'string' ? unit : '?'}" is not px or rem`);
}

/** A DTCG dimension (`{ value, unit }` or a draft `"16px"`) in px. */
export function dimensionFromDtcg(value: unknown): Conversion<number> {
  if (isObject(value)) return pixels(value.value, value.unit);
  const match = typeof value === 'string' ? DIMENSION_TEXT.exec(value.trim()) : null;
  if (match === null)
    return fail('the dimension is not a { value, unit } object or a text like 16px');
  return pixels(Number(match[1]), match[2]);
}

/** Whether a dimension was written in `rem` (to report the conversion). */
export function isRem(value: unknown): boolean {
  if (isObject(value)) return value.unit === 'rem';
  return typeof value === 'string' && /rem\s*$/i.test(value);
}

/** px as a 2025.10 dimension. */
export function dimensionToDtcg(px: number): { value: number; unit: 'px' } {
  return { value: px, unit: 'px' };
}

// ---- font weights ------------------------------------------------------------------------------

/** The weight names of the DTCG table. */
export const WEIGHT_NAMES: Readonly<Record<string, number>> = {
  thin: 100,
  hairline: 100,
  'extra-light': 200,
  'ultra-light': 200,
  light: 300,
  normal: 400,
  regular: 400,
  book: 400,
  medium: 500,
  'semi-bold': 600,
  'demi-bold': 600,
  bold: 700,
  'extra-bold': 800,
  'ultra-bold': 800,
  black: 900,
  heavy: 900,
  'extra-black': 900,
  'ultra-black': 900,
};

/** A DTCG font weight (a number from 1 to 1000 or a name of the table) as a number. */
export function weightFromDtcg(value: unknown): Conversion<number> {
  if (typeof value === 'number') {
    return value >= 1 && value <= 1000
      ? ok(value)
      : fail(`font weight ${value} is not from 1 to 1000`);
  }
  const name =
    typeof value === 'string'
      ? value
          .trim()
          .toLowerCase()
          .replace(/[\s_]+/g, '-')
      : '';
  const weight = Object.hasOwn(WEIGHT_NAMES, name) ? WEIGHT_NAMES[name] : undefined;
  return weight === undefined
    ? fail('the font weight is not a number or a known name')
    : ok(weight);
}

/** A weight of the format as a DTCG font weight: the number itself (every name of the table is a number). */
export function weightToDtcg(weight: number): number {
  return weight;
}

// ---- font families -----------------------------------------------------------------------------

const quoteName = (name: string): string =>
  /\s/.test(name) && !/^["'].*["']$/.test(name) ? `"${name}"` : name;

/** A DTCG font family (a name or a list of names) as a CSS stack. */
export function familyFromDtcg(value: unknown): Conversion<string> {
  const names = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(names) || names.length === 0) {
    return fail('the font family is not a name or a list of names');
  }
  const clean = (names as unknown[]).map((n) => (typeof n === 'string' ? n.trim() : ''));
  if (clean.some((n) => n === '')) return fail('the font family has an empty name');
  return ok(clean.map(quoteName).join(', '));
}

/** A CSS stack as the list of its names (a quoted name loses its quotes). */
export function familyToDtcg(stack: string): string[] {
  return stack
    .split(',')
    .map((name) => name.trim().replace(/^(["'])(.*)\1$/, '$2'))
    .filter((name) => name !== '');
}

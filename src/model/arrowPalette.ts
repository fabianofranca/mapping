import { relativeLuminance, rgbOf } from './design/audit/colorMath';

// The arrow look outside the app canvas (stage #4306, MV1, decision 8): the canvas's arrow tokens as plain values, so
// the MCP drawings and the viewer draw an arrow like the canvas. The model cannot import `src/theme/`, so
// `tests/theme/arrowPalette.test.ts` checks every value here against the tokens: a canvas token that changes
// without this copy fails the test.

/** What an arrow is drawn with in one theme (light or dark). */
export interface ArrowPaletteEntry {
  /** The body and markers when the look has no color (`--cv-arrow`). */
  readonly stroke: string;
  /** The label text (`--cv-arrow-label`). */
  readonly label: string;
  /** The label chip's fill (`--cv-arrow-label-bg`). */
  readonly labelBg: string;
  /** The body's stroke width (`--size-arrow-stroke`). */
  readonly strokeWidth: number;
  /** The marker length (`--size-arrow-head`). */
  readonly headLength: number;
  /** The label's font (`--font-sans`), size, line height and weight (`--t-cv-name-*`). */
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: number;
  /** The chip's corner radius (`--radius-sm`). */
  readonly radius: number;
  /** Chip padding on each side of the text, the widest a chip goes and the border of a look with no color. */
  readonly labelPadding: number;
  readonly labelMaxWidth: number;
  readonly haloWidth: number;
}

const SHARED = {
  strokeWidth: 2,
  headLength: 10,
  fontFamily:
    'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  fontSize: 11,
  lineHeight: 16,
  fontWeight: 600,
  radius: 4,
  labelPadding: 4,
  labelMaxWidth: 200,
  haloWidth: 1,
} as const;

export const ARROW_PALETTE: {
  readonly light: ArrowPaletteEntry;
  readonly dark: ArrowPaletteEntry;
} = {
  light: {
    ...SHARED,
    stroke: '#0f766e',
    label: '#1b1f24',
    labelBg: 'rgba(255, 255, 255, 0.92)',
  },
  dark: {
    ...SHARED,
    stroke: '#5eead4',
    label: '#e8eaed',
    labelBg: 'rgba(28, 32, 39, 0.92)',
  },
};

/** A relative luminance below this is a dark background. */
const DARK_BELOW = 0.5;

/**
 * The entry for a drawn background: `dark` when its relative luminance is below 0.5, else `light`. `null` (a file, or
 * `none`) and a color that does not parse take `light`.
 */
export function paletteFor(background: string | null | undefined): ArrowPaletteEntry {
  const rgb = background == null ? undefined : rgbOf(background);
  if (rgb === undefined) return ARROW_PALETTE.light;
  return relativeLuminance(rgb) < DARK_BELOW ? ARROW_PALETTE.dark : ARROW_PALETTE.light;
}

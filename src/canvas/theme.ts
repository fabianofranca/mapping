// Canvas tokens read from the theme's CSS variables (no fixed design value
// in the code). The names in `--cv-*`, `--opacity-*`, `--t-cv-*` etc. come from
// `src/theme/tokens.ts`, the single source.

import { PERSON_COLORS, type PersonColor } from '../model/people';

/** Canvas text style (`--t-cv-*`): font and line height in screen px. */
export interface CanvasTextStyle {
  readonly size: number;
  readonly line: number;
  /** Numeric weight; Konva receives it in `fontStyle`. */
  readonly weight: number;
}

export interface CanvasTokens {
  // Markings and overlays (the same in both themes: they sit over the image).
  /** Marking line (default color, no color chosen for the image). */
  readonly line: string;
  /** Outline of lines, names and alerts. */
  readonly halo: string;
  /** Selection, handles, draft and drop target. */
  readonly select: string;
  /** Fill of the selection rectangle (Shift+drag). */
  readonly selectFill: string;
  /** Outline of the selected items that are not the primary one (multiple selection). */
  readonly selectSecondary: string;
  /** Invalid gesture. */
  readonly invalid: string;
  /** Dashed border of the canvas marking (no container, no container color). */
  readonly canvasMarking: string;
  /** Item that will be absorbed when the draw or resize is dropped: stroke and fill. */
  readonly absorb: string;
  readonly absorbFill: string;
  /** Alert (⚠) over the image. */
  readonly warning: string;
  readonly nameTag: string;
  readonly nameTagText: string;
  /** What comes in review (`cv-review-in`): the solid outline of the created, moved and resized, with no fill. */
  readonly reviewIn: string;
  /** What leaves in review (`cv-review-out`): the dashed outline of the removed and of the old rectangle of a moved one. */
  readonly reviewOut: string;
  /** Background of the review badges over the photo (`cv-badge`, proposal review). */
  readonly badge: string;
  /**
   * Component drawing (`RenderPalette`): image placeholder and its outline, the unknown
   * node, the fill and text of the missing-type box, and the slot opacity.
   */
  readonly component: {
    readonly placeholderFill: string;
    readonly placeholderLine: string;
    readonly failedLine: string;
    readonly unknownLine: string;
    readonly unknownFill: string;
    readonly slotOpacity: number;
    readonly labelFontSize: number;
    readonly labelFontFamily: string;
  };
  // Theme surfaces (card, image placeholder, labels).
  readonly surface: string;
  readonly card: string;
  readonly border: string;
  /** Control border (`--color-border-control`): the anchor's link line (R4). */
  readonly borderControl: string;
  readonly text: string;
  readonly textMuted: string;
  /** Alert as text over `surface`/`card` (the canvas `warning` color has no contrast there). */
  readonly warningText: string;
  readonly opacity: {
    /** Ghost of the quick review (the proposal drawn translucent over the canvas). */
    readonly ghost: number;
    /** Parents' context border in Hide mode. */
    readonly ancestor: number;
    /** Faded elements (e.g. padlock of a locked marking). */
    readonly inherited: number;
  };
  readonly fontFamily: string;
  readonly type: {
    readonly name: CanvasTextStyle;
    readonly image: CanvasTextStyle;
  };
  /** Visible side of the handle (screen px): `size-handle`. */
  readonly handleSize: number;
  /**
   * Level of detail (screen px): below `lodMinMarking` (width or height) only the border;
   * below `lodHideMarking` on both measures, nothing.
   */
  readonly lodMinMarking: number;
  readonly lodHideMarking: number;
  /** Radii (screen px): `sm` on the name label, `md` on the other rounded corners. */
  readonly radius: { readonly sm: number; readonly md: number };
  /** Arrow (v13): colors of stroke, selection and label; thicknesses and tip (screen px). */
  readonly arrow: {
    readonly stroke: string;
    readonly select: string;
    readonly label: string;
    readonly labelBg: string;
    readonly width: number;
    readonly widthSelected: number;
    readonly head: number;
  };
  /** Lock badge: background, stroke and side (screen px). */
  readonly lock: {
    readonly fill: string;
    readonly glyph: string;
    readonly size: number;
  };
  /** Thread pin (`cv-pin-*`): background by state, text, outline, ring and unread dot. */
  readonly pin: {
    readonly human: string;
    readonly agent: string;
    readonly resolved: string;
    readonly text: string;
    readonly halo: string;
    readonly selected: string;
    readonly unread: string;
    /**
     * Measures (screen px): height, side padding, state glyph, glyph-label gap and estimated
     * width per letter.
     */
    readonly height: number;
    readonly pad: number;
    readonly glyph: number;
    readonly glyphGap: number;
    readonly charWidth: number;
  };
  /** Layer marker pill (`cv-marker-*`, `size-cv-marker-*`; stage #5127): colors and measures (screen px). */
  readonly marker: {
    readonly fill: string;
    readonly text: string;
    readonly halo: string;
    readonly height: number;
    readonly pad: number;
    readonly glyph: number;
    readonly gap: number;
    readonly digit: number;
    /** `size-handle`: the pill's right end stays this far (plus `gap`) from the marking's right edge. */
    readonly handle: number;
  };
  /** Ring of a recognized long press: `color-accent` and the finger target `size-touch` (screen px). */
  readonly pressRing: { readonly color: string; readonly size: number };
  /**
   * Ring of the markings that mention or assign the current person (stage #4149, MN7): the width
   * (`size-cv-mention-ring`, screen px) and the person colors (`color-avatar-<name>`).
   */
  readonly mentionRing: {
    readonly width: number;
    readonly colors: Readonly<Record<PersonColor, string>>;
  };
  /** Arrival badge (`size-cv-arrival-*`, screen px): height, padding, gaps, name strip, width per letter. */
  readonly arrival: {
    readonly height: number;
    readonly pad: number;
    readonly gap: number;
    readonly gapBelow: number;
    readonly nameBand: number;
    readonly charWidth: number;
  };
}

/** Reads the value of a token by its `--` name (e.g. `--cv-line`). */
export type TokenReader = (name: string) => string;

function number(read: TokenReader, name: string): number {
  return Number.parseFloat(read(name));
}

function textStyle(read: TokenReader, name: string): CanvasTextStyle {
  return {
    size: number(read, `--${name}-size`),
    line: number(read, `--${name}-line`),
    weight: number(read, `--${name}-weight`),
  };
}

/** Builds the canvas tokens from a reader (the computed style, or another one, in the tests). */
export function canvasTokensFrom(read: TokenReader): CanvasTokens {
  return {
    line: read('--cv-line'),
    halo: read('--cv-halo'),
    select: read('--cv-select'),
    selectFill: read('--cv-select-fill'),
    selectSecondary: read('--cv-select-secondary'),
    invalid: read('--cv-invalid'),
    canvasMarking: read('--cv-canvas-marking'),
    absorb: read('--cv-absorb'),
    absorbFill: read('--cv-absorb-fill'),
    warning: read('--cv-warning'),
    nameTag: read('--cv-name-tag'),
    nameTagText: read('--cv-name-tag-text'),
    badge: read('--cv-badge'),
    reviewIn: read('--cv-review-in'),
    reviewOut: read('--cv-review-out'),
    component: {
      placeholderFill: read('--cv-component-placeholder'),
      placeholderLine: read('--cv-component-placeholder-line'),
      failedLine: read('--cv-component-image-failed'),
      unknownLine: read('--cv-component-unknown'),
      unknownFill: read('--cv-component-unknown-fill'),
      slotOpacity: number(read, '--opacity-slot'),
      labelFontSize: number(read, '--t-cv-image-size'),
      labelFontFamily: read('--font-sans'),
    },
    surface: read('--color-surface'),
    card: read('--color-card'),
    border: read('--color-border'),
    borderControl: read('--color-border-control'),
    text: read('--color-text'),
    textMuted: read('--color-text-muted'),
    warningText: read('--color-warning'),
    opacity: {
      ghost: number(read, '--opacity-ghost'),
      ancestor: number(read, '--opacity-ancestor'),
      inherited: number(read, '--opacity-inherited'),
    },
    fontFamily: read('--font-sans'),
    type: {
      name: textStyle(read, 't-cv-name'),
      image: textStyle(read, 't-cv-image'),
    },
    handleSize: number(read, '--size-handle'),
    lodMinMarking: number(read, '--size-lod-min-marking'),
    lodHideMarking: number(read, '--size-lod-hide-marking'),
    radius: { sm: number(read, '--radius-sm'), md: number(read, '--radius-md') },
    arrow: {
      stroke: read('--cv-arrow'),
      select: read('--cv-arrow-select'),
      label: read('--cv-arrow-label'),
      labelBg: read('--cv-arrow-label-bg'),
      width: number(read, '--size-arrow-stroke'),
      widthSelected: number(read, '--size-arrow-stroke-selected'),
      head: number(read, '--size-arrow-head'),
    },
    lock: {
      fill: read('--cv-lock'),
      glyph: read('--cv-lock-glyph'),
      size: number(read, '--size-lock-badge'),
    },
    pin: {
      human: read('--cv-pin-human'),
      agent: read('--cv-pin-agent'),
      resolved: read('--cv-pin-resolved'),
      text: read('--cv-pin-text'),
      halo: read('--cv-pin-halo'),
      selected: read('--cv-pin-selected'),
      unread: read('--cv-pin-unread'),
      height: number(read, '--size-cv-pin-height'),
      pad: number(read, '--size-cv-pin-pad'),
      glyph: number(read, '--size-cv-pin-glyph'),
      glyphGap: number(read, '--size-cv-pin-glyph-gap'),
      charWidth: number(read, '--size-cv-pin-char'),
    },
    marker: {
      fill: read('--cv-marker-bg'),
      text: read('--cv-marker-text'),
      halo: read('--cv-marker-halo'),
      height: number(read, '--size-cv-marker-height'),
      pad: number(read, '--size-cv-marker-pad'),
      glyph: number(read, '--size-cv-marker-glyph'),
      gap: number(read, '--size-cv-marker-gap'),
      digit: number(read, '--size-cv-marker-digit'),
      handle: number(read, '--size-handle'),
    },
    pressRing: { color: read('--color-accent'), size: number(read, '--size-touch') },
    mentionRing: {
      width: number(read, '--size-cv-mention-ring'),
      colors: Object.fromEntries(
        PERSON_COLORS.map((name) => [name, read(`--color-avatar-${name}`)]),
      ) as Record<PersonColor, string>,
    },
    arrival: {
      height: number(read, '--size-cv-arrival-height'),
      pad: number(read, '--size-cv-arrival-pad'),
      gap: number(read, '--size-cv-arrival-gap'),
      gapBelow: number(read, '--size-cv-arrival-gap-below'),
      nameBand: number(read, '--size-cv-arrival-name-band'),
      charWidth: number(read, '--size-cv-arrival-char'),
    },
  };
}

export function readCanvasTokens(
  root: HTMLElement = document.documentElement,
): CanvasTokens {
  const style = getComputedStyle(root);
  return canvasTokensFrom((name) => style.getPropertyValue(name).trim());
}

/**
 * Calls `onChange` when the effective theme changes: a manual switch (`data-theme` on
 * <html>) or a change in the system theme.
 */
export function watchTheme(
  onChange: () => void,
  root: HTMLElement = document.documentElement,
): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
  media?.addEventListener('change', onChange);
  return () => {
    observer.disconnect();
    media?.removeEventListener('change', onChange);
  };
}

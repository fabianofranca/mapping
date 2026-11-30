/**
 * The units of a text for the text operations (`$length`, `$charAt`, `$slice`; decision 3 of #3288): grapheme
 * clusters, as a person counts characters ("e" + U+0301 is one, and so are a family emoji and a flag). Pure, no
 * browser API: `Intl.Segmenter` is an ECMAScript built-in that the browser and Node share. Where it does not
 * exist (checked at run time), the units are the code points.
 */

interface GraphemeSegmenter {
  segment(text: string): Iterable<{ segment: string }>;
}

let segmenter: GraphemeSegmenter | null | undefined;

/** One `Intl.Segmenter` with a fixed locale (the split does not depend on the host's language), created on first use; `null` when the host has none. */
function graphemeSegmenter(): GraphemeSegmenter | null {
  if (segmenter !== undefined) return segmenter;
  const Ctor = (
    Intl as unknown as {
      Segmenter?: new (
        locale: string,
        options: { granularity: 'grapheme' },
      ) => GraphemeSegmenter;
    }
  ).Segmenter;
  segmenter =
    typeof Ctor === 'function' ? new Ctor('en', { granularity: 'grapheme' }) : null;
  return segmenter;
}

/** The text split into its units (grapheme clusters, or code points without `Intl.Segmenter`). */
export function textUnits(text: string): string[] {
  const seg = graphemeSegmenter();
  if (seg === null) return Array.from(text);
  return Array.from(seg.segment(text), (part) => part.segment);
}

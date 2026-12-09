import type { z } from 'zod';
import { addSpecIssue, specMsg } from './specIssueCode';

// `arrows` on an annotation type (`formatVersion` 36, stage #4150, RN3): the look of every arrow that leaves or
// reaches a marking of the type, for any library: `{ "line"?: "solid" | "dashed", "end"?: "arrow" | "dot" |
// "none" }` with at least one key. Drawing only, so it is outside the version contract. The shape and the
// checks live here; `spec.ts` gives the key and the call, `arrowLook.ts` reads it. No browser APIs: reusable by the
// MCP server.

/** First `formatVersion` of `arrows` on a type. */
export const ARROWS_VERSION = 36;

export const ARROW_LINES = ['solid', 'dashed'] as const;
export const ARROW_ENDS = ['arrow', 'dot', 'none'] as const;
/** The stroke of the arrow's body. */
export type ArrowLine = (typeof ARROW_LINES)[number];
/** What the `to` end draws: the head, a dot or nothing. */
export type ArrowEndLook = (typeof ARROW_ENDS)[number];

/** `arrows` as declared on a type (each key optional, at least one). */
export interface SpecArrows {
  line?: ArrowLine;
  end?: ArrowEndLook;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

type Path = (string | number)[];

/** The `line` and `end` values of the look, each at its own path. */
function checkValues(
  look: Record<string, unknown>,
  base: Path,
  ctx: z.RefinementCtx,
): void {
  if (look.line !== undefined && !ARROW_LINES.includes(look.line as ArrowLine)) {
    addSpecIssue(ctx, [...base, 'line'], specMsg('spec.arrowsLineInvalid'));
  }
  if (look.end !== undefined && !ARROW_ENDS.includes(look.end as ArrowEndLook)) {
    addSpecIssue(ctx, [...base, 'end'], specMsg('spec.arrowsEndInvalid'));
  }
}

/** The shape of the look: an object with `line` and/or `end` and nothing else. */
function checkShape(look: unknown, base: Path, ctx: z.RefinementCtx): void {
  if (!isRecord(look)) return addSpecIssue(ctx, base, specMsg('spec.arrowsShape'));
  const keys = Object.keys(look);
  if (keys.length === 0) return addSpecIssue(ctx, base, specMsg('spec.arrowsEmpty'));
  for (const key of keys) {
    if (key !== 'line' && key !== 'end') {
      addSpecIssue(ctx, [...base, key], specMsg('spec.arrowsKeyUnknown', { key }));
    }
  }
  checkValues(look, base, ctx);
}

/** What `checkArrows` reads from a specialization. */
export interface ArrowsHost {
  readonly formatVersion: number;
  readonly layers: readonly {
    readonly annotationTypes: readonly {
      readonly arrows?: unknown;
      readonly appliesTo?: readonly string[] | undefined;
    }[];
  }[];
}

/**
 * Validates `arrows` on the types: only from `ARROWS_VERSION` (before it, `only allowed with formatVersion N` at the
 * key, even for an empty object), the shape and the values, and not on an arrow-only type (it has no marking).
 */
export function checkArrows(spec: ArrowsHost, ctx: z.RefinementCtx): void {
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.arrows === undefined) return;
      const base: Path = ['layers', li, 'annotationTypes', ti, 'arrows'];
      if (spec.formatVersion < ARROWS_VERSION) {
        return addSpecIssue(
          ctx,
          base,
          specMsg('spec.onlyFormat', { version: String(ARROWS_VERSION) }),
        );
      }
      checkShape(type.arrows, base, ctx);
      if (type.appliesTo !== undefined && !type.appliesTo.includes('marking')) {
        addSpecIssue(ctx, base, specMsg('spec.arrowOnlyNoArrows'));
      }
    });
  });
}

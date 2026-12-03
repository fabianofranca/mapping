import type { ComponentFile } from '../components/componentFormat';
import type { Spec } from '../spec';

// The shapes of the library values `resolveDesign` gives (stage #3585, decisions 15 and 16). Pure data, no
// browser API: the MCP server reuses them.

/**
 * Where a value came from (decision 15). #3587 cites the same six words: `declared` (the `design`
 * section), `tokens`, `components` and `types` (inferred from the library), `default` (the neutral default
 * of the guide) and `unknown` (nothing found, and the guide has no default).
 */
export const DESIGN_SOURCES = [
  'declared',
  'tokens',
  'components',
  'types',
  'default',
  'unknown',
] as const;
export type DesignSource = (typeof DESIGN_SOURCES)[number];

/** The parts of a specialization that `resolveDesign` reads. */
export type DesignSpec = Pick<Spec, 'tokens' | 'design' | 'layers'>;

/** The parts of a parsed component file that the inference reads. */
export type DesignComponent = Pick<ComponentFile, 'sizing' | 'template'>;

/** The parsed component file of each type that has one, by type id. It may be empty. */
export type DesignComponents = ReadonlyMap<string, DesignComponent>;

/** A number, with the token that gave it when it came from a token. */
export interface ScaleStep {
  readonly value: number;
  readonly token?: string;
}

export interface ResolvedScale {
  /** Ascending, without repeats. */
  readonly steps: readonly ScaleStep[];
  /** Only on the default. */
  readonly base?: number;
  readonly source: DesignSource;
}

/**
 * The screen margin: one value for every container (`value`), a value per class of the set `by`
 * (`values`; a class left out uses the default by width), or neither (the default by width).
 */
export interface ResolvedScreenMargin {
  readonly source: DesignSource;
  readonly value?: ScaleStep;
  readonly by?: string;
  readonly values?: Readonly<Record<string, ScaleStep>>;
}

export interface TypeRole {
  readonly name: string;
  readonly size: number;
  readonly lineHeight?: number;
  readonly weight?: number;
  /** The token the role comes from. */
  readonly token: string;
}

export interface ResolvedTypography {
  readonly roles: readonly TypeRole[];
  /** The distinct sizes, ascending. */
  readonly sizes: readonly number[];
  readonly source: DesignSource;
}

/** A type that is a primary action, and the field values that make it one (every key must match). */
export interface PrimaryAction {
  readonly type: string;
  readonly where?: Readonly<Record<string, readonly string[]>>;
}

export interface ResolvedActions {
  readonly primary: readonly PrimaryAction[];
  readonly source: DesignSource;
}

/** The four values of a library, each with its `source` (decision 15). */
export interface ResolvedDesign {
  readonly spacing: {
    readonly scale: ResolvedScale;
    readonly screenMargin: ResolvedScreenMargin;
  };
  readonly typography: ResolvedTypography;
  readonly actions: ResolvedActions;
}

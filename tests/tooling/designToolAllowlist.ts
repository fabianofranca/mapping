// Exceptions of the design-tool guard (decisions 2 and 8 of stage #3816). The repository says
// "a design tool" and uses neutral example values (`design-tool`); a design tool's name stays
// only in the example of `docs/SIGNATURE-FORMAT.md`, which leaves in stage #5492 (phase D2). Each entry
// has a reason, and an entry that exempts nothing fails `tests/tooling/designToolGuard.test.ts`,
// so the list cannot rot.

/** A whole file or folder (a path ending in `/`) that may name a design tool. */
export interface PathException {
  readonly path: string;
  readonly reason: string;
}

/** The lines of a file that match `pattern` may name a design tool. */
export interface LineException {
  readonly path: string;
  readonly pattern: RegExp;
  readonly reason: string;
}

/** Out of the guard's scope: never scanned. */
export const DESIGN_TOOL_SKIPPED: readonly PathException[] = [
  {
    path: 'tests/',
    reason:
      "tests and fixtures are outside the guard (owner's decision P5): the other test files keep their `system` values and comments",
  },
  {
    path: 'changelog/',
    reason: 'the history of the releases keeps the names as they were written',
  },
  {
    path: 'docs/design-system/',
    reason: 'the design-system records are history and keep the names as written',
  },
  {
    path: 'mappings-workspace/',
    reason:
      'project data of the Mapping projects that design this app, not repository text',
  },
];

export const DESIGN_TOOL_PATHS: readonly PathException[] = [];

export const DESIGN_TOOL_LINES: readonly LineException[] = [
  {
    path: 'docs/SIGNATURE-FORMAT.md',
    pattern: /^## Example: a Figma component \(`figma` extractor\)$/,
    reason:
      'the heading of the extractor example, kept so that its anchor does not change (decision 2)',
  },
  {
    path: 'docs/SIGNATURE-FORMAT.md',
    pattern: /^\s*"system": "figma",$|"extractor": "mapping-signature\/figma@1"/,
    reason:
      "the extractor example's sheet: its `system` and its extractor id (decision 2)",
  },
];

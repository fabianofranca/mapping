// Exceptions of the design-tool guard (decisions 2 and 8 of stage #3816). The repository says
// "a design tool" and uses neutral example values (`design-tool`); a design tool's name stays
// only in the places of the signature extractor's reader, which is a real feature. Each entry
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

export const DESIGN_TOOL_PATHS: readonly PathException[] = [
  {
    path: 'signature/',
    reason:
      "the signature extractor's own folder: the design reader (`figma`), its registry, request, help and README (decision 2)",
  },
];

const READER_COMMAND = /mapping-signature\.mjs figma --file/;
const READER_REASON =
  "the line with the extractor's design reader command, the one place of this file that names it (decision 2)";

export const DESIGN_TOOL_LINES: readonly LineException[] = [
  { path: 'docs/AGENT-GUIDE.md', pattern: READER_COMMAND, reason: READER_REASON },
  {
    path: '.agents/skills/spec-author/SKILL.md',
    pattern: READER_COMMAND,
    reason: READER_REASON,
  },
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
  {
    path: 'docs/MCP.md',
    pattern: /^\*\*Signature extractor \(optional\)\.\*\*/,
    reason: 'the extractor\'s line of "Installation" (decision 2)',
  },
  {
    path: 'docs/MCP.md',
    pattern:
      /^`mapping-signature\.mjs` \(code in `signature\/`\) reads|^node tools\/mapping-signature\.mjs figma |^- \*\*Figma:\*\* `--file`/,
    reason:
      'the extractor part of "Tools": the readers sentence, the command line and the reader\'s bullet (decision 2)',
  },
  {
    path: 'docs/MCP.md',
    pattern: /^\| `mapping-signature\.mjs` .*Figma/,
    reason: 'the `mapping-signature.mjs` row of the Release table (decision 2)',
  },
  {
    path: 'docs/TESTING.md',
    pattern: /^\| R26\.\d+ \|/,
    reason: "the rows of script R26, which tests the extractor's readers (decision 2)",
  },
  {
    path: 'docs/TESTING.md',
    pattern:
      /^\| 28 \| R26 — |^\*\*What it covers:\*\* the Import the parameters by signature stage/,
    reason: 'R26\'s row of "Start here" and its "What it covers" paragraph (decision 2)',
  },
];

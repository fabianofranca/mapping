import type { ModelErrorCode } from '../src/model';

/**
 * Registry of the server's own error codes (the ones that appear in `new ToolError('…'`).
 * Every code here is documented in `docs/AGENT-GUIDE.md` ("Errors") or `docs/MCP.md`, and
 * every code here is used in `mcp/**` (`tests/mcp/errorCodes.test.ts`). Some repeat the
 * name of a `ModelErrorCode` (`not-found`, `invalid-name`…): the name is the contract with
 * agents and does not change; the documentation explains the contexts.
 */
export const MCP_ERROR_CODES = [
  'alias-unavailable',
  'already-exists',
  'ambiguous-image',
  'ambiguous-layer',
  'ambiguous-path',
  'ambiguous-project',
  'ambiguous-ref',
  'ambiguous-type',
  'anchor-not-found',
  'arrow',
  'cancelled',
  'canvas-marking',
  'change-frozen',
  'change-not-found',
  'commit-not-found',
  'container-without-file',
  'dtcg-invalid',
  'duplicate-alias',
  'duplicate-icon-pack',
  'duplicate-style-name',
  'empty-message',
  'encode-failed',
  'file-too-large',
  'format-not-found',
  'git-unavailable',
  'icons-not-declared',
  'image-exists',
  'image-file-missing',
  'image-too-large',
  'invalid-alias',
  'invalid-anchor',
  'invalid-arguments',
  'invalid-base64',
  'invalid-batch',
  'invalid-image',
  'invalid-image-source',
  'invalid-library',
  'invalid-name',
  'invalid-path',
  'invalid-project',
  'invalid-proposal',
  'invalid-ref',
  'invalid-ref-value',
  'invalid-spec',
  'invalid-thread',
  'invalid-title',
  'invalid-value',
  'layer-required',
  'library-in-project',
  'marking-outside-image',
  'merge-proposal',
  'message-too-long',
  'missing-query',
  'nested-project',
  'no-changes',
  'not-a-file',
  'not-a-repository',
  'not-found',
  'not-open',
  'nothing-to-change',
  'outside-roots',
  'package-too-large',
  'page-not-found',
  'path-not-found',
  'perspective-not-found',
  'platform-not-declared',
  'plugin-failed',
  'plugin-limit',
  'plugin-output-invalid',
  'plugin-timeout',
  'project-mismatch',
  'project-not-found',
  'project-not-in-commit',
  'proposal-applied',
  'proposal-not-applicable',
  'proposal-not-found',
  'read-only',
  'region-outside-container',
  'revise-unsupported',
  'revision-conflict',
  'root-not-in-perspective',
  'root-required',
  'signature-invalid',
  'signature-mismatch',
  'spec-already-applied',
  'spec-missing-migrations',
  'spec-unavailable',
  'stale-thread',
  'thread-not-found',
  'thread-resolved',
  'type-not-found',
  'unknown-alias',
  'unknown-field',
  'unknown-icon',
  'unknown-platform',
  'unknown-root',
  'unknown-style',
  'unknown-tag',
  'unknown-type',
  'unsupported-image',
  'variant-not-found',
  'wrong-kind',
] as const;

export type McpErrorCode = (typeof MCP_ERROR_CODES)[number];

/** Code of a tool failure: one of the server's or a model rule's (`modelErrors.ts`). */
export type ToolErrorCode = McpErrorCode | ModelErrorCode;

/** Expected error of a tool: becomes an `isError` response with the code and details, without bringing the server down. */
export class ToolError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'ToolError';
  }

  toJSON(): { error: Record<string, unknown> } {
    return { error: { code: this.code, message: this.message, ...this.details } };
  }
}

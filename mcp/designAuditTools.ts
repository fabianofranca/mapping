import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { DESIGN_CHECKS } from '../src/model';
import { MUST_SHOULD_SENTENCE } from '../src/model/design/guideText';
import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  auditContainerTool,
  type OnDiskContainer,
} from './designAudit';
import type { Roots } from './paths';

// The registration of `audit_container` (stage #3587, DA5, decision 18). The preview arguments, the drawing mode and
// the reference are the ones `render_container` takes: `tools.ts` hands over the same schema objects.

type Json = Record<string, unknown>;

export interface DesignAuditToolDeps {
  readonly roots: Roots;
  readonly respond: (produce: () => Promise<Json>) => Promise<CallToolResult>;
  readonly refArg: z.ZodTypeAny;
  readonly optionalProjectArg: z.ZodTypeAny;
  /** `proposal`, `operations` and `operationsFile`, as `render_container` takes them. */
  readonly previewArgs: Record<string, z.ZodTypeAny>;
  readonly drawingModeArg: z.ZodTypeAny;
  /** The sentence of `render_container` that says what the preview arguments do. */
  readonly previewNote: string;
  readonly onDisk: (ref: string, project: string | undefined) => Promise<OnDiskContainer>;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const CODES = DESIGN_CHECKS.map((c) => c.code).join(', ');

export function registerDesignAuditTools(
  server: McpServer,
  deps: DesignAuditToolDeps,
): void {
  const { roots, respond, onDisk } = deps;
  server.registerTool(
    'audit_container',
    {
      description:
        `The design audit of a container: what the screen measures against the design guide (\`get_design_guidance\`). It checks, in component units, ${DESIGN_CHECKS.length} things, each tied to one rule id of the guide: ${CODES}. Each finding carries its check, the rule, the severity (\`must\` or \`should\`, the rule's), the markings it is about as \`[{ ref, name }]\`, what was \`measured\` and what the rule \`expected\`, the \`basis\` (where the library value came from: \`declared\`, \`tokens\`, \`components\`, \`types\` or \`default\`) and a \`hint\` to fix it; \`skipped\` lists what did not run and why (\`no-instances\`, \`off\` or \`not-audited\` by the library with its reason, \`unknown-input\`, \`backdrop-unknown\`). Only component instances are audited, never an observation marking. It writes nothing. On a mirror container only its own markings are audited, over the original's background; the original's findings are not repeated (audit the original for them). ` +
        `${deps.previewNote} The answer then carries \`preview\`, and \`alias\` and \`provisional\` for what the batch creates, as render_container does; \`ref\` must be a container (another reference gets the error render_container gives). ` +
        'Drawing modes: with no `drawingMode`, the contrast check reads the container\'s effective mode and, for each declared axis, each other entry of that axis (the other axes as they are), so a library with a light and a dark theme is checked in both with one call; `drawingModes` lists what was read and a `contrast-low` finding lists the modes it fails in. With `drawingMode` (a map axis → entry, or an entry such as "dark") only that mode is read. Geometry and text sizes are read once. ' +
        `\`checks\` narrows the audit to some of the codes (an unknown code is \`invalid-arguments\` with the list). \`limit\` is 1 to ${MAX_LIMIT} (default ${DEFAULT_LIMIT}): \`findings\` holds the first \`limit\` in order (\`must\` first, then the order of the checks, then the drawing), \`more\` counts the rest and \`counts\` covers every finding. A container with no instance answers with no finding and the \`no-instances\` skip, never an error. ${MUST_SHOULD_SENTENCE} It gives the findings of a screen, also of a batch or an open proposal, before the person sees it.`,
      inputSchema: {
        ref: deps.refArg,
        project: deps.optionalProjectArg,
        ...deps.previewArgs,
        drawingMode: deps.drawingModeArg,
        checks: z
          .array(z.string())
          .optional()
          .describe(`Only these checks: ${CODES}. Default: all.`),
        limit: z
          .number()
          .optional()
          .describe(
            `Most findings returned: a whole number from 1 to ${MAX_LIMIT} (default ${DEFAULT_LIMIT}).`,
          ),
      },
      annotations: READ_ONLY,
    },
    (args, extra) =>
      respond(() =>
        auditContainerTool(
          roots,
          Date.now,
          args as Parameters<typeof auditContainerTool>[2],
          onDisk,
          extra.signal,
        ),
      ),
  );
}

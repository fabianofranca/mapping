import { z } from 'zod';

// The answer of `plan_changes`, `propose_changes` and `revise_proposal` (stage #4002, B2, decisions 15 to 17): compact by
// default, `detail: "full"` for the whole report. The view is applied at the tool boundary, so `batchReport` and the
// functions that call it keep the full report (and so do their tests); a refused proposal answers compact too.

export type BatchDetail = 'compact' | 'full';

/** The `detail` argument of the three batch tools. */
export const detailArg = z
  .enum(['compact', 'full'])
  .optional()
  .describe(
    'Size of the answer. `compact` (default): everything you act on (`errors`, `issues`, `warnings`, `design`, `summary`, `changes`, `aliases`, `counts`) and `notices` as `{ new: <count> }`; `omitted` lists each part left out with its bytes (`created`, the notices, and the `added`, `changed` and `dropped` of `revise_proposal`). `full`: the whole report, with those parts, plus `aliases`.',
  );

type Json = Record<string, unknown>;

/** The size in bytes of a part of the answer, as it travels. */
const bytesOf = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');

/**
 * `aliases`: each alias declared with `as` in the batch → the reference of what it created (`ref`, or `id` and `name` for
 * a kind with no reference: a layer, page, perspective, style, icon pack or tag, with its `kind`), the operation (`op`) and the tree
 * `node` when it came from one.
 */
export function aliasesOf(created: unknown): Json {
  const aliases: Json = {};
  if (!Array.isArray(created)) return aliases;
  for (const item of created as Json[]) {
    const alias = item.alias;
    if (typeof alias !== 'string') continue;
    // The reference says its kind (`i`, `m`, `a`); a kind with no reference says its own.
    aliases[alias] = {
      ...(item.ref === undefined
        ? { kind: item.kind, id: item.id, name: item.name }
        : { ref: item.ref }),
      op: item.op,
      ...(item.node === undefined ? {} : { node: item.node }),
    };
  }
  return aliases;
}

/** The per-change lists of `revise_proposal` (stage #5393, C1): the compact answer keeps `counts` and leaves them out. */
const REVISION_LISTS = ['added', 'changed', 'dropped'] as const;

/** The parts the compact answer leaves out, each with its bytes in the full one. */
function omittedParts(
  created: unknown,
  notices: unknown,
  lists: Json,
): { part: string; bytes: number }[] {
  const omitted: { part: string; bytes: number }[] = [];
  if (Array.isArray(created) && created.length > 0) {
    omitted.push({ part: 'created', bytes: bytesOf(created) });
  }
  if (noticeCount(notices) > 0)
    omitted.push({ part: 'notices', bytes: bytesOf(notices) });
  for (const part of REVISION_LISTS) {
    if (lists[part] !== undefined) omitted.push({ part, bytes: bytesOf(lists[part]) });
  }
  return omitted;
}

/** The number of notices of `notices.new`; 0 when there is no list. */
function noticeCount(notices: unknown): number {
  const entries = (notices as { new?: unknown } | undefined)?.new;
  return Array.isArray(entries) ? entries.length : 0;
}

/** The view of the report the agent asked for. `full` is the report itself. */
export function batchAnswer(report: Json, detail: BatchDetail | undefined): Json {
  if (detail === 'full') return report;
  const { created, notices, membership, added, changed, dropped, ...kept } = report;
  const omitted = omittedParts(created, notices, { added, changed, dropped });
  return {
    ...kept,
    ...(notices === undefined ? {} : { notices: { new: noticeCount(notices) } }),
    ...(Array.isArray(membership) && membership.length > 0 ? { membership } : {}),
    ...(omitted.length > 0 ? { omitted } : {}),
  };
}

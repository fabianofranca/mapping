import { packageDirOf, proposalDir, type Proposal } from '../src/model';

// The library package a proposal brings (`specs/<folder>` in the proposal folder), shared by the preview over a proposal
// (`mcp/renderPreview.ts`) and `revise_proposal` (`mcp/proposalRevise.ts`): both read that package's components, fonts
// and images from the proposal folder, so a revision measures and resolves what the preview draws (stage #4002, decision 10).

/** The package folders (`specs/<folder>`) that the proposal brings or replaces. */
export function packageDirsOf(proposal: Proposal): Set<string> {
  const dirs = new Set<string>();
  for (const c of proposal.changes) {
    if (c.entity !== 'specialization' || c.kind === 'remove') continue;
    const file = (c.to as { file?: unknown } | null)?.file;
    const dir = typeof file === 'string' ? packageDirOf(file) : null;
    if (dir !== null) dirs.add(dir);
  }
  return dirs;
}

/** Where a component file is read: in the proposal folder when the proposal brings its package. */
export function componentPath(proposal: Proposal) {
  const dirs = packageDirsOf(proposal);
  if (dirs.size === 0) return undefined;
  return (path: string): string => {
    const dir = packageDirOf(path);
    return dir !== null && dirs.has(dir) ? `${proposalDir(proposal.id)}/${path}` : path;
  };
}

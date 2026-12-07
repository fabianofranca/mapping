import { clearRecentCodes } from './itemRef';
import { clearRecentNature } from './nature';
import { clearRecentIndexes } from './projectIndex';
import { clearRecentStructures } from './settleStructureDerive';

/**
 * Empties every "recent versions" ring of the model, so the project a session closes stops being reachable from the
 * modules' state (stage #4157, CM5, decision 14). The rings hold strong references on purpose (a batch's intermediate
 * versions would otherwise stay alive until the batch ends), so only the caller that knows a project is gone can
 * release them: the app, when a project closes or another one opens. The MCP never calls it. The next version is built
 * in full and the one after it derives again.
 */
export function releaseRecentProjects(): void {
  clearRecentIndexes();
  clearRecentCodes();
  clearRecentNature();
  clearRecentStructures();
}

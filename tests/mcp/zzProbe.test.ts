import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject } from '../../mcp/projects';
import { projectIssuesWithDrawings } from '../../mcp/drawings';
it('probe', async () => {
  const roots = new Roots(['/home/user/mapping/examples']);
  const loaded = await loadProject(roots, await findProject(roots, 'full-example'));
  const out: string[] = [];
  for (const [id, iss] of projectIssuesWithDrawings(loaded)) {
    const a = loaded.project.annotations.find((x) => x.id === id);
    out.push(`${JSON.stringify(a?.values).slice(0, 60)} ${iss.map((i) => i.code).join(',')}`);
  }
  writeFileSync('/tmp/claude-0/-home-user-mapping/c8641f1d-2dad-5b91-8386-a8bca6e6b219/scratchpad/issues.txt', 'n\n' + out.join('\n'));
});

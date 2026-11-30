import { it } from 'vitest';
import { computeChanges, patchProject, perspectiveValue } from '../../src/model';
import { emptyProject } from './fixtures';
import { int, perspectiveBaseProject, perspectiveOp, rng } from './proposalFuzzSupport';
import { writeFileSync } from 'node:fs';
const out: unknown[] = [];
it('dbg', () => {
  const r = rng(2802);
  for (let batch = 0; batch < 42; batch++) {
    const base = perspectiveBaseProject(r, emptyProject());
    let n = 0;
    const nextId = () => `${n++}`;
    let after = base;
    for (let i = 0, ops = 1 + int(r, 6); i < ops; i++) after = perspectiveOp(after, r, nextId);
    if (batch !== 41) continue;
    const changes = computeChanges(base, after);
    const applied = patchProject(base, changes);
    out.push('BASE', JSON.stringify(base.perspectives.map(perspectiveValue)));
    out.push('AFTER', JSON.stringify(after.perspectives.map(perspectiveValue)));
    out.push('APPLIED', JSON.stringify(applied.project.perspectives.map(perspectiveValue)), applied.problems);
    out.push(JSON.stringify(changes.filter(c=>c.entity!=='marking'||true).map(c=>[c.entity,c.kind,c.entityId,c.field,c.from,c.to])));
  }
});
it('w',()=>{writeFileSync('/tmp/claude-0/dbg.txt', out.map(o=>typeof o==='string'?o:JSON.stringify(o)).join('\n'));});

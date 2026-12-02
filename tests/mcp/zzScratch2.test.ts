import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { projectIndex } from '../../src/model';
import { buildLargeProject } from '../model/largeProject';
const log = (...a: unknown[]) => appendFileSync('/tmp/claude-0/scratch/log.txt', a.join(' ') + '\n');
it('idx', () => {
  const p = buildLargeProject({ images: 400 });
  log('markings', p.markings.length, 'annotations', p.annotations.length);
  for (let i = 0; i < 3; i++) {
    const q = { ...p };
    const t = performance.now();
    projectIndex(q);
    log('buildIndex ms', (performance.now() - t).toFixed(1));
  }
});

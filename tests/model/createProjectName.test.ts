import { describe, expect, it } from 'vitest';
import { createProject } from '../../src/model';

describe('createProject: name', () => {
  it('an empty name after trim throws invalid-name, like renameProject', () => {
    for (const name of ['', '   ', '\t\n']) {
      expect(() => createProject({ name, now: 'now' })).toThrow(
        expect.objectContaining({ code: 'invalid-name' }),
      );
    }
  });

  it('a name with text is trimmed', () => {
    const p = createProject({ name: '  House  ', now: 'now' });
    expect(p.project.name).toBe('House');
  });

  it('a new project has no layer', () => {
    expect(createProject({ name: 'House', now: 'now' }).layers).toEqual([]);
  });
});

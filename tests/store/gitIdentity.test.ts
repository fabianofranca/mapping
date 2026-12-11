import { beforeEach, describe, expect, it } from 'vitest';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import {
  GIT_AUTHOR_KEY,
  FALLBACK_IDENTITY,
  reflogIdentity,
} from '../../src/store/gitIdentity';
import { writeSetting } from '../../src/utils/safeStorage';

const NONE = { userName: null, userEmail: null };

beforeEach(() => {
  localStorage.clear();
  clearIdentity();
});

describe('reflogIdentity', () => {
  it('prefers the repository config when both name and email are set', () => {
    writeSetting(GIT_AUTHOR_KEY, JSON.stringify({ name: 'B', email: 'b@x.y' }));
    expect(reflogIdentity({ userName: 'Ana', userEmail: 'ana@x.y' })).toEqual({
      name: 'Ana',
      email: 'ana@x.y',
    });
  });

  it('ignores a config with only one of the two', () => {
    expect(reflogIdentity({ userName: 'Ana', userEmail: null })).toEqual(
      FALLBACK_IDENTITY,
    );
  });

  it('then the remembered author', () => {
    setIdentity('Dev', 'dev@x.y');
    writeSetting(GIT_AUTHOR_KEY, JSON.stringify({ name: 'B', email: 'b@x.y' }));
    expect(reflogIdentity(NONE)).toEqual({ name: 'B', email: 'b@x.y' });
  });

  it('survives a broken remembered author, then uses the device identity', () => {
    writeSetting(GIT_AUTHOR_KEY, '{nope');
    setIdentity('Dev', 'dev@x.y');
    expect(reflogIdentity(NONE)).toEqual({ name: 'Dev', email: 'dev@x.y' });
  });

  it('ends at Mapping <mapping@localhost>', () => {
    expect(reflogIdentity(NONE)).toEqual({ name: 'Mapping', email: 'mapping@localhost' });
  });
});

import { describe, expect, it } from 'vitest';
import { checkTokenList } from '../../src/model/specSuggestions';

// A broken document can bring `null` where a `suggestions` list goes: the check does not read it, the schema reports it.
describe('checkTokenList with a list that is not a list', () => {
  it('does not throw on null', () => {
    const env = {} as Parameters<typeof checkTokenList>[2];
    expect(() =>
      checkTokenList(null as unknown as unknown[], ['suggestions'], env),
    ).not.toThrow();
  });
});

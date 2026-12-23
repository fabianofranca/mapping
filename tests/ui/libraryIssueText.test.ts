import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { issueText } from '../../src/ui/LibraryIssueList';

describe('the text of a library problem', () => {
  const before = locale.peek();
  afterEach(() => {
    locale.value = before;
  });

  it('translates a package that is too big instead of showing the raw message', () => {
    locale.value = 'en-US';
    const text = issueText({
      file: '',
      path: '',
      message: 'raw fallback',
      severity: 'error',
      code: 'package-too-big',
    });
    expect(text).toBe(t('library.packageTooBig'));
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearRemoteImageIssues,
  remoteImageIssues,
  reportRemoteImageIssue,
} from '../../src/store/diagnostics';

beforeEach(clearRemoteImageIssues);

describe('diagnostics: remote image issues (RI3)', () => {
  it('keeps one entry per URL, without the query or the fragment', () => {
    reportRemoteImageIssue('https://cdn.a.com/img/x.png?token=secret#f', 'failed');
    reportRemoteImageIssue('https://cdn.a.com/img/x.png?token=secret#f', 'failed');
    reportRemoteImageIssue('https://b.com/y.png', 'timeout');
    expect(remoteImageIssues.value).toEqual([
      { url: 'https://cdn.a.com/img/x.png', reason: 'failed' },
      { url: 'https://b.com/y.png', reason: 'timeout' },
    ]);
  });

  it('swaps the reason in place when the same URL goes from "invalid" to "failed"', () => {
    reportRemoteImageIssue('http://127.0.0.1:8765/photo.png', 'invalid');
    reportRemoteImageIssue('https://b.com/y.png', 'timeout');
    reportRemoteImageIssue('http://127.0.0.1:8765/photo.png', 'failed');
    expect(remoteImageIssues.value.map((item) => item.reason)).toEqual([
      'failed',
      'timeout',
    ]);
  });
});

describe('diagnostics: invalid remote image URL (32)', () => {
  const shown = (url: string) => {
    reportRemoteImageIssue(url, 'invalid');
    return remoteImageIssues.value.at(-1)?.url;
  };

  it('data: shows with the scheme and the type, without the content', () => {
    expect(shown('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')).toBe(
      'data:image/png…',
    );
  });

  it('file: shows whole', () => {
    expect(shown('file:///x.png')).toBe('file:///x.png');
  });

  it('no line starts with null', () => {
    reportRemoteImageIssue('data:image/svg+xml,<svg/>', 'invalid');
    reportRemoteImageIssue('file:///y.png', 'invalid');
    expect(remoteImageIssues.value.some((item) => item.url.startsWith('null'))).toBe(
      false,
    );
  });
});

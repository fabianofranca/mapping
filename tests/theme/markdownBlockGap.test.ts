// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// CL1 (#4678), finding 2 of the tester of #4355: the blocks of a Catalog document (paragraphs,
// lists, tables, code blocks, quotes...) must keep the `--space-3` gap between consecutive
// blocks; `.markdown p`, `.markdown ul, .markdown ol`, `.markdown pre` and
// `.markdown blockquote` (more specific than `.markdown > * + *`) used to zero it.

const css = readFileSync('src/theme/dialogs.css', 'utf8');

let style: HTMLStyleElement;

beforeEach(() => {
  style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  document.body.innerHTML = `<div class="markdown" id="doc">
    <p id="first">Before shipping a card:</p>
    <ul id="list"><li id="row1">a</li><li id="row2">b</li></ul>
    <p id="lead">See also:</p>
    <ul id="links"><li>x</li></ul>
    <div id="div">block</div>
    <pre id="pre"><code>code</code></pre>
    <blockquote id="quote"><p id="inner">quoted</p></blockquote>
    <p id="after">after the quote</p>
    <pre id="pre2"><code>again</code></pre>
  </div>`;
});

afterEach(() => {
  style.remove();
  document.body.innerHTML = '';
});

const marginTop = (id: string): string =>
  getComputedStyle(document.getElementById(id) as HTMLElement).marginTop;

describe('gap between the blocks of a Markdown document', () => {
  it('consecutive blocks have the space-3 gap, paragraphs and lists included', () => {
    for (const id of ['list', 'lead', 'links', 'div', 'pre', 'quote', 'after', 'pre2']) {
      expect(marginTop(id), id).toBe('var(--space-3)');
    }
  });

  it('the first block and the rows of a list stay without a top margin', () => {
    expect(marginTop('first')).not.toBe('var(--space-3)');
    expect(marginTop('row1')).not.toBe('var(--space-3)');
    expect(marginTop('row2')).not.toBe('var(--space-3)');
    expect(marginTop('inner')).not.toBe('var(--space-3)');
  });
});

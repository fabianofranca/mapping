import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locale } from '../../src/store/settings';
import { cardProject, options, setupField } from './peopleFieldSetup';

// `@` in a `mentions` field and the chips view (stage #4149, MN4, decisions 16 and 17): the `summary` field of the
// fixture takes mentions, its `body` does not. Over two profiles, Ana Souza and Bruno Lima.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const names = () => options().map((o) => o.textContent ?? '');

describe('@ in a mentions field', () => {
  it('typing `Hi @a` opens the list with Ana; Enter writes the mention, and one undo takes the whole edit', async () => {
    const { harness, user, valueOf } = await setupField('summary');
    const input = screen.getByLabelText('Summary');
    await user.click(input);
    await user.type(input, 'Hi @a');
    expect(names()).toEqual([expect.stringContaining('Ana Souza')]);
    await user.keyboard('{Enter}');
    expect((input as HTMLInputElement).value).toBe('Hi @[ana@example.com] ');
    expect(options()).toHaveLength(0);
    // The next Enter saves: the pick belongs to the edit.
    await user.keyboard('{Enter}');
    expect(valueOf('summary')).toBe('Hi @[ana@example.com] ');
    harness.store.undo();
    expect(valueOf('summary') ?? null).toBeNull();
  });

  it('a click on the person writes the mention too; Esc closes the list', async () => {
    const { user } = await setupField('summary');
    const input = screen.getByLabelText('Summary') as HTMLInputElement;
    await user.click(input);
    await user.type(input, '@');
    expect(options()).toHaveLength(2);
    await user.keyboard('{Escape}');
    expect(options()).toHaveLength(0);
    await user.type(input, 'b');
    await user.click(screen.getByRole('option', { name: /Bruno Lima/ }));
    expect(input.value).toBe('@[bruno@example.com] ');
  });

  it('↓ moves the active person before Enter picks it', async () => {
    const { user } = await setupField('summary');
    const input = screen.getByLabelText('Summary') as HTMLInputElement;
    await user.click(input);
    await user.type(input, '@');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(input.value).toBe('@[bruno@example.com] ');
  });

  it('`x@a` (no space before the @) opens nothing', async () => {
    const { user } = await setupField('summary');
    const input = screen.getByLabelText('Summary');
    await user.click(input);
    await user.type(input, 'x@a');
    expect(options()).toHaveLength(0);
  });

  it('a field without mentions opens nothing on `@a`', async () => {
    const { user } = await setupField('body');
    const input = screen.getByLabelText('Body');
    await user.click(input);
    await user.type(input, '@a');
    expect(options()).toHaveLength(0);
  });

  it('with an empty directory nothing opens', async () => {
    const { user } = await setupField('summary', { people: [] });
    const input = screen.getByLabelText('Summary');
    await user.click(input);
    await user.type(input, 'Hi @a');
    expect(options()).toHaveLength(0);
  });

  it('a field with `suggestions` shows only the people while the trigger matches', async () => {
    const project = cardProject((spec) => {
      const summary = spec.layers[0]?.annotationTypes[0]?.fields[0];
      if (summary) summary['suggestions'] = ['alpha', 'azure'];
    });
    const { user } = await setupField('summary', { project });
    const input = screen.getByLabelText('Summary');
    await user.click(input);
    await user.type(input, 'a');
    expect(names()).toEqual(['alpha', 'azure']);
    await user.type(input, ' @a');
    expect(names()).toEqual([expect.stringContaining('Ana Souza')]);
  });

  it('the multiline editor opens the same list', async () => {
    const { harness, user, valueOf } = await setupField('summary', {
      values: { summary: 'first line\nsecond line' },
    });
    const area = screen.getByLabelText('Summary') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA');
    await user.click(area);
    await user.keyboard('{Control>}{End}{/Control}');
    await user.type(area, ' @b');
    expect(names()).toEqual([expect.stringContaining('Bruno Lima')]);
    await user.keyboard('{Enter}');
    expect(area.value).toBe('first line\nsecond line @[bruno@example.com] ');
    fireEvent.blur(area);
    expect(valueOf('summary')).toBe('first line\nsecond line @[bruno@example.com] ');
    harness.store.undo();
    expect(valueOf('summary')).toBe('first line\nsecond line');
  });
});

describe('the chips view of a mentions field', () => {
  const chipsOf = (container: ParentNode = document.body) =>
    [...container.querySelectorAll('.mention-chip')].map((c) => c.textContent);

  it('unfocused shows the text with the Ana chip, aria-hidden; focused shows the stored text', async () => {
    const { user } = await setupField('summary', {
      values: { summary: 'Hi @[ana@example.com] and welcome' },
    });
    const view = document.querySelector('.mention-text');
    expect(view).not.toBeNull();
    expect(view?.getAttribute('aria-hidden')).toBe('true');
    expect(chipsOf()).toEqual([expect.stringContaining('Ana Souza')]);
    expect(view?.textContent).toContain('Hi ');
    expect(view?.textContent).toContain(' and welcome');
    const input = screen.getByLabelText('Summary') as HTMLInputElement;
    expect(input.value).toBe('Hi @[ana@example.com] and welcome');
    await user.click(input);
    expect(document.querySelector('.mention-text')).toBeNull();
    expect(input.value).toBe('Hi @[ana@example.com] and welcome');
  });

  it('the text sits in a block of its own inside the view, so the chips flow in the text (CL1, F14)', async () => {
    await setupField('summary', {
      values: {
        summary: 'Hi @[ana@example.com], @[bruno@example.com] and @[ana@example.com] too',
      },
    });
    // The view is the absolutely placed box and `.mention-text` its child: when both classes sit on one element
    // the box's `display: flex` lays each chip and each piece of text in a row that does not wrap, and the chips pile up.
    const view = document.querySelector('.mention-box-view');
    expect(view).not.toBeNull();
    expect(view?.classList.contains('mention-text')).toBe(false);
    expect(document.querySelector('.mention-box-view > .mention-text')).not.toBeNull();
    expect(view?.querySelectorAll('.mention-chip')).toHaveLength(3);
  });

  it('an unknown email shows the email in its chip', async () => {
    await setupField('summary', { values: { summary: '@[carla@example.com] ping' } });
    expect(chipsOf()).toEqual([expect.stringContaining('carla@example.com')]);
  });

  it('a value with no mention has no chips view', async () => {
    await setupField('summary', { values: { summary: 'plain text' } });
    expect(document.querySelector('.mention-text')).toBeNull();
  });

  it('a field that does not take mentions never shows chips', async () => {
    await setupField('body', { values: { body: '@[ana@example.com]' } });
    expect(document.querySelector('.mention-text')).toBeNull();
  });

  it('the multiline editor shows the chips view while unfocused', async () => {
    const { user } = await setupField('summary', {
      values: { summary: 'line one\n@[ana@example.com] line two' },
    });
    expect(chipsOf()).toEqual([expect.stringContaining('Ana Souza')]);
    const area = screen.getByLabelText('Summary') as HTMLTextAreaElement;
    expect(area.value).toBe('line one\n@[ana@example.com] line two');
    await user.click(area);
    expect(document.querySelector('.mention-text')).toBeNull();
  });
});

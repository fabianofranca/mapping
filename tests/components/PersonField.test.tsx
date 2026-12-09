import { cleanup, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locale } from '../../src/store/settings';
import { options, setupField } from './peopleFieldSetup';

// The `person` field editor (stage #4149, MN4, decision 15): chips and a picker, single or `multiple`, one undo
// entry per change, over the `review-card` type of the `people-mentions` fixture and two profiles.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const addButton = () => screen.getByRole('button', { name: 'Add person' });
const optionNamed = (name: RegExp) =>
  options().find((o) => name.test(o.textContent ?? ''));

describe('PersonField', () => {
  it('Add person lists both profiles with Avatar, name and email', async () => {
    const { user } = await setupField('owner');
    await user.click(addButton());
    const listed = options();
    expect(listed).toHaveLength(2);
    expect(listed[0]?.textContent).toContain('AS');
    expect(listed[0]?.textContent).toContain('Ana Souza');
    expect(listed[0]?.textContent).toContain('ana@example.com');
    expect(listed[1]?.textContent).toContain('Bruno Lima');
    expect(listed[1]?.textContent).toContain('bruno@example.com');
  });

  it('a pick on a single field writes the email in one undo entry; a second pick replaces it', async () => {
    const { harness, user, valueOf } = await setupField('owner');
    await user.click(addButton());
    await user.click(optionNamed(/Ana/)!);
    expect(valueOf('owner')).toBe('ana@example.com');
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    await user.click(addButton());
    await user.click(optionNamed(/Bruno/)!);
    expect(valueOf('owner')).toBe('bruno@example.com');
    harness.store.undo();
    expect(valueOf('owner')).toBe('ana@example.com');
    harness.store.undo();
    expect(valueOf('owner') ?? null).toBeNull();
  });

  it('a multiple field appends the picks and disables a person already chosen', async () => {
    const { harness, user, valueOf } = await setupField('watchers');
    await user.click(addButton());
    await user.click(optionNamed(/Ana/)!);
    expect(valueOf('watchers')).toEqual(['ana@example.com']);
    await user.click(addButton());
    expect(optionNamed(/Ana/)!.hasAttribute('disabled')).toBe(true);
    await user.click(optionNamed(/Bruno/)!);
    expect(valueOf('watchers')).toEqual(['ana@example.com', 'bruno@example.com']);
    harness.store.undo();
    expect(valueOf('watchers')).toEqual(['ana@example.com']);
  });

  it('remove takes one person out as one undo entry', async () => {
    const { harness, user, valueOf } = await setupField('watchers', {
      values: { watchers: ['ana@example.com', 'bruno@example.com'] },
    });
    await user.click(screen.getByRole('button', { name: 'Remove Ana Souza' }));
    expect(valueOf('watchers')).toEqual(['bruno@example.com']);
    harness.store.undo();
    expect(valueOf('watchers')).toEqual(['ana@example.com', 'bruno@example.com']);
  });

  it('removing the last person of a single field clears it', async () => {
    const { user, valueOf } = await setupField('owner', {
      values: { owner: 'ana@example.com' },
    });
    await user.click(screen.getByRole('button', { name: 'Remove Ana Souza' }));
    expect(valueOf('owner') ?? null).toBeNull();
  });

  it('the filter narrows by a word of the name or the start of the email, ignoring case and accents', async () => {
    const { user } = await setupField('owner');
    await user.click(addButton());
    const filter = screen.getByRole('textbox', { name: 'Filter people' });
    await user.type(filter, 'SOU');
    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringContaining('Ana Souza'),
    ]);
    await user.clear(filter);
    await user.type(filter, 'brun');
    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringContaining('Bruno Lima'),
    ]);
    await user.clear(filter);
    await user.type(filter, 'zzz');
    expect(options()).toHaveLength(0);
    expect(screen.getByText('No one matches')).toBeTruthy();
  });

  it('a valid email in the filter that is not in the list shows "Use <email>", which writes it', async () => {
    const { user, valueOf } = await setupField('owner');
    await user.click(addButton());
    await user.type(
      screen.getByRole('textbox', { name: 'Filter people' }),
      'carla@example.com',
    );
    await user.click(screen.getByRole('option', { name: /Use carla@example.com/ }));
    expect(valueOf('owner')).toBe('carla@example.com');
  });

  it('a multiple field does not offer or add by Enter an email already in the value', async () => {
    const { user, valueOf } = await setupField('watchers', {
      values: { watchers: ['carla@example.com'] },
    });
    await user.click(addButton());
    const filter = screen.getByRole('textbox', { name: 'Filter people' });
    await user.type(filter, 'Carla@Example.com');
    expect(screen.queryByRole('option', { name: /Use carla@example.com/i })).toBeNull();
    await user.keyboard('{Enter}');
    expect(valueOf('watchers')).toEqual(['carla@example.com']);
  });

  it('an unknown email shows as a chip with the email', async () => {
    await setupField('watchers', { values: { watchers: ['carla@example.com'] } });
    expect(screen.getByText('carla@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove carla@example.com' })).toBeTruthy();
  });

  it('read-only shows the chips with no actions', async () => {
    await setupField('watchers', {
      readOnly: true,
      values: { watchers: ['ana@example.com'] },
    });
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('groups the chips under the field name', async () => {
    await setupField('watchers', { values: { watchers: ['ana@example.com'] } });
    const group = screen.getByRole('group', { name: 'Watchers' });
    expect(within(group).getByText('Ana Souza')).toBeTruthy();
  });

  it('Enter on a focused row picks that row, not the first match', async () => {
    const { user, valueOf } = await setupField('owner');
    await user.click(addButton());
    optionNamed(/Bruno/)!.focus();
    await user.keyboard('{Enter}');
    expect(valueOf('owner')).toBe('bruno@example.com');
  });

  it('Enter in the filter picks the first match', async () => {
    const { user, valueOf } = await setupField('owner');
    await user.click(addButton());
    await user.type(screen.getByRole('textbox', { name: 'Filter people' }), 'bru{Enter}');
    expect(valueOf('owner')).toBe('bruno@example.com');
  });
});

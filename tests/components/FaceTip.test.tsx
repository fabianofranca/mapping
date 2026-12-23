import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { FaceTip } from '../../src/ui/people/FaceTip';

afterEach(cleanup);

const face = <span class="avatar avatar-sm">AC</span>;
const compact = (
  <FaceTip name="Ana Costa" compact>
    {face}
  </FaceTip>
);

const button = () => screen.getByRole('button', { name: 'Ana Costa' });
const expanded = () => button().getAttribute('aria-expanded');
const anchor = () => document.querySelector('.tooltip-anchor')!;

describe('FaceTip, compact', () => {
  it('is a button named after the person, with the name as its tip', () => {
    render(compact);
    expect(expanded()).toBe('false');
    expect(document.querySelector('[data-tooltip]')?.textContent).toBe('Ana Costa');
    expect(button().querySelector('.avatar')).not.toBeNull();
  });

  it('takes keyboard focus, and Enter pins the name', async () => {
    const user = userEvent.setup();
    render(compact);
    await user.tab();
    expect(document.activeElement).toBe(button());
    await user.keyboard('{Enter}');
    expect(expanded()).toBe('true');
    expect(anchor().classList.contains('tooltip-open')).toBe(true);
  });

  it('is pinned by a click and closed by a second click', async () => {
    const user = userEvent.setup();
    render(compact);
    await user.click(button());
    expect(expanded()).toBe('true');
    await user.click(button());
    expect(expanded()).toBe('false');
    expect(anchor().classList.contains('tooltip-open')).toBe(false);
  });

  it('is closed by Esc, which goes no further', async () => {
    const user = userEvent.setup();
    let escapes = 0;
    render(<div onKeyDown={(e) => e.key === 'Escape' && escapes++}>{compact}</div>);
    await user.click(button());
    await user.keyboard('{Escape}');
    expect(expanded()).toBe('false');
    expect(escapes).toBe(0);
  });

  it('leaves Esc to the editor once a click has closed the name', async () => {
    const user = userEvent.setup();
    let escapes = 0;
    render(<div onKeyDown={(e) => e.key === 'Escape' && escapes++}>{compact}</div>);
    await user.click(button());
    await user.click(button());
    await user.unhover(button());
    await user.keyboard('{Escape}');
    expect(escapes).toBe(1);
  });

  it('is closed by a press outside', async () => {
    const user = userEvent.setup();
    render(compact);
    await user.click(button());
    fireEvent.pointerDown(document.body);
    await Promise.resolve();
    expect((await screen.findByRole('button', { expanded: false })).tagName).toBe(
      'BUTTON',
    );
  });
});

describe('FaceTip, full', () => {
  it('shows the name as a tip, with no focus stop', async () => {
    const user = userEvent.setup();
    render(
      <FaceTip name="Ana Costa" compact={false}>
        {face}
      </FaceTip>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.querySelector('[data-tooltip]')?.textContent).toBe('Ana Costa');
    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });
});

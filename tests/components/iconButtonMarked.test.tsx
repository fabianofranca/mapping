import { cleanup, render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { IconButton } from '../../src/ui/controls';

afterEach(cleanup);

describe('IconButton marked', () => {
  it('draws the accent dot when marked', () => {
    const { container } = render(<IconButton icon="eye" label="Eye" marked />);
    expect(container.querySelector('.icon-button-marked')).toBeTruthy();
  });

  it('has no dot by default or when marked is false', () => {
    const { container } = render(
      <>
        <IconButton icon="eye" label="A" />
        <IconButton icon="eye" label="B" marked={false} />
      </>,
    );
    expect(container.querySelector('.icon-button-marked')).toBeNull();
  });
});

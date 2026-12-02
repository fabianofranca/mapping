import { screen, within } from '@testing-library/preact';
import type { UserEvent } from '@testing-library/user-event';
import { t } from '../../src/i18n';

/** Opens the Annotations "+" menu (or the "Add annotation…" of an empty owner) and returns the "+" button. */
export async function openAnnotationMenu(user: UserEvent): Promise<HTMLElement> {
  const plus = screen.getByRole('button', { name: t('annotation.addMenu') });
  await user.click(plus);
  return plus;
}

/** Chooses a layer in the "+" menu: `name` is the layer's name (or a pattern for it). */
export async function addInLayer(user: UserEvent, name: string | RegExp): Promise<void> {
  await openAnnotationMenu(user);
  const menu = screen.getByRole('menu');
  await user.click(
    within(menu).getByRole('menuitem', {
      name: typeof name === 'string' ? new RegExp(`^${name}`) : name,
    }),
  );
}

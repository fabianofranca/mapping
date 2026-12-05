/**
 * Has the keyboard focus been lost? It is on `body` (the control that had it left the DOM, like
 * Refresh when the window turns into the error notice), nowhere, or on a control that became
 * disabled or detached. Whoever moves the focus after a state change of the History window asks
 * first, so a focus the user put somewhere else on purpose is never taken.
 */
export function focusLost(): boolean {
  const active = document.activeElement;
  return (
    active === null ||
    active === document.body ||
    !active.isConnected ||
    active.matches(':disabled')
  );
}

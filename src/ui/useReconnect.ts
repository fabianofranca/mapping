import { useState } from 'preact/hooks';
import type { SharedFolder, SharedOutcome } from '../store/sharedFolder';

/** An outcome the person should hear about: not a success and not the picker being cancelled. */
export const refused = (outcome: SharedOutcome) =>
  !outcome.ok && outcome.error !== 'cancelled';

/**
 * The click of "Connect…" or "Allow access" on a not-connected shared folder: `act` runs the
 * action and `wrong` is set when it was refused (the person picked another folder).
 */
export function useReconnect(shared: SharedFolder, allow: boolean) {
  const [wrong, setWrong] = useState(false);
  const act = async () => {
    setWrong(false);
    let outcome: SharedOutcome;
    try {
      outcome = await (allow ? shared.allow() : shared.connect());
    } catch {
      return;
    }
    if (refused(outcome)) setWrong(true);
  };
  return { wrong, act };
}

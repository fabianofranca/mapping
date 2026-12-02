import { effect, signal, type Signal } from '@preact/signals';
import type { ReviewState } from '../../store/review';

// UI state of the Replacement card (stage #3206, RV7, decision 12): which pairs are being decided
// "each side" (the side's own summary instead of the card). It is not project or review data: it
// lives next to the review state it belongs to, keyed by the pair's removed id, and is cleared when
// the proposal in review changes or closes.

type EachSide = Signal<ReadonlySet<string>>;

const NONE: ReadonlySet<string> = new Set();
const byReview = new WeakMap<ReviewState, EachSide>();

/** The pairs of `review` decided "each side" now. */
export function decideEachOf(review: ReviewState): EachSide {
  let each = byReview.get(review);
  if (!each) {
    const created: EachSide = signal(NONE);
    each = created;
    byReview.set(review, created);
    effect(() => {
      // Any change of the open proposal (or closing the review) forgets the choice.
      void review.proposalId.value;
      created.value = NONE;
    });
  }
  return each;
}

/** Turns "decide each side" on or off for the pair whose removed marking is `removed`. */
export function setDecideEach(review: ReviewState, removed: string, on: boolean): void {
  const each = decideEachOf(review);
  const next = new Set(each.peek());
  if (on) next.add(removed);
  else next.delete(removed);
  each.value = next;
}

/** The question "Apply with a warning?" waiting for the person: `resolve(true)` applies, `false` goes back. */
export interface ReplacementApplyAsk {
  readonly resolve: (apply: boolean) => void;
}

const asks = new WeakMap<ReviewState, Signal<ReplacementApplyAsk | null>>();

/** The question open now on `review`, if any (the dialog in the bar shows it). */
export function applyAskOf(review: ReviewState): Signal<ReplacementApplyAsk | null> {
  let ask = asks.get(review);
  if (!ask) {
    const created = signal<ReplacementApplyAsk | null>(null);
    ask = created;
    asks.set(review, created);
    // Closing or switching the proposal while the question is open answers it "Back".
    effect(() => {
      void review.proposalId.value;
      created.peek()?.resolve(false);
    });
  }
  return ask;
}

/** Asks whether to apply with the replacement warnings; resolves to the answer (`false`: Back, nothing applies). */
export function askReplacementApply(review: ReviewState): Promise<boolean> {
  const ask = applyAskOf(review);
  // A second request while one is open goes back: the first answer stands.
  if (ask.peek()) return Promise.resolve(false);
  return new Promise((resolve) => {
    ask.value = {
      resolve: (apply) => {
        ask.value = null;
        resolve(apply);
      },
    };
  });
}

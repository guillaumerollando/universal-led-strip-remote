import { describe, expect, it } from 'vitest';

import { newReviewState, noteAsked, noteUse, shouldAskReview } from '../review';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1, 12);

describe('Fenêtre d’avis du Play Store', () => {
  it('pas le premier jour : une lumière pilotée 2 jours différents', () => {
    let s = newReviewState(T0);
    s = noteUse(s, T0);
    s = noteUse(s, T0 + 1000);
    expect(s.days).toHaveLength(1);
    expect(shouldAskReview(s, T0 + 5 * DAY)).toBe(false);
    s = noteUse(s, T0 + DAY);
    expect(shouldAskReview(s, T0 + DAY)).toBe(true);
  });
  it('rarement : 2 mois d’écart, 3 fois au plus', () => {
    let s = [0, 1].reduce((acc, d) => noteUse(acc, T0 + d * DAY), newReviewState(T0));
    s = noteAsked(s, T0 + DAY);
    expect(shouldAskReview(s, T0 + 30 * DAY)).toBe(false);
    expect(shouldAskReview(s, T0 + 61 * DAY)).toBe(true);
    s = noteAsked(noteAsked(s, T0 + 61 * DAY), T0 + 122 * DAY);
    expect(shouldAskReview(s, T0 + 2000 * DAY)).toBe(false);
  });
});

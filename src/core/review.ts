/**
 * Quand proposer la fenêtre officielle d'avis du Play Store (standard du studio, « Noter l'appli » § 4) : une lumière a
 * répondu sur 2 jours différents ; la fenêtre vient juste après une lumière qui répond, au calme (`services/review`).
 * Rarement : 3 fois au plus, espacées de 2 mois (Google en limite encore le nombre et ne la remontre pas à qui a noté).
 */
export interface ReviewState {
  /** Premier lancement (ms) ; gardé pour les sauvegardes existantes, plus utilisé. */
  since: number;
  /** Jours (AAAA-MM-JJ) où une lumière a vraiment été pilotée. */
  days: string[];
  /** Fenêtres déjà demandées (ms). */
  asked: number[];
}

const DAY = 86_400_000;
const MIN_DAYS = 2;
const MAX_ASKS = 3;
const SPACING = 60 * DAY;

export const newReviewState = (now: number): ReviewState => ({ since: now, days: [], asked: [] });

const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Une lumière a été pilotée : retient le jour (10 jours au plus, ça suffit). */
export function noteUse(state: ReviewState, now: number): ReviewState {
  const day = dayOf(now);
  return state.days.includes(day) ? state : { ...state, days: [...state.days, day].slice(-10) };
}

/** Est-ce le moment de demander un avis ? */
export function shouldAskReview(state: ReviewState, now: number): boolean {
  const last = state.asked.at(-1) ?? 0;
  return state.days.length >= MIN_DAYS && state.asked.length < MAX_ASKS && now - last >= SPACING;
}

export const noteAsked = (state: ReviewState, now: number): ReviewState => ({ ...state, asked: [...state.asked, now] });

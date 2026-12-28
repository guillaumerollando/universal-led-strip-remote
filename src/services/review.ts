import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

import native from '../../modules/led-strip-native/src';
import { newReviewState, noteAsked, noteUse, shouldAskReview, type ReviewState } from '../core/review';
import { safeParse } from './safeParse';
import { updateOffered } from './storeUpdate';

/**
 * Fenêtre officielle d'avis du Play Store : rarement, après de vrais bons moments (`core/review.ts`). Elle vient juste
 * après une lumière qui a répondu, une fois que plus rien ne bouge (3 s sans nouvel envoi : pas pendant un glisser de
 * couleur ou de luminosité), appli au premier plan. Plus « en revenant à l'accueil » : on y revient rarement.
 */
const KEY = 'ledstrip.review.v1';
const CALM_MS = 3000;
let state: ReviewState | null = null;
let calm: ReturnType<typeof setTimeout> | null = null;

async function load(): Promise<ReviewState> {
  if (state) return state;
  const text = await AsyncStorage.getItem(KEY).catch(() => null);
  state = safeParse<ReviewState | null>(text, null) ?? newReviewState(Date.now());
  if (!text) void save();
  return state;
}

const save = (): Promise<void> => AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => undefined);

/** Une lumière a bien été pilotée : retient le jour, puis propose l'avis si c'est le moment, au calme. */
export function noteLightUsed(): void {
  void load().then((s) => {
    const next = noteUse(s, Date.now());
    if (next !== s) {
      state = next;
      void save();
    }
    if (calm) clearTimeout(calm);
    calm = setTimeout(() => {
      calm = null;
      void maybeAskReview();
    }, CALM_MS);
  });
}

/** Si c'est le bon moment, Android montre sa petite fenêtre d'avis (ou rien : Google décide). */
async function maybeAskReview(): Promise<void> {
  if (!native?.requestReview || AppState.currentState !== 'active' || updateOffered()) return;
  const s = await load();
  if (!shouldAskReview(s, Date.now())) return;
  state = noteAsked(s, Date.now());
  await save();
  await native.requestReview().catch(() => undefined);
}

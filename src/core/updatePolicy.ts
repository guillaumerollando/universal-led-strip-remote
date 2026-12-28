/**
 * Quand proposer la mise à jour (règle commune du studio, `standard-mise-a-jour.md`). Règles pures, testées.
 * Même fichier dans chaque appli ; modèle : ~/Dev/Atelier/modeles/mise-a-jour/react-native.
 */
export interface UpdateState {
  /** Dernière proposition (ms), 0 si jamais. */
  offered: number;
  /** iPhone : dernière lecture de l'App Store (ms), 0 si jamais. */
  checked: number;
  /** iPhone : version vue sur l'App Store et sa fiche. */
  latest?: string;
  url?: string;
}

export type StoreState = 'none' | 'available' | 'downloaded' | 'running';
export interface StoreInfo {
  state: StoreState;
  priority: number;
  flexible: boolean;
  immediate: boolean;
}

const DAY = 86_400_000;
export const GAP_MS = 7 * DAY;
export const CHECK_MS = DAY;
/** Priorité Play à partir de laquelle la mise à jour est critique (plein écran de Google). */
export const CRITICAL = 4;

/** Lit la réponse du module natif : « état|priorité|flexible|immédiate ». */
export function parseInfo(text: string): StoreInfo {
  const [state, priority, flexible, immediate] = text.split('|');
  const known = state === 'available' || state === 'downloaded' || state === 'running';
  return { state: known ? (state as StoreState) : 'none', priority: Number(priority) || 0, flexible: flexible === 'true', immediate: immediate === 'true' };
}

/** Proposer une mise à jour normale ? Jamais à la toute première ouverture (`state` nul) ; 7 jours après un refus. */
export const offerDue = (state: UpdateState | null, now: number): boolean => state !== null && spaced(state.offered, GAP_MS, now);

/** Relire l'App Store ? Une fois par jour au plus. */
export const checkDue = (state: UpdateState | null, now: number): boolean => state === null || spaced(state.checked, CHECK_MS, now);

/** Délai passé, ou horloge du téléphone reculée. */
const spaced = (last: number, gap: number, now: number): boolean => now - last >= gap || now < last;

/** Compare deux versions nombre par nombre : « 1.10 » est plus récente que « 1.9 ». */
export function isNewer(latest: string, current: string): boolean {
  const a = latest.split('.').map((n) => parseInt(n, 10) || 0);
  const b = current.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

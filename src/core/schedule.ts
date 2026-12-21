/**
 * Horaire gardé par un ruban Bluetooth lui-même (« allume à 19 h, éteins à 23 h »), en secours de `core/timers.ts`.
 *
 * ELK-BLEDOM et cousins : le contrôleur a son horloge et deux horaires (un allumage, un arrêt), chacun avec ses jours ;
 * il les suit donc tout seul, téléphone éteint. Trames de la bibliothèque Rust `elk-led-controller` (`sync_time`,
 * `set_schedule_on`, `set_schedule_off`, lue le 2026-12-21). **À confirmer sur un vrai ruban**, MELK compris.
 * L'horloge se perd avec le courant : l'appli la remet à chaque allumage (`services/timers.ts`).
 */

/** Jours en bits : lundi = 1, mardi = 2 … dimanche = 64. */
export const ALL_DAYS = 0x7f;

export interface LightSchedule {
  /** Minutes depuis minuit. */
  onAt: number;
  onActive: boolean;
  offAt: number;
  offActive: boolean;
  /** Jours où l'horaire commence (bits). */
  days: number;
}

export const DEFAULT_SCHEDULE: LightSchedule = { onAt: 19 * 60, onActive: false, offAt: 23 * 60, offActive: false, days: ALL_DAYS };

const isMinute = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1440;

export function decodeSchedule(text: string | undefined): LightSchedule | undefined {
  if (!text) return undefined;
  try {
    const s = JSON.parse(text) as LightSchedule;
    return s && isMinute(s.onAt) && isMinute(s.offAt) && s.days >= 1 && s.days <= ALL_DAYS ? s : undefined;
  } catch {
    return undefined;
  }
}
export const encodeSchedule = (s: LightSchedule): string => JSON.stringify(s);

/** Jour de la semaine en bit (lundi = 1). */
export const dayBit = (d: Date): number => 1 << ((d.getDay() + 6) % 7);
/** Les mêmes jours, le lendemain. */
export const nextDays = (days: number): number => ((days << 1) & ALL_DAYS) | (days >> 6);

/** Jours de l'arrêt : une soirée qui finit après minuit s'éteint le lendemain du jour choisi. */
export const offDays = (s: LightSchedule): number => (s.onActive && s.offAt <= s.onAt ? nextDays(s.days) : s.days);

const slot = (off: boolean, minutes: number, days: number, active: boolean): number[] => [
  0x7e, 0x00, 0x82, Math.floor(minutes / 60), minutes % 60, 0x00, off ? 0x01 : 0x00, active ? days | 0x80 : days, 0xef,
];

export const elkClock = (now: Date): number[] => [0x7e, 0x00, 0x83, now.getHours(), now.getMinutes(), now.getSeconds(), now.getDay() || 7, 0x00, 0xef];

/** L'heure, puis les deux horaires. Toujours les trois : un horaire retiré doit être coupé dans le contrôleur. */
export function elkScheduleFrames(s: LightSchedule, now: Date): number[][] {
  return [
    elkClock(now),
    slot(false, s.onAt, s.days, s.onActive),
    slot(true, s.offAt, offDays(s), s.offActive),
  ];
}

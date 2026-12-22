/**
 * Horaires de toute l'appli : « le salon s'allume à 19 h en Cocooning et s'éteint à 23 h, tous les jours ». Une pièce
 * ou une lumière, Bluetooth, Wi-Fi ou infrarouge. Pur : `services/timers.ts` enregistre, réveille le téléphone et envoie.
 */
import { ALL_DAYS, dayBit, nextDays, type LightSchedule } from './schedule';
import { isSun, sunTimeAt, type Place, type SunTime } from './sun';

export interface LightTimer {
  id: string;
  /** Pièce ou lumière visée. */
  kind: 'room' | 'device';
  target: string;
  /** Minutes depuis minuit ; au moins l'une des deux heures. */
  onAt?: number;
  offAt?: number;
  /** Au lever ou au coucher du soleil : l'heure suit les saisons. `onAt` / `offAt` gardent alors l'heure du jour du réglage. */
  onSun?: SunTime;
  offSun?: SunTime;
  /** Jours où l'horaire commence (bits, lundi = 1). */
  days: number;
  /** Ambiance à lancer à l'allumage ; absente : la lumière se rallume comme elle était. */
  scene?: string;
  enabled: boolean;
  /** Dernier passage raté : l'heure prévue, et les lumières sans réponse (aucune : le téléphone n'a pas réveillé l'appli). */
  problem?: { at: number; names: string[] };
}

export interface TimerEvent {
  timer: LightTimer;
  on: boolean;
  at: number;
}

/** Passé ce délai, on n'allume plus en retard : une lumière qui s'allume en pleine nuit est pire que rien. */
export const GRACE_MS = 30 * 60_000;

const isMinute = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1440;
export function isTimer(x: unknown): x is LightTimer {
  const s = x as LightTimer | null;
  return (
    !!s && typeof s.id === 'string' && typeof s.target === 'string' && (s.kind === 'room' || s.kind === 'device') &&
    (s.onAt === undefined || isMinute(s.onAt)) && (s.offAt === undefined || isMinute(s.offAt)) &&
    (s.onAt !== undefined || s.offAt !== undefined) && s.days >= 1 && s.days <= ALL_DAYS &&
    (s.onSun === undefined || (s.onAt !== undefined && isSun(s.onSun))) && (s.offSun === undefined || (s.offAt !== undefined && isSun(s.offSun)))
  );
}

/** Les passages d'un horaire dont la journée commence entre `from` et `to` (jours civils : l'heure d'été est suivie). */
function eventsOf(timer: LightTimer, from: Date, dayCount: number, place?: Place): TimerEvent[] {
  const list: TimerEvent[] = [];
  for (let i = 0; i < dayCount; i++) {
    const day = (extra = 0): Date => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i + extra);
    // Au soleil, sans position connue : l'heure du jour du réglage.
    const at = (minutes: number, sun: SunTime | undefined, extra = 0): number | undefined =>
      sun && place ? sunTimeAt(day(extra), place, sun) : new Date(day(extra).setHours(Math.floor(minutes / 60), minutes % 60)).getTime();
    if (!(timer.days & dayBit(day()))) continue;
    const on = timer.onAt !== undefined ? at(timer.onAt, timer.onSun) : undefined;
    if (on !== undefined) list.push({ timer, on: true, at: on });
    if (timer.offAt === undefined) continue;
    let off = at(timer.offAt, timer.offSun);
    // Une soirée qui finit après minuit s'éteint le lendemain.
    const later = on !== undefined && off !== undefined ? off <= on : timer.onAt !== undefined && timer.offAt <= timer.onAt;
    if (later) off = at(timer.offAt, timer.offSun, 1);
    if (off !== undefined) list.push({ timer, on: false, at: off });
  }
  return list;
}

/** Le prochain passage de cet horaire. */
export function nextEvent(timer: LightTimer, now: number, place?: Place, on?: boolean): TimerEvent | undefined {
  if (!timer.enabled) return undefined;
  const start = new Date(now);
  start.setDate(start.getDate() - 1);
  return eventsOf(timer, start, 9, place)
    .filter((e) => e.at > now && (on === undefined || e.on === on))
    .sort((a, b) => a.at - b.at)[0];
}

/** Quand réveiller le téléphone : le plus proche passage, ou « Tout éteindre dans ». */
export function nextWake(timers: LightTimer[], sleepAt: number | undefined, now: number, place?: Place): number | undefined {
  const all = timers.map((s) => nextEvent(s, now, place)?.at).filter((x): x is number => x !== undefined);
  if (sleepAt && sleepAt > now) all.push(sleepAt);
  return all.length ? Math.min(...all) : undefined;
}

/** Quand une pièce allumée va s'éteindre (dans la journée), pour l'accueil. */
export function nextOffAt(timers: LightTimer[], roomId: string | undefined, sleepAt: number | undefined, now: number, place?: Place): number | undefined {
  const all = timers.filter((s) => s.kind === 'room' && s.target === roomId).map((s) => nextEvent(s, now, place, false)?.at);
  if (sleepAt && sleepAt > now) all.push(sleepAt);
  const soon = all.filter((x): x is number => x !== undefined && x - now < 86_400_000);
  return soon.length ? Math.min(...soon) : undefined;
}

/**
 * Ce qui devait se passer depuis la dernière vérification. `due` : à envoyer (le dernier passage de chaque horaire, dans
 * l'ordre) ; `missed` : trop tard, on le dit seulement.
 */
export function dueEvents(timers: LightTimer[], since: number, now: number, place?: Place): { due: TimerEvent[]; missed: TimerEvent[] } {
  const start = new Date(Math.max(since, now - 7 * 86_400_000));
  start.setDate(start.getDate() - 1);
  const last = timers
    .filter((s) => s.enabled)
    .map((s) => eventsOf(s, start, 10, place).filter((e) => e.at > since && e.at <= now).sort((a, b) => b.at - a.at)[0])
    .filter((e): e is TimerEvent => !!e)
    .sort((a, b) => a.at - b.at);
  return { due: last.filter((e) => now - e.at <= GRACE_MS), missed: last.filter((e) => now - e.at > GRACE_MS) };
}

/** Ce que garde l'horloge d'un ruban ELK : un allumage et un arrêt, donc le premier horaire actif qui le concerne. */
export function controllerSchedule(timers: LightTimer[], deviceKey: string, roomId: string | undefined): LightSchedule | undefined {
  const s = timers.find((x) => x.enabled && (x.kind === 'device' ? x.target === deviceKey : !!roomId && x.target === roomId));
  if (!s) return undefined;
  // L'horloge du ruban ne connaît que des heures fixes : au soleil, c'est le téléphone qui envoie l'ordre.
  const onFixed = s.onAt !== undefined && !s.onSun;
  // Sans allumage gardé par le ruban, ses jours d'arrêt sont décalés ici quand la soirée passe minuit.
  const days = s.onSun && s.onAt !== undefined && s.offAt !== undefined && s.offAt <= s.onAt ? nextDays(s.days) : s.days;
  return { onAt: s.onAt ?? 0, onActive: onFixed, offAt: s.offAt ?? 0, offActive: s.offAt !== undefined && !s.offSun, days };
}

export const WEEKDAYS = 0x1f;
export const WEEKEND = 0x60;

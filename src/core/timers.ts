/**
 * Horaires de toute l'appli : « le salon s'allume à 19 h en Cocooning et s'éteint à 23 h, tous les jours ». Une pièce
 * ou une lumière, Bluetooth, Wi-Fi ou infrarouge. Pur : `services/timers.ts` enregistre, réveille le téléphone et envoie.
 */
import { ALL_DAYS, dayBit, nextDays, type LightSchedule } from './schedule';

export interface LightTimer {
  id: string;
  /** Pièce ou lumière visée. */
  kind: 'room' | 'device';
  target: string;
  /** Minutes depuis minuit ; au moins l'une des deux heures. */
  onAt?: number;
  offAt?: number;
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
    (s.onAt !== undefined || s.offAt !== undefined) && s.days >= 1 && s.days <= ALL_DAYS
  );
}

/** Jours de l'arrêt : une soirée qui finit après minuit s'éteint le lendemain. */
const offDays = (s: LightTimer): number => (s.onAt !== undefined && s.offAt !== undefined && s.offAt <= s.onAt ? nextDays(s.days) : s.days);

/** Les passages d'un horaire dont la journée commence entre `from` et `to` (jours civils : l'heure d'été est suivie). */
function eventsOf(timer: LightTimer, from: Date, dayCount: number): TimerEvent[] {
  const list: TimerEvent[] = [];
  for (let i = 0; i < dayCount; i++) {
    const at = (minutes: number, extra = 0): number =>
      new Date(from.getFullYear(), from.getMonth(), from.getDate() + i + extra, Math.floor(minutes / 60), minutes % 60).getTime();
    if (!(timer.days & dayBit(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i)))) continue;
    if (timer.onAt !== undefined) list.push({ timer, on: true, at: at(timer.onAt) });
    // Une soirée qui finit après minuit s'éteint le lendemain.
    if (timer.offAt !== undefined) list.push({ timer, on: false, at: at(timer.offAt, timer.onAt !== undefined && timer.offAt <= timer.onAt ? 1 : 0) });
  }
  return list;
}

/** Le prochain passage de cet horaire. */
export function nextEvent(timer: LightTimer, now: number): TimerEvent | undefined {
  if (!timer.enabled) return undefined;
  const start = new Date(now);
  start.setDate(start.getDate() - 1);
  return eventsOf(timer, start, 9)
    .filter((e) => e.at > now)
    .sort((a, b) => a.at - b.at)[0];
}

/** Quand réveiller le téléphone : le plus proche passage, ou « Tout éteindre dans ». */
export function nextWake(timers: LightTimer[], sleepAt: number | undefined, now: number): number | undefined {
  const all = timers.map((s) => nextEvent(s, now)?.at).filter((x): x is number => x !== undefined);
  if (sleepAt && sleepAt > now) all.push(sleepAt);
  return all.length ? Math.min(...all) : undefined;
}

/** Quand une pièce allumée va s'éteindre (dans la journée), pour l'accueil. */
export function nextOffAt(timers: LightTimer[], roomId: string | undefined, sleepAt: number | undefined, now: number): number | undefined {
  const all = timers.filter((s) => s.kind === 'room' && s.target === roomId && s.offAt !== undefined).map((s) => nextEvent({ ...s, onAt: undefined, days: offDays(s) }, now)?.at);
  if (sleepAt && sleepAt > now) all.push(sleepAt);
  const soon = all.filter((x): x is number => x !== undefined && x - now < 86_400_000);
  return soon.length ? Math.min(...soon) : undefined;
}

/**
 * Ce qui devait se passer depuis la dernière vérification. `due` : à envoyer (le dernier passage de chaque horaire, dans
 * l'ordre) ; `missed` : trop tard, on le dit seulement.
 */
export function dueEvents(timers: LightTimer[], since: number, now: number): { due: TimerEvent[]; missed: TimerEvent[] } {
  const start = new Date(Math.max(since, now - 7 * 86_400_000));
  start.setDate(start.getDate() - 1);
  const last = timers
    .filter((s) => s.enabled)
    .map((s) => eventsOf(s, start, 10).filter((e) => e.at > since && e.at <= now).sort((a, b) => b.at - a.at)[0])
    .filter((e): e is TimerEvent => !!e)
    .sort((a, b) => a.at - b.at);
  return { due: last.filter((e) => now - e.at <= GRACE_MS), missed: last.filter((e) => now - e.at > GRACE_MS) };
}

/** Ce que garde l'horloge d'un ruban ELK : un allumage et un arrêt, donc le premier horaire actif qui le concerne. */
export function controllerSchedule(timers: LightTimer[], deviceKey: string, roomId: string | undefined): LightSchedule | undefined {
  const s = timers.find((x) => x.enabled && (x.kind === 'device' ? x.target === deviceKey : !!roomId && x.target === roomId));
  return s && { onAt: s.onAt ?? 0, onActive: s.onAt !== undefined, offAt: s.offAt ?? 0, offActive: s.offAt !== undefined, days: s.days };
}

export const WEEKDAYS = 0x1f;
export const WEEKEND = 0x60;

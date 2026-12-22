/**
 * Horaires de toute l'appli : enregistrés sur le téléphone, qui se réveille à l'heure (`setTimersAlarm`, alarme Android) et
 * envoie l'ordre, pour toutes les lumières. Un ruban Bluetooth qui a une horloge garde en plus son horaire lui-même.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import native from '../../modules/led-strip-native/src';
import { t } from '../i18n';
import { decodeSchedule, DEFAULT_SCHEDULE, encodeSchedule } from '../core/schedule';
import { controllerSchedule, dueEvents, GRACE_MS, isTimer, nextWake, type LightTimer, type TimerEvent } from '../core/timers';
import { canDim, canPower, canSchedule, canWhite, onPowered, setBrightness, setGroupPower, setPower, setSchedule, setWhite, type GroupResult } from './control';
import { applyScene, findScene, markApplied, presetItems } from './scenes';
import { safeParse } from './safeParse';
import { getPlace, loadPlace } from './place';
import { getStored } from './storage';
import { getDevice, getDevices, getRooms, loadDevices, subscribeStore, type SavedDevice } from './store';

const KEY = 'ledstrip.timers.v1';
/** « Blanc chaud », proposé en plus des ambiances. */
export const WARM = 'warm';
const WARM_KELVIN = 2700;
/** Un second essai pour les lumières sans réponse (Wi-Fi ou Bluetooth qui se réveillent avec le téléphone). */
const RETRY_MS = 12_000;

export interface TimersState {
  timers: LightTimer[];
  /** « Tout éteindre dans » : l'instant prévu. */
  sleepAt?: number;
  /** Dernière vérification : rien d'antérieur ne se rejoue. */
  checkedAt: number;
}

let state: TimersState = { timers: [], checkedAt: 0 };
const listeners = new Set<() => void>();
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

async function commit(patch: Partial<TimersState>): Promise<void> {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  await AsyncStorage.setItem(KEY, JSON.stringify(state));
  arm();
}

/** Programme le prochain réveil du téléphone. */
function arm(): void {
  native?.setTimersAlarm?.(nextWake(state.timers, state.sleepAt, Date.now(), getPlace()) ?? 0, t('Horaires'));
}

let loading: Promise<void> | undefined;
export const loadTimers = (): Promise<void> => (loading ??= readStored());
async function readStored(): Promise<void> {
  await Promise.all([loadDevices(), loadPlace()]);
  const text = await getStored(KEY);
  if (text !== null) {
    const saved = safeParse<Partial<TimersState>>(text, {});
    state = { timers: (saved.timers ?? []).filter(isTimer), sleepAt: saved.sleepAt, checkedAt: saved.checkedAt ?? Date.now() };
    listeners.forEach((l) => l());
    return;
  }
  // Première fois : on reprend les horaires déjà donnés à un ruban Bluetooth.
  const timers = getDevices().flatMap((d): LightTimer[] => {
    const s = decodeSchedule(d.meta?.schedule);
    if (!s || (!s.onActive && !s.offActive)) return [];
    return [{ id: `timer-${d.key}`, kind: 'device', target: d.key, onAt: s.onActive ? s.onAt : undefined, offAt: s.offActive ? s.offAt : undefined, days: s.days, enabled: true }];
  });
  await commit({ timers, checkedAt: Date.now() });
}

/** Les lumières visées par un horaire. */
export const timerDevices = (s: Pick<LightTimer, 'kind' | 'target'>): SavedDevice[] =>
  getDevices().filter((d) => canPower(d) && (s.kind === 'device' ? d.key === s.target : d.roomId === s.target));
/** Le nom de la pièce ou de la lumière ; absent si elle a été supprimée. */
export const timerTargetName = (s: Pick<LightTimer, 'kind' | 'target'>): string | undefined =>
  s.kind === 'device' ? getDevice(s.target)?.name : getRooms().find((r) => r.id === s.target)?.name;

async function warmWhite(devices: SavedDevice[]): Promise<GroupResult> {
  const plain = devices.filter((d) => !canWhite(d));
  // Télécommande infrarouge : la touche la plus proche d'un blanc chaud.
  const result = await applyScene(plain.map((d) => ({ key: d.key, on: true, rgb: { r: 255, g: 196, b: 120 } })));
  for (const { key } of devices.filter(canWhite)) {
    const now = (): SavedDevice => getDevice(key)!;
    try {
      await setPower(now(), true);
      await setWhite(now(), WARM_KELVIN);
      if (canDim(now())) await setBrightness(now(), 80);
      result.ok.push(key);
    } catch (e) {
      result.failed.push({ key, message: (e as Error).message });
    }
  }
  return result;
}

/** Fait ce que dit l'horaire, pour ces lumières-là. */
async function run(e: TimerEvent, devices: SavedDevice[]): Promise<GroupResult> {
  if (!e.on) return setGroupPower(devices, false);
  if (e.timer.scene === WARM) return warmWhite(devices);
  const scene = e.timer.scene ? await findScene(e.timer.scene) : undefined;
  // Ambiance oubliée depuis : on allume quand même.
  if (!scene) return setGroupPower(devices, true);
  const keys = new Set(devices.map((d) => d.key));
  const items = ('items' in scene ? scene.items : presetItems(scene, devices)).filter((i) => keys.has(i.key));
  const result = await applyScene(items);
  if (e.timer.kind === 'room' && result.failed.length === 0) markApplied(e.timer.target, scene.id, timerDevices(e.timer).map((d) => d.key));
  return result;
}

const again = (r: GroupResult): SavedDevice[] => r.failed.map((f) => getDevice(f.key)).filter((d): d is SavedDevice => !!d);
async function runTwice(send: (devices: SavedDevice[]) => Promise<GroupResult>, devices: SavedDevice[]): Promise<string[]> {
  let left = again(await send(devices));
  if (left.length) {
    await new Promise((r) => setTimeout(r, RETRY_MS));
    left = again(await send(left));
  }
  return left.map((d) => d.name);
}

const setProblem = (id: string, problem: LightTimer['problem']): Promise<void> =>
  commit({ timers: state.timers.map((s) => (s.id === id ? { ...s, problem } : s)) });

let checking: Promise<void> | undefined;
/** Envoie ce qui devait l'être depuis la dernière fois, puis programme le prochain réveil. Un seul passage à la fois. */
export const checkTimers = (): Promise<void> => (checking ??= check().finally(() => (checking = undefined)));
async function check(): Promise<void> {
  await loadTimers();
  const now = Date.now();
  const { due, missed } = dueEvents(state.timers, state.checkedAt, now, getPlace());
  const sleep = state.sleepAt !== undefined && state.sleepAt <= now ? state.sleepAt : undefined;
  // Retenu avant d'envoyer : un ordre ne part jamais deux fois, même si Android coupe l'appli en route.
  await commit({ checkedAt: now, sleepAt: sleep === undefined ? state.sleepAt : undefined });
  for (const e of missed) await setProblem(e.timer.id, { at: e.at, names: [] });
  const jobs = due.map((e) => ({ at: e.at, go: async () => {
    const names = await runTwice((d) => run(e, d), timerDevices(e.timer));
    await setProblem(e.timer.id, names.length ? { at: e.at, names } : undefined);
  } }));
  if (sleep !== undefined && now - sleep <= GRACE_MS) {
    jobs.push({ at: sleep, go: async () => void (await runTwice((d) => setGroupPower(d, false), getDevices().filter(canPower))) });
  }
  for (const job of jobs.sort((a, b) => a.at - b.at)) await job.go();
}

/** Tout changement : d'abord ce qui était dû, puis rien du passé ne se rejoue avec les nouvelles heures. */
async function change(edit: (timers: LightTimer[]) => LightTimer[]): Promise<void> {
  await checkTimers();
  await commit({ timers: edit(state.timers), checkedAt: Date.now() });
  void syncControllers();
}
export const saveTimer = (s: LightTimer): Promise<void> =>
  change((list) => (list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s]));
export const removeTimer = (id: string): Promise<void> => change((list) => list.filter((x) => x.id !== id));

/** Tout éteindre dans `minutes` (0 : annuler). */
export async function setSleep(minutes: number): Promise<void> {
  await loadTimers();
  await commit({ sleepAt: minutes > 0 ? Date.now() + minutes * 60_000 : undefined });
}

// ── Rubans Bluetooth qui gardent un horaire eux-mêmes ──

const wanted = (d: SavedDevice): string => encodeSchedule(controllerSchedule(state.timers, d.key, d.roomId) ?? DEFAULT_SCHEDULE);
/** Ce ruban joue encore un ancien horaire : il n'a pas reçu le changement. */
export function isStale(d: SavedDevice): boolean {
  if (!canSchedule(d)) return false;
  const had = decodeSchedule(d.meta?.schedule);
  return !!had && (had.onActive || had.offActive) && encodeSchedule(had) !== wanted(d);
}
const syncing = new Set<string>();
async function syncController(d: SavedDevice): Promise<void> {
  if (syncing.has(d.key)) return;
  syncing.add(d.key);
  const next = wanted(d);
  // Sans rien dire en cas d'échec : le téléphone enverra l'ordre, et on réessaie au prochain allumage.
  await setSchedule(d, decodeSchedule(next)!).catch(() => undefined);
  syncing.delete(d.key);
  const fresh = getDevice(d.key);
  // Horaire changé pendant l'envoi.
  if (fresh?.meta?.schedule === next && wanted(fresh) !== next) await syncController(fresh);
}
async function syncControllers(): Promise<void> {
  for (const d of getDevices()) {
    if (canSchedule(d) && (isStale(d) || (controllerSchedule(state.timers, d.key, d.roomId) && d.meta?.schedule !== wanted(d)))) await syncController(d);
  }
}
// Une coupure de courant efface l'horloge du ruban et rien ne le dit : on la remet à chaque allumage.
onPowered((key, on) => {
  const d = getDevice(key);
  if (d && canSchedule(d) && (isStale(d) || (on && controllerSchedule(state.timers, d.key, d.roomId)))) void syncController(d);
});

// Pièce ou lumière supprimée : ses horaires partent avec elle, et le ruban oublie le sien.
let known: SavedDevice[] = [];
let knownRooms: string[] = [];
function followStore(): void {
  const devices = getDevices();
  const rooms = getRooms().map((r) => r.id);
  const goneDevices = known.filter((d) => !devices.some((x) => x.key === d.key));
  const gone = [...goneDevices.map((d) => d.key), ...knownRooms.filter((id) => !rooms.includes(id))];
  known = devices;
  knownRooms = rooms;
  if (!gone.length) return;
  for (const d of goneDevices) {
    const had = decodeSchedule(d.meta?.schedule);
    if (canSchedule(d) && (had?.onActive || had?.offActive)) void setSchedule(d, DEFAULT_SCHEDULE).catch(() => undefined);
  }
  if (state.timers.some((s) => gone.includes(s.target))) void change((list) => list.filter((s) => !gone.includes(s.target)));
}

// ── Autorisations ──

/** Le téléphone sait réveiller l'appli à l'heure (Android). */
export const canWake = !!native?.setTimersAlarm;

/** Android laisse-t-il l'appli se réveiller à l'heure juste ? (sinon l'ordre peut partir bien plus tard) */
export const isPunctual = (): boolean => native?.canUseExactAlarm?.() ?? true;
export const askPunctual = (): void => void native?.askExactAlarm?.();
/** Xiaomi et cousins : sans « démarrage automatique », le téléphone empêche l'appli de se réveiller une fois fermée. */
const AUTOSTART_KEY = 'ledstrip.timers.autostart.v1';
/** Le réglage est fait sur ce téléphone-ci : sur un nouveau, la sauvegarde ramène l'ancien nom et on redemande. */
const thisPhone = (): string => (Platform.constants as { Model?: string }).Model ?? '1';
export async function needsAutostart(): Promise<boolean> {
  if (!native?.hasAutostartSetting?.()) return false;
  const done = await getStored(AUTOSTART_KEY);
  // 1.3.8 notait « 1 », sans sauvegarde : c'était forcément ce téléphone.
  if (done === '1') await AsyncStorage.setItem(AUTOSTART_KEY, thisPhone());
  return done !== '1' && done !== thisPhone();
}
export async function openAutostart(): Promise<void> {
  native?.openAutostart?.();
  await AsyncStorage.setItem(AUTOSTART_KEY, thisPhone());
}

/** À l'ouverture de l'appli et à chaque retour : rattrape un réveil raté et reprogramme le suivant. */
export function startTimers(): void {
  void checkTimers().then(() => {
    followStore();
    subscribeStore(followStore);
    return syncControllers();
  });
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void checkTimers();
  });
}

export function useTimers(): TimersState {
  useEffect(() => void loadTimers(), []);
  return useSyncExternalStore(subscribe, () => state);
}

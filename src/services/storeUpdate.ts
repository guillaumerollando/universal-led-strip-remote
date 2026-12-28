import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import { CRITICAL, checkDue, isNewer, offerDue, parseInfo, type UpdateState } from '../core/updatePolicy';

/**
 * Propose la mise à jour quand le store en a une (standard du studio, `standard-mise-a-jour.md`) : fenêtre officielle de
 * Google Play sur Android, fiche de l'App Store sur iPhone. Le moment est décidé par `updatePolicy.ts`.
 * Même fichier dans chaque appli ; modèle : ~/Dev/Atelier/modeles/mise-a-jour/react-native. Ce qui change d'une appli à
 * l'autre (stockage, fenêtre, textes) est donné à `setupStoreUpdate`.
 */
export interface StoreUpdateNative {
  updateInfo?(): Promise<string>;
  updateStart?(immediate: boolean): Promise<string>;
  updateFinish?(): Promise<unknown> | void;
}

export interface StoreUpdateSetup {
  native: StoreUpdateNative | null | undefined;
  read(): Promise<string | null>;
  write(text: string): Promise<unknown>;
  /** iPhone : version installée, identifiant de l'appli, pays (« FR »). */
  version: string;
  bundleId: string;
  country?: string | null;
  /** Android, si Google ne peut pas mettre à jour sur place : ouvre la fiche du store. */
  openStore(): void;
  /** « Mise à jour prête » : Redémarrer / Plus tard. */
  askRestart(restart: () => void): void;
  /** iPhone, « Mise à jour disponible » : Mettre à jour / Plus tard. */
  askStore(open: () => void): void;
}

export type UpdateStatus = 'none' | 'available' | 'ready';

let setup: StoreUpdateSetup | null = null;
let status: UpdateStatus = 'none';
let state: UpdateState | null = null;
let loaded = false;
let calm = false;
let busy = false;
let restartAsked = false;
let offered = false;
const listeners = new Set<() => void>();

export function setupStoreUpdate(s: StoreUpdateSetup): void {
  setup = s;
}

/** La fenêtre est passée depuis l'ouverture : celle des avis attend une autre fois. */
export const updateOffered = (): boolean => offered;

function setStatus(next: UpdateStatus): void {
  if (next === status) return;
  status = next;
  listeners.forEach((l) => l());
}

async function load(s: StoreUpdateSetup): Promise<UpdateState | null> {
  if (loaded) return state;
  try {
    const text = await s.read();
    state = text ? (JSON.parse(text) as UpdateState) : null;
  } catch {
    state = null;
  }
  loaded = true;
  return state;
}

function save(s: StoreUpdateSetup, next: UpdateState): void {
  state = next;
  Promise.resolve(s.write(JSON.stringify(next))).catch(() => undefined);
}

function offerRestart(s: StoreUpdateSetup): void {
  if (!calm || restartAsked) return;
  restartAsked = true;
  offered = true;
  s.askRestart(() => void s.native?.updateFinish?.());
}

async function start(s: StoreUpdateSetup, immediate: boolean): Promise<void> {
  offered = true;
  const answer = await s.native?.updateStart?.(immediate);
  if (answer !== 'ok' || immediate) return;
  setStatus('ready');
  offerRestart(s);
}

async function checkAndroid(s: StoreUpdateSetup): Promise<void> {
  if (!s.native?.updateInfo) return;
  const info = parseInfo(await s.native.updateInfo());
  const first = await load(s);
  const now = Date.now();
  if (!first) save(s, { offered: 0, checked: 0 });
  setStatus(info.state === 'downloaded' ? 'ready' : info.state === 'none' ? 'none' : 'available');
  if (info.state === 'downloaded') return offerRestart(s);
  // Une flexible en plein téléchargement répond aussi « running » : jamais de plein écran pour elle.
  if (info.state === 'running') return info.immediate && info.priority >= CRITICAL ? start(s, true) : undefined;
  if (info.state !== 'available' || !calm) return;
  if (info.priority >= CRITICAL && info.immediate) return start(s, true);
  if (!info.flexible || !offerDue(first, now)) return;
  save(s, { offered: now, checked: 0 });
  await start(s, false);
}

async function checkApple(s: StoreUpdateSetup): Promise<void> {
  const first = await load(s);
  const now = Date.now();
  let known: UpdateState = first ?? { offered: 0, checked: 0 };
  if (checkDue(first, now)) {
    const country = s.country ? `&country=${s.country.toLowerCase()}` : '';
    const reply = await fetch(`https://itunes.apple.com/lookup?bundleId=${s.bundleId}${country}`);
    const found = ((await reply.json()) as { results?: { version?: string; minimumOsVersion?: string; trackViewUrl?: string }[] }).results?.[0];
    const fits = !found?.minimumOsVersion || !isNewer(found.minimumOsVersion, String(Platform.Version));
    known = { offered: known.offered, checked: now, latest: fits ? found?.version : undefined, url: found?.trackViewUrl };
    save(s, known);
  }
  if (!known.latest || !known.url || !isNewer(known.latest, s.version)) return setStatus('none');
  setStatus('available');
  if (!calm || !offerDue(first, now)) return;
  save(s, { ...known, offered: now });
  offered = true;
  s.askStore(() => openApple());
}

function openApple(): void {
  if (state?.url) Linking.openURL(state.url).catch(() => undefined);
}

/** Pas de réseau, pas de store, réponse inattendue : rien ne s'affiche. */
async function check(): Promise<void> {
  const s = setup;
  if (!s || busy || !calm || AppState.currentState !== 'active') return;
  busy = true;
  try {
    if (Platform.OS === 'android') await checkAndroid(s);
    else if (Platform.OS === 'ios') await checkApple(s);
  } catch {
    // rien : on réessaiera à la prochaine ouverture
  } finally {
    busy = false;
  }
}

/** La ligne « Mise à jour disponible » des réglages : installe, ou ouvre la fenêtre du store. */
export async function actOnUpdate(): Promise<void> {
  const s = setup;
  if (!s) return;
  if (status === 'ready') return void s.native?.updateFinish?.();
  if (Platform.OS === 'ios') return openApple();
  if (busy || !s.native?.updateInfo) return;
  busy = true;
  try {
    const info = parseInfo(await s.native.updateInfo());
    if (info.state === 'downloaded') void s.native.updateFinish?.();
    else if (info.flexible || info.immediate) await start(s, !info.flexible);
    else s.openStore();
  } catch {
    s.openStore();
  } finally {
    busy = false;
  }
}

export const useUpdateStatus = (): UpdateStatus =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => status,
  );

/** À poser une fois à la racine. `isCalm` : on est sur l'accueil, rien en cours ; sinon rien ne s'affiche. */
export function useStoreUpdate(isCalm: boolean): void {
  useEffect(() => {
    calm = isCalm;
    if (!isCalm) return;
    let timer = setTimeout(() => void check(), 1500);
    const sub = AppState.addEventListener('change', (st) => {
      clearTimeout(timer);
      if (st === 'active') timer = setTimeout(() => void check(), 1500);
    });
    return () => {
      calm = false;
      clearTimeout(timer);
      sub.remove();
    };
  }, [isCalm]);
}
